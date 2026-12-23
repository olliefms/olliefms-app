import { type Body, OllieApiError } from "@olliefms/sdk";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useInstall, useOnline } from "../app.js";
import { useRecords } from "../compliance/queries.js";
import { useFleetClock } from "../expenses/queries.js";
import { FileButtons } from "../files/FileButtons.js";
import { plain } from "../problem.js";
import { openedOn } from "../save.js";
import { addDays, dayFull } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { download } from "../ui/download.js";
import { Glyph } from "../ui/Glyph.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { rowId, useRows } from "../ui/rows.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { findHolders, holderOf } from "../ui/units.js";
import {
  dueSays,
  type Filing,
  freshLine,
  isFiled,
  type LineDraft,
  linesBody,
  linesOf,
  milesOf,
  odometerGap,
  quarterDays,
  quarterName,
  quarterOf,
  type Return,
  sameFigures,
  sheetProblem,
  type TripSheet,
  type TruckDay,
} from "./model.js";
import { BASES, COUNTRIES } from "./places.js";
import { READS, useProfile, useReturn, useTaxSave, useTripSheet } from "./queries.js";

// ---- the fleet's set-up ----

type Profile = NonNullable<ReturnType<typeof useProfile>["data"]>;
export function SetUp({ close }: { close: () => void }) {
  const query = useProfile(true);
  return (
    <ReadingSheet
      query={{ ...query, data: query.isFetchedAfterMount ? query.data : undefined }}
      what="Fuel tax setup"
      close={close}
    >
      <SetUpForm given={query.data ?? null} close={close} />
    </ReadingSheet>
  );
}

function SetUpForm(props: { given: Profile | null; close: () => void }) {
  const { close } = props;
  const { client } = useInstall().session;
  const [given] = useState(props.given);
  const { today } = useFleetClock();
  const may = useCan();
  const records = useRecords();
  const licenses = (records.data?.records ?? []).filter(({ type }) => type === "ifta_license");
  const boxes = useBoxes({
    base: given?.baseJurisdiction ?? "",
    license: given?.licenseRecordId ?? "",
    notes: given?.notes ?? "",
  });
  const { typed } = boxes;
  const [guard] = useState(() => openedOn("set-up"));
  const save = useTaxSave(async (body: Body<"ifta.profile.put">, idempotencyKey) => {
    await guard(idempotencyKey, async () => {
      const now = await client.ifta.profile.get().catch((e: unknown) => {
        if (given) throw e;
        return null;
      });
      return now?.updatedAt !== given?.updatedAt;
    });
    return client.ifta.profile.put(body, { idempotencyKey });
  });
  const kept = given?.licenseRecordId;
  const options = Object.fromEntries([
    ["", "None"],
    // The one chosen before stays a choice, whether or not it can be read here.
    ...(kept && !licenses.some(({ id }) => id === kept)
      ? [[kept, given?.licenseNumber ?? "Previous license"]]
      : []),
    ...licenses.map(({ id, number, label, expiresOn }) => [
      id,
      `${number ?? label}${expiresOn ? `, expires ${dayFull(expiresOn, today)}` : ""}`,
    ]),
  ]);
  return (
    <Sheet
      title={given ? "Edit fuel tax setup" : "Set up fuel tax"}
      submit={given ? "Save changes" : "Set up"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            baseJurisdiction: typed("base"),
            licenseRecordId: typed("license") || null,
            notes: typed("notes") || null,
          },
          {
            onSuccess: () => {
              say(given ? "Setup saved." : "Fuel tax set up. State miles update hourly.");
              close();
            },
          },
        )
      }
    >
      {!given && (
        <p className="muted">
          For trucks on your own IFTA license. State miles come from truck positions, kept for the IFTA
          retention period.
        </p>
      )}
      {boxes.choice("base", "Base state", Object.fromEntries(BASES), "Choose one")}
      {may("compliance.records.list") && (
        <>
          {boxes.choice("license", "IFTA license", options)}
          {!licenses.length && <p className="muted">Add the license under Compliance to select it here.</p>}
        </>
      )}
      {boxes.line("notes", "Notes", { most: 2000 })}
    </Sheet>
  );
}

// ---- filing ----

/** Records that a return was filed. The figures shown are what is kept, so they are checked once more. */
export function RecordFiling({ given, close }: { given: Return; close: () => void }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const [{ quarter, draft, versions }] = useState(given);
  const amends = versions.length > 0;
  const { to } = quarterDays(quarter);
  const boxes = useBoxes({ filedOn: today, confirmation: "", amountPaid: "", notes: "" });
  const { typed } = boxes;
  // The server files whatever the figures are when it is asked, for good, so they are looked at before every
  // try. A second try can find the first one's filing there, its answer lost: then nothing is left to do.
  const save = useTaxSave(async (body: Body<"ifta.returns.file">, idempotencyKey) => {
    const now = await client.ifta.returns.get(quarter);
    if (now.versions.length !== versions.length) {
      const { filed } = now;
      if (filed && isFiled(filed, body, draft)) return filed;
      throw new Error("A filing was already recorded. Close to view it.");
    }
    if (!sameFigures(now.draft, draft))
      throw new Error("The figures changed. Not saved. Compare them with what you filed.");
    return client.ifta.returns.file(quarter, body, { idempotencyKey });
  });
  return (
    <Sheet
      title={`Record ${amends ? "an amended filing" : "the filing"} of ${quarterName(quarter)}`}
      submit="Record"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            filedOn: typed("filedOn"),
            confirmation: typed("confirmation") || null,
            amountPaid: typed("amountPaid") ? Number(typed("amountPaid")) : null,
            notes: typed("notes") || null,
          },
          {
            onSuccess: (filing) => {
              const figures = filing?.figures ?? draft;
              if (sameFigures(figures, draft)) say(`${quarterName(quarter)} marked filed.`);
              else
                say(
                  `${quarterName(quarter)} recorded, but the total changed to ${dueSays(figures.totalDue)} (was ${dueSays(draft.totalDue)}). Compare it with what you filed.`,
                  true,
                );
              close();
            },
          },
        )
      }
    >
      <p className="muted">
        Records a filing you made with your state. Figures and date can't be changed later.
      </p>
      <dl className="facts">
        <div>
          <dt>Miles</dt>
          <dd>{draft.totalMiles.toLocaleString("en-US")}</dd>
        </div>
        <div>
          <dt>Gallons</dt>
          <dd>{draft.gallons.toLocaleString("en-US")}</dd>
        </div>
        <div className="total">
          <dt>{amends ? "Return totals" : "Return"}</dt>
          <dd>{dueSays(draft.totalDue)}</dd>
        </div>
      </dl>
      {draft.warnings.length > 0 && (
        <p className="old">
          {draft.warnings.length === 1 ? "1 issue" : `${draft.warnings.length} issues`} to check on this
          return.
        </p>
      )}
      <div className="pair">
        {boxes.day("filedOn", "Filed on", { required: true, min: addDays(to, 1), max: today })}
        {boxes.dollars("amountPaid", "Amount paid, $", { zero: true })}
      </div>
      {boxes.line("confirmation", "Confirmation number", { most: 200 })}
      {boxes.line("notes", "Notes", { most: 2000 })}
    </Sheet>
  );
}

/** Corrects what was written down beside a filing. Its figures and its day stay as they were filed. */
export function CorrectFiling({ given, close }: { given: Filing; close: () => void }) {
  const { client } = useInstall().session;
  const [{ quarter, version, ...was }] = useState(given);
  const paid = was.amountPaid === null ? "" : String(was.amountPaid);
  const boxes = useBoxes({
    confirmation: was.confirmation ?? "",
    amountPaid: paid,
    notes: was.notes ?? "",
  });
  const { typed } = boxes;
  const save = useTaxSave((body: Body<"ifta.returns.updateFiling">, idempotencyKey) =>
    client.ifta.returns.updateFiling(quarter, version, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Edit filing record: ${quarterName(quarter)}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        // Only what was changed here is sent, so what somebody else corrected meanwhile stays.
        const body: Body<"ifta.returns.updateFiling"> = {};
        const said = typed("confirmation") || null;
        const amount = typed("amountPaid") ? Number(typed("amountPaid")) : null;
        const notes = typed("notes") || null;
        if (said !== was.confirmation) body.confirmation = said;
        if (amount !== was.amountPaid) body.amountPaid = amount;
        if (notes !== was.notes) body.notes = notes;
        if (!Object.keys(body).length) return close();
        save.mutate(body, {
          onSuccess: () => {
            say("Filing record saved.");
            close();
          },
        });
      }}
    >
      <p className="muted">Figures and date are locked. To correct the return, record an amended filing.</p>
      {boxes.dollars("amountPaid", "Amount paid, $", { zero: true })}
      {boxes.line("confirmation", "Confirmation number", { most: 200 })}
      {boxes.line("notes", "Notes", { most: 2000 })}
    </Sheet>
  );
}

export function Downloads({ quarter, version }: { quarter: string; version: number | undefined }) {
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const name = `ifta-${quarter}${version ? `-v${version}` : "-draft"}`;
  const asked = version ? { version } : {};
  const get = async (file: () => Promise<Response>, as: string) => {
    setProblem("");
    setBusy(true);
    try {
      await download(file(), as);
    } catch (e) {
      setProblem(plain(e, "Download failed."));
    } finally {
      setBusy(false);
    }
  };
  const one = (words: string, file: () => Promise<Response>, as: string) => (
    <button type="button" className="button quiet" disabled={!online || busy} onClick={() => get(file, as)}>
      <Glyph>{words}</Glyph>
    </button>
  );
  return (
    <section className="card">
      <h2>Files</h2>
      <div className="actions">
        {may("ifta.returns.pdf") && (
          <FileButtons
            title={`Fuel tax return, ${name}`}
            kind="PDF"
            parts={[{ name, get: () => client.ifta.returns.pdf(quarter, asked) }]}
          />
        )}
        {may("ifta.returns.csv") &&
          one("Spreadsheet", () => client.ifta.returns.csv(quarter, asked), `${name}.csv`)}
        {may("ifta.returns.audit") &&
          one("Audit records", () => client.ifta.returns.audit(quarter, asked), `${name}-audit.zip`)}
      </div>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}

const A_MOMENT = 3_000;
/** Works miles out again from positions, for one truck or for all of them. */
export function Again(props: { from: string; to: string; truck?: { id: string; name: string } }) {
  const { from, to, truck } = props;
  const { client } = useInstall().session;
  const queries = useQueryClient();
  const { today } = useFleetClock();
  const [last = to] = [to, today].sort();
  const profile = useProfile();
  const filed = useReturn(quarterOf(from), true).data?.filed;
  if (!useCan()("ifta.recomputeDistance") || !profile.data || from > last) return null;
  return (
    <Opens
      sheet={(close) => (
        <Sure
          reads={READS}
          title={`Recalculate ${truck ? `${truck.name}'s` : "every truck's"} miles?`}
          submit="Recalculate"
          dismiss="Cancel"
          words={`${dayFull(from, today)} to ${dayFull(last, today)}, from recorded positions. Trip sheets are kept. Return can't be filed until this finishes. This can't be undone.${filed ? " This quarter is already filed. The filing won't change, but the miles behind it may." : ""}`}
          done="Recalculating miles."
          change={(idempotencyKey) =>
            client.ifta.recomputeDistance(
              { from, to: last, ...(truck ? { truckId: truck.id } : {}) },
              { idempotencyKey },
            )
          }
          // One truck's can be done before the page has read that they were begun.
          after={() => setTimeout(() => queries.invalidateQueries({ queryKey: ["ifta"] }), A_MOMENT)}
          close={close}
        />
      )}
    >
      Recalculate miles
    </Opens>
  );
}

// ---- trip sheets ----

type Truck = { id: string; name: string };
const SHEET = [
  "startOn",
  "endOn",
  "origin",
  "destination",
  "route",
  "odometerStart",
  "odometerEnd",
  "notes",
] as const;
const asDraft = (from: Partial<Record<(typeof SHEET)[number], string | number | null>>) =>
  Object.fromEntries(SHEET.map((name) => [name, from[name]?.toString() ?? ""]));

/** A record of a truck's miles by hand. For its days it takes the place of what positions say. */
export function TripSheetForm(props: {
  truck?: Truck;
  sheet?: TripSheet;
  /** A day to correct: what its positions say is what the form starts from. */
  day?: TruckDay;
  close: () => void;
}) {
  const { day, close } = props;
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const may = useCan();
  const [given] = useState(props.sheet);
  const [truck, setTruck] = useState<Choice | undefined>(
    props.truck && { id: `truck:${props.truck.id}`, label: props.truck.name },
  );
  const [driver, setDriver] = useState<Choice>();
  const boxes = useBoxes(
    asDraft(
      given ??
        (day
          ? {
              startOn: day.day,
              endOn: day.day,
              odometerStart: day.odometerStart,
              odometerEnd: day.odometerEnd,
            }
          : {}),
    ),
  );
  const { typed, changed } = boxes;
  const [first] = useState<LineDraft[]>(() =>
    given
      ? linesOf(given)
      : day?.jurisdictions.length
        ? day.jurisdictions.map(({ jurisdiction, miles }) =>
            freshLine({ jurisdiction, miles: String(Math.round(miles * 10) / 10) }),
          )
        : [freshLine()],
  );
  const lines = useRows<LineDraft>(first);
  const [problem, setProblem] = useState<string>();
  const [guard] = useState(() => openedOn("trip sheet"));
  const save = useTaxSave(async (body: Record<string, unknown>, idempotencyKey) => {
    try {
      return await write(body, idempotencyKey);
    } catch (e) {
      // The server names the sheet that is in the way by its id alone.
      const truckId = given?.truckId ?? (truck && holderOf(truck).id);
      if (!(e instanceof OllieApiError && e.code === "ifta-state") || !truckId) throw e;
      const [from, to] = [typed("startOn"), typed("endOn")];
      const { items } = await client.ifta.tripSheets.list({ truckId, from, to });
      const other = items.find(({ id }) => id !== given?.id);
      if (!other) throw e;
      const days = [...new Set([other.startOn, other.endOn])].map((day) => dayFull(day, today)).join(" to ");
      throw new Error(`The trip sheet for ${days} overlaps these days. Edit that one.`);
    }
  });
  const write = async (body: Record<string, unknown>, idempotencyKey: string) => {
    if (!given)
      return client.ifta.tripSheets.create(body as Body<"ifta.tripSheets.create">, { idempotencyKey });
    await guard(
      idempotencyKey,
      async () => (await client.ifta.tripSheets.get(given.id)).updatedAt !== given.updatedAt,
    );
    return client.ifta.tripSheets.update(given.id, body, { idempotencyKey });
  };
  const send = () => {
    const wrong = sheetProblem(typed("startOn"), typed("endOn"), lines.rows);
    setProblem(wrong);
    if (wrong) return;
    const value = (name: string) =>
      name.startsWith("odometer") ? (typed(name) ? Number(typed(name)) : null) : typed(name) || null;
    const body: Record<string, unknown> = Object.fromEntries(
      SHEET.filter(given ? changed : (name) => typed(name)).map((name) => [name, value(name)]),
    );
    const told = JSON.stringify(linesBody(lines.rows));
    if (!given || told !== JSON.stringify(linesBody(first))) body.lines = linesBody(lines.rows);
    if (given && !Object.keys(body).length) return close();
    if (!given && truck) body.truckId = holderOf(truck).id;
    if (driver) body.driverId = holderOf(driver).id;
    save.mutate(body, {
      onSuccess: () => {
        say(given ? "Trip sheet saved." : "Trip sheet added.");
        close();
      },
    });
  };
  const gap = odometerGap(typed("odometerStart"), typed("odometerEnd"), lines.rows);
  const odometer = (name: "odometerStart" | "odometerEnd", label: string) => (
    <label className="field">
      {label}
      <input
        type="number"
        inputMode="decimal"
        min={0}
        max={9_999_999}
        step="0.1"
        value={boxes.now[name] ?? ""}
        onChange={(e) => boxes.set(name, e.target.value)}
      />
    </label>
  );
  return (
    <Sheet
      title={
        given ? "Edit trip sheet" : props.truck ? `Add trip sheet: ${props.truck.name}` : "Add trip sheet"
      }
      submit={given ? "Save changes" : "Save"}
      busy={save.isPending}
      problem={problem ?? save.error?.message}
      close={close}
      onSubmit={send}
    >
      {!given && (
        <p className="muted">
          {day ? "Filled in from positions. Correct as needed." : "For days with missing or wrong positions."}{" "}
          It replaces position miles for its days.
        </p>
      )}
      {!props.truck && !given && (
        <Pick
          label="Truck"
          of="trucks"
          find={findHolders(client, ["truck"])}
          value={truck}
          onChange={setTruck}
        />
      )}
      <div className="pair">
        {boxes.day("startOn", "First day", { required: true, max: today })}
        {boxes.day("endOn", "Last day", { required: true, max: today })}
      </div>
      <fieldset>
        <legend>Miles by state</legend>
        {lines.rows.map((line, i) => (
          <Line
            key={line.key}
            line={line}
            at={i + 1}
            set={(change) => lines.set(line.key, change)}
            remove={lines.rows.length > 1 ? () => lines.remove(line.key) : undefined}
          />
        ))}
        <div className="split">
          <button type="button" className="button quiet" onClick={() => lines.add(freshLine())}>
            <Glyph>Add state</Glyph>
          </button>
          <strong>{milesOf(lines.rows).toLocaleString("en-US")} miles total</strong>
        </div>
      </fieldset>
      <div className="pair">
        {odometer("odometerStart", "Start odometer")}
        {odometer("odometerEnd", "End odometer")}
      </div>
      {gap && <p className="old">{gap}</p>}
      <div className="pair">
        {boxes.line("origin", "From")}
        {boxes.line("destination", "To")}
      </div>
      {boxes.line("route", "Routes", { most: 1000 })}
      {!given && may("drivers.list") && (
        <Pick
          label="Driver"
          of="drivers"
          optional
          find={findHolders(client, ["driver"])}
          value={driver}
          onChange={setDriver}
        />
      )}
      {boxes.line("notes", "Notes", { most: 2000 })}
    </Sheet>
  );
}

function Line(props: {
  line: LineDraft;
  at: number;
  set: (change: Partial<LineDraft>) => void;
  remove: (() => void) | undefined;
}) {
  const { line, at, set, remove } = props;
  const [exempt, setExempt] = useState(!!line.exemptMiles);
  const number = (name: "miles" | "exemptMiles", label: string) => (
    <label className="field">
      {label}
      <input
        type="number"
        inputMode="decimal"
        required
        min={name === "exemptMiles" ? 0.1 : 0}
        max={100_000}
        step="0.1"
        value={line[name]}
        onChange={(e) => set({ [name]: e.target.value })}
      />
    </label>
  );
  return (
    <div id={rowId(line.key)} tabIndex={-1}>
      <div className="rate state">
        <label className="field">
          State or province
          <select required value={line.jurisdiction} onChange={(e) => set({ jurisdiction: e.target.value })}>
            <option value="">Choose one</option>
            {COUNTRIES.map(([country, states]) => (
              <optgroup key={country} label={country}>
                {Object.entries(states).map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        {number("miles", "Miles")}
        {remove && (
          <button type="button" className="button quiet" aria-label={`Remove state ${at}`} onClick={remove}>
            <Glyph>Remove</Glyph>
          </button>
        )}
      </div>
      <label>
        <input
          type="checkbox"
          checked={exempt}
          onChange={(e) => {
            setExempt(e.target.checked);
            if (!e.target.checked) set({ exemptMiles: "", exemptReason: "" });
          }}
        />
        Includes non-taxable miles
      </label>
      {exempt && (
        <div className="pair">
          {number("exemptMiles", "Non-taxable miles")}
          <label className="field">
            Reason, such as a private road
            <input
              required
              maxLength={200}
              value={line.exemptReason}
              onChange={(e) => set({ exemptReason: e.target.value })}
            />
          </label>
        </div>
      )}
    </div>
  );
}

/** A trip sheet as it is now, to change. */
export function ChangeSheet({ id, close }: { id: string; close: () => void }) {
  const query = useTripSheet(id);
  const fresh = query.isFetchedAfterMount ? query : { ...query, data: undefined };
  return (
    <ReadingSheet query={fresh} what="Trip sheet" close={close}>
      {fresh.data && <TripSheetForm sheet={fresh.data} close={close} />}
    </ReadingSheet>
  );
}
