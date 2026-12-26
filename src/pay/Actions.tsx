import { type Body, OllieApiError, type Result } from "@olliefms/sdk";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useInstall, useOnline } from "../app.js";
import { FileButtons } from "../files/FileButtons.js";
import { useTerminals } from "../fleet/queries.js";
import { money } from "../loads/model.js";
import { openedOn, refused } from "../save.js";
import { dayFull, dayOf } from "../time.js";
import { useCan, useHolds, useOn, useTrip } from "../trips/queries.js";
import { Glyph } from "../ui/Glyph.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { AddAdjustment } from "./Forms.js";
import {
  isTripPay,
  type Lacks,
  type Line,
  lacks,
  nameSays,
  PAID_BY,
  periodSays,
  RATES,
  type Rate,
  SKIPPED,
  type Statement,
  sameStatement,
  sameSums,
} from "./model.js";
import { stuck } from "./perDiem.js";
import { PAY, usePayees, usePaySave, useStatement } from "./queries.js";

/** Starts a draft for everybody who has something to settle. */
export function Run({ close }: { close: () => void }) {
  const { client } = useInstall().session;
  const terminals = useTerminals();
  const { payees } = usePayees();
  const [form, setForm] = useState({ periodEnd: "", terminalId: "" });
  const [out, setOut] = useState<Result<"settlements.run">>();
  const save = usePaySave((body: Body<"settlements.run">, idempotencyKey) =>
    client.settlements.run(body, { idempotencyKey }),
  );
  const names = new Map(payees.map(({ id, name }) => [id, name]));
  const bases = (terminals.data ?? []).filter((terminal) => !terminal.archived);
  const left = new Map<string, string[]>();
  for (const { reason, driverId } of out?.skipped ?? [])
    left.set(reason, [...(left.get(reason) ?? []), driverId]);
  if (out && left.size)
    return (
      <Sheet
        title={`${out.created.length || "No"} statement${out.created.length === 1 ? "" : "s"} started`}
        submit="Done"
        dismiss="Close"
        busy={false}
        close={close}
        onSubmit={close}
      >
        {[...left].map(([reason, drivers]) => {
          const known = drivers.flatMap((id) => names.get(id) ?? []);
          return (
            <p key={reason}>
              {drivers.length} skipped, {(SKIPPED[reason] ?? reason).toLowerCase()}
              {known.length === drivers.length ? `: ${known.join(", ")}.` : "."}
            </p>
          );
        })}
      </Sheet>
    );
  return (
    <Sheet
      title="Start statements"
      submit="Start"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            ...(form.periodEnd ? { periodEnd: form.periodEnd } : {}),
            ...(form.terminalId ? { terminalId: form.terminalId } : {}),
          },
          {
            onSuccess: (result) => {
              if (result.skipped.length) return setOut(result);
              const count = result.created.length;
              say(
                count
                  ? `${count} statement${count === 1 ? " is" : "s are"} started.`
                  : "Nothing new to settle for that period.",
              );
              close();
            },
          },
        )
      }
    >
      <p className="muted">
        Creates a draft for each driver with pay to settle. Drivers don't see it until you approve. Start
        archived drivers from their own page.
      </p>
      <label className="field">
        Date in pay period (default: latest ended)
        <input
          type="date"
          value={form.periodEnd}
          onChange={(e) => setForm({ ...form, periodEnd: e.target.value })}
        />
      </label>
      {bases.length > 1 && (
        <label className="field">
          Drivers
          <select value={form.terminalId} onChange={(e) => setForm({ ...form, terminalId: e.target.value })}>
            <option value="">All terminals</option>
            {bases.map(({ id, name }) => (
              <option key={id} value={id}>
                Drivers of {name}
              </option>
            ))}
          </select>
        </label>
      )}
    </Sheet>
  );
}

const DAYS = {
  latest: "Latest ended pay period",
  with: "Pay period containing a date",
  own: "Custom dates",
};
/** Starts one driver's draft, on dates of one's own choosing if need be. */
export function StartOne(props: { driver: { id: string; name: string }; close: () => void }) {
  const { driver, close } = props;
  const { client } = useInstall().session;
  const go = useNavigate();
  const [days, setDays] = useState<keyof typeof DAYS>("latest");
  const [form, setForm] = useState({ periodStart: "", periodEnd: "", payDate: "" });
  const save = usePaySave((body: Body<"settlements.create">, idempotencyKey) =>
    client.settlements.create(body, { idempotencyKey }),
  );
  const box = (name: keyof typeof form, label: string, min = "") => (
    <label className="field">
      {label}
      <input
        type="date"
        required
        min={min || undefined}
        value={form[name]}
        onChange={(e) => setForm({ ...form, [name]: e.target.value })}
      />
    </label>
  );
  return (
    <Sheet
      title={`Start statement: ${driver.name}`}
      submit="Start"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            driverId: driver.id,
            // Without a pay date, the server pays days of one's own on the last of them.
            ...(days === "own" ? form : days === "with" ? { periodEnd: form.periodEnd } : {}),
          },
          {
            onSuccess: (statement) => {
              close();
              go(`/driver-pay/statements/${statement.id}`);
            },
          },
        )
      }
    >
      <label className="field">
        Pay period
        <select value={days} onChange={(e) => setDays(e.target.value as keyof typeof DAYS)}>
          {Object.entries(DAYS).map(([value, words]) => (
            <option key={value} value={value}>
              {words}
            </option>
          ))}
        </select>
      </label>
      {days === "with" && box("periodEnd", "Date in pay period")}
      {days === "own" && (
        <>
          <div className="pair">
            {box("periodStart", "First day")}
            {box("periodEnd", "Last day", form.periodStart)}
          </div>
          {box("payDate", "Pay date")}
        </>
      )}
    </Sheet>
  );
}

export function Totals({ statement }: { statement: Statement }) {
  const { earnings, deductions, netPay, carriedOut, status } = statement;
  // The server leaves out a trip whose pay it doesn't know, so what follows from the sum isn't known either.
  const short = stuck(statement);
  const taxFree = statement.perDiem?.taxFree ?? 0;
  return (
    <dl className="facts">
      <div>
        <dt>{short ? "Earned (incomplete)" : "Earned"}</dt>
        <dd>{money(earnings)}</dd>
      </div>
      {taxFree > 0 && (
        <div>
          <dt>Tax-free per diem in it</dt>
          <dd>{money(taxFree)}</dd>
        </div>
      )}
      <div>
        <dt>Deductions</dt>
        <dd>{money(deductions)}</dd>
      </div>
      <div className="total">
        <dt>{status === "paid" ? "Paid" : "To pay"}</dt>
        <dd>{short ? "Pending" : money(netPay)}</dd>
      </div>
      {carriedOut > 0 && !short && (
        <div>
          <dt>Owed, carried to next statement</dt>
          <dd>{money(carriedOut)}</dd>
        </div>
      )}
    </dl>
  );
}

const CHANGED = "Someone else changed this statement. Not approved. Reopen it to see the changes.";
function Approve({ statement: given, close }: { statement: Statement; close: () => void }) {
  const { client } = useInstall().session;
  // What is approved is what is shown here, whatever has been added since.
  const [statement] = useState(given);
  const today = dayOf(Date.now());
  const save = usePaySave(async (_: null, idempotencyKey) => {
    // Looked at on every try: a lost answer doesn't say whether it was approved, or what was added since.
    const now = await client.settlements.get(statement.id);
    if (now.status !== "draft" && sameSums(now, statement)) return now;
    if (!sameStatement(now, statement)) throw new Error(CHANGED);
    const { earnings, deductions, netPay, carriedOut, perDiem } = statement;
    // Out of a fixed total, per diem changes none of the others. An older server doesn't take it.
    const newer = perDiem
      ? "fromPay" in perDiem
      : statement.lines.some(({ detail }) => isTripPay(detail) && "wagePercent" in detail);
    const seen = newer ? { perDiemTaxFree: perDiem?.taxFree ?? 0 } : {};
    // Checked by the server too, at the moment it approves.
    return client.settlements
      .approve(statement.id, { earnings, deductions, netPay, carriedOut, ...seen }, { idempotencyKey })
      .catch((e: unknown) => {
        if (e instanceof OllieApiError && e.code === "settlement-changed") throw new Error(CHANGED);
        if (e instanceof OllieApiError && e.code === "per-diem-review")
          throw new Error("Not approved: per diem needs review first. Close this to see what's missing.");
        if (e instanceof OllieApiError && e.code === "minimum-pay-review")
          throw new Error("Not approved: minimum pay needs review first. Close this to see what's missing.");
        throw e;
      });
  });
  return (
    <Sheet
      title={`Approve ${statement.driverName}'s statement?`}
      submit="Approve"
      dismiss="Cancel"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(null, {
          onSuccess: (approved) => {
            say(`${nameSays(approved)} approved.`);
            close();
          },
        })
      }
    >
      <p className="muted">
        {periodSays(statement, today)}. Pay date {dayFull(statement.payDate, today)}.
      </p>
      <Totals statement={statement} />
      <p>
        {statement.driverName} is notified. Its trips, expenses and adjustments are locked until it's
        reopened.
      </p>
    </Sheet>
  );
}

/** Records that statements were paid: one, or a whole pay day at once. */
export function Pay({ statements: given, close }: { statements: Statement[]; close: () => void }) {
  const { client } = useInstall().session;
  const [statements] = useState(given);
  const today = dayOf(Date.now());
  const [chosen, setChosen] = useState(() => new Set(statements.map(({ id }) => id)));
  const [form, setForm] = useState({ paidOn: today, method: "", reference: "" });
  const one = statements.length === 1 ? statements[0] : undefined;
  const paying = statements.filter(({ id }) => chosen.has(id));
  const total = paying.reduce((sum, { netPay }) => sum + netPay, 0);
  const save = usePaySave(async (input: { ids: string[]; body: Body<"settlements.pay"> }, idempotencyKey) => {
    const failed: string[] = [];
    for (const statement of statements.filter(({ id }) => input.ids.includes(id))) {
      try {
        const now = await client.settlements.get(statement.id);
        // Opened again and approved for another amount since: that isn't what was paid.
        if (now.status !== "paid" && (now.status !== "approved" || now.netPay !== statement.netPay))
          failed.push(`${nameSays(statement)}: changed since loaded. Review it first.`);
        else
          await client.settlements.pay(statement.id, input.body, {
            idempotencyKey: `${idempotencyKey}-${statement.id}`,
          });
      } catch (e) {
        // A lost answer is asked for again with the same keys, so nothing is recorded twice.
        if (!(e instanceof Error) || !refused(e)) throw e;
        failed.push(`${nameSays(statement)}: ${e.message}`);
      }
    }
    return failed;
  });
  return (
    <Sheet
      title={one ? `Record payment of ${nameSays(one)}` : "Record payments"}
      submit={one ? "Record" : `Record ${paying.length} as paid`}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        if (!paying.length) return close();
        const body = {
          paidOn: form.paidOn,
          method: form.method as Body<"settlements.pay">["method"],
          ...(form.reference.trim() ? { reference: form.reference.trim() } : {}),
        };
        save.mutate(
          { ids: paying.map(({ id }) => id), body },
          {
            onSuccess: (failed) => {
              const done = paying.length - failed.length;
              const words = one
                ? `${nameSays(one)} marked paid.`
                : `${done} statement${done === 1 ? "" : "s"} marked paid.`;
              if (failed.length) say(`${done ? `${words} ` : ""}Not recorded: ${failed.join(" ")}`, true);
              else say(words);
              close();
            },
          },
        );
      }}
    >
      <p className="muted">Records the payment only. No money is sent. Paid statements can't be changed.</p>
      {!one && (
        <fieldset className="ticks">
          <legend>Statements</legend>
          {statements.map((statement) => (
            <label key={statement.id}>
              <input
                type="checkbox"
                checked={chosen.has(statement.id)}
                onChange={(e) =>
                  setChosen((was) => {
                    const next = new Set(was);
                    if (e.target.checked) next.add(statement.id);
                    else next.delete(statement.id);
                    return next;
                  })
                }
              />
              {nameSays(statement)}, {money(statement.netPay)}
            </label>
          ))}
        </fieldset>
      )}
      <p>
        <strong>{money(total)}</strong>
        {!one && " total"}
      </p>
      <div className="pair">
        <label className="field">
          Paid on
          <input
            type="date"
            required
            value={form.paidOn}
            onChange={(e) => setForm({ ...form, paidOn: e.target.value })}
          />
        </label>
        <label className="field">
          Method
          <select required value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
            <option value="">Choose one</option>
            {Object.entries(PAID_BY).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        {one ? "Check or trace number" : "Shared trace number"}
        <input
          maxLength={120}
          value={form.reference}
          onChange={(e) => setForm({ ...form, reference: e.target.value })}
        />
      </label>
    </Sheet>
  );
}

const NOTES = ["driverNotes", "internalNotes"] as const;
const DATES = ["periodStart", "periodEnd", "payDate"] as const;
type Field = (typeof NOTES)[number] | (typeof DATES)[number];

function Edit({ statement: given, close }: { statement: Statement; close: () => void }) {
  const { client } = useInstall().session;
  const [statement] = useState(given);
  const draft = statement.status === "draft";
  const read = (from: Statement) =>
    Object.fromEntries([...DATES, ...NOTES].map((name) => [name, from[name] ?? ""])) as Record<Field, string>;
  const [was] = useState(() => read(statement));
  const [form, setForm] = useState(was);
  const [guard] = useState(() => openedOn("statement"));
  const save = usePaySave(async (body: Body<"settlements.update">, idempotencyKey) => {
    await guard(idempotencyKey, async () => {
      const now = read(await client.settlements.get(statement.id));
      return (Object.keys(body) as Field[]).some((name) => now[name] !== was[name]);
    });
    return client.settlements.update(statement.id, body, { idempotencyKey });
  });
  const day = (name: (typeof DATES)[number], label: string, min?: string) => (
    <label className="field">
      {label}
      <input
        type="date"
        required
        min={min}
        value={form[name]}
        onChange={(e) => setForm({ ...form, [name]: e.target.value })}
      />
    </label>
  );
  const note = (name: (typeof NOTES)[number], label: string) => (
    <label className="field">
      {label}
      <textarea
        rows={3}
        maxLength={2000}
        value={form[name]}
        onChange={(e) => setForm({ ...form, [name]: e.target.value })}
      />
    </label>
  );
  return (
    <Sheet
      title={draft ? "Dates and notes" : "Internal notes"}
      submit="Save changes"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const body = Object.fromEntries(
          (Object.keys(form) as Field[])
            .filter((name) => form[name].trim() !== was[name].trim())
            .map((name) => [name, form[name].trim() || null]),
        );
        if (!Object.keys(body).length) return close();
        save.mutate(body, { onSuccess: close });
      }}
    >
      {draft && (
        <>
          <div className="pair">
            {day("periodStart", "First day")}
            {day("periodEnd", "Last day", form.periodStart)}
          </div>
          {day("payDate", "Pay date")}
          {note("driverNotes", "Driver notes")}
        </>
      )}
      {note("internalNotes", "Internal notes")}
    </Sheet>
  );
}

/** Everything this person can do to a statement. */
export function StatementActions({ statement }: { statement: Statement }) {
  const { client } = useInstall().session;
  const may = useCan();
  const go = useNavigate();
  const { status, id, driverName } = statement;
  const missing = stuck(statement);
  return (
    <div className="actions">
      {status === "draft" && !missing && may("settlements.approve") && (
        <Opens main sheet={(close) => <Approve statement={statement} close={close} />}>
          Approve
        </Opens>
      )}
      {status === "approved" && may("settlements.pay") && (
        <Opens main sheet={(close) => <Pay statements={[statement]} close={close} />}>
          Record payment
        </Opens>
      )}
      {status === "draft" && may("payAdjustments.create") && (
        <Opens
          sheet={(close) => (
            <AddAdjustment
              driver={{ id: statement.driverId, name: driverName }}
              statement={statement}
              close={close}
            />
          )}
        >
          Add adjustment
        </Opens>
      )}
      {status !== "draft" && may("payAdjustments.create") && (
        <Opens
          sheet={(close) => (
            <AddAdjustment
              driver={{ id: statement.driverId, name: driverName }}
              corrects={statement}
              close={close}
            />
          )}
        >
          Correct on next statement
        </Opens>
      )}
      {status !== "paid" && may("settlements.update") && (
        <Opens sheet={(close) => <Edit statement={statement} close={close} />}>
          {status === "draft" ? "Dates and notes" : "Internal notes"}
        </Opens>
      )}
      <FileButtons
        title={statement.number ?? `${driverName}, draft`}
        kind="PDF"
        parts={[{ name: statement.number ?? `${driverName} draft`, get: () => client.settlements.pdf(id) }]}
      />
      {status === "approved" && may("settlements.reopen") && (
        <Opens
          sheet={(close) => (
            <Sure
              reads={PAY}
              title={`Reopen ${nameSays(statement)}?`}
              submit="Reopen"
              dismiss="Cancel"
              words="Returns to draft and is hidden from the driver until approved."
              done={`${nameSays(statement)} reopened.`}
              change={(idempotencyKey) => client.settlements.reopen(id, { idempotencyKey })}
              close={close}
            />
          )}
        >
          Reopen
        </Opens>
      )}
      {status === "draft" && may("settlements.delete") && (
        <Opens
          sheet={(close) => (
            <Sure
              reads={PAY}
              title={`Delete ${driverName}'s draft?`}
              submit="Delete"
              dismiss="Cancel"
              words="Its items move to the driver's next statement."
              done={`${driverName}'s draft deleted.`}
              change={() => client.settlements.delete(id)}
              after={() => go("/driver-pay")}
              close={close}
            />
          )}
        >
          Delete
        </Opens>
      )}
    </div>
  );
}

/** Holds a line of a draft over to the next statement, or lets it back. */
export function Hold(props: { id: string; line: Line; name: string; held: boolean }) {
  const { id, line, name, held } = props;
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const save = usePaySave((itemKey: string, idempotencyKey) =>
    client.settlements.hold(id, { itemKey, held: !held }, { idempotencyKey }),
  );
  const { itemKey } = line;
  if (!itemKey || !may("settlements.hold")) return null;
  return (
    <>
      <button
        type="button"
        className="button quiet"
        disabled={save.isPending || !online}
        onClick={() =>
          save.mutate(itemKey, {
            onSuccess: () =>
              say(`${name} ${held ? "added back to this statement" : "held for the next statement"}.`),
          })
        }
      >
        <Glyph>{held ? "Include now" : "Hold for next statement"}</Glyph>
        <span className="hidden">, {name}</span>
      </button>
      {save.error && (
        <p className="problem" role="alert">
          {save.error.message}
        </p>
      )}
    </>
  );
}

/** Whether this person may fill in what a trip's pay needs. */
export function useFills(): boolean {
  const may = useCan();
  const holds = useHolds();
  const on = useOn();
  return on("driver_pay") && holds("pay:read") && may("trips.get") && may("trips.correctPay");
}

/** Opens what fills in a trip's missing pay, for whoever may do all of it. */
export function FillIn({ line }: { line: Line }) {
  const fills = useFills();
  const { tripId, detail } = line;
  if (!tripId || !isTripPay(detail) || !fills) return null;
  return (
    <Opens
      main
      about={`, ${line.description}`}
      sheet={(close) => <ReadTrip id={tripId} line={line} close={close} />}
    >
      Complete pay details
    </Opens>
  );
}

type Correction = Body<"trips.correctPay">;
const NOTHING: Lacks = { rates: [], miles: [], hours: false, others: false };
function ReadTrip({ id, line, close }: { id: string; line: Line; close: () => void }) {
  const { driverId } = line;
  // The bill comes with the statement's line even for somebody a trip doesn't show it to.
  const bill = isTripPay(line.detail) ? line.detail.loadRevenue : undefined;
  const query = useTrip(id, true);
  const pay = query.data?.pay?.find((one) => one.driverId === driverId);
  return (
    <ReadingSheet
      query={{ ...query, data: query.isFetchedAfterMount ? query.data : undefined }}
      what="Trip"
      close={close}
    >
      {query.data && (
        <Missing
          trip={query.data}
          given={pay ? lacks({ ...pay, loadRevenue: query.data.loadRevenue ?? bill }) : NOTHING}
          driverId={driverId}
          close={close}
        />
      )}
    </ReadingSheet>
  );
}

function Missing(props: { trip: Result<"trips.get">; given: Lacks; driverId: string; close: () => void }) {
  const { driverId, close } = props;
  const { client } = useInstall().session;
  const [{ trip, need }] = useState({ trip: props.trip, need: props.given });
  const [form, setForm] = useState<Record<string, string>>({});
  const save = usePaySave(
    async (body: Correction, idempotencyKey) => {
      const now = await client.trips.get(trip.id);
      const changed = `Pay for ${trip.tripNumber} was updated by someone else. Reopen to see it.`;
      // The server checks the values themselves. A rate can also be there now by way of the driver or terminal.
      const held = now.pay?.find((one) => one.driverId === driverId)?.rates;
      const asked = body.payRates ?? body.driverRates?.[0]?.payRates ?? {};
      if (
        need.rates.some((name) => typeof held?.[name]?.value === "number" && held[name].value !== asked[name])
      )
        throw new Error(changed);
      try {
        await client.trips.correctPay(trip.id, body, { idempotencyKey });
      } catch (e) {
        if (e instanceof OllieApiError && e.code === "trip-pay-changed") throw new Error(changed);
        throw e;
      }
    },
    ["trips", "plans", "attention"],
  );
  const box = (name: string, label: string, most: number, step: string) => (
    <label key={name} className="field">
      {label}
      <input
        type="number"
        inputMode="decimal"
        required
        min={0}
        max={most}
        step={step}
        value={form[name] ?? ""}
        onChange={(e) => setForm({ ...form, [name]: e.target.value })}
      />
    </label>
  );
  const nothing = !need.rates.length && !need.miles.length && !need.hours;
  const driver = trip.drivers.find(({ id }) => id === driverId)?.name ?? "the driver";
  const closed = trip.status === "completed" || trip.status === "cancelled";
  const cannot = !closed || nothing;
  return (
    <Sheet
      title={`${driver}'s pay for ${trip.tripNumber}`}
      submit={cannot ? "Close" : "Save"}
      dismiss={cannot ? "Back" : "Cancel"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        if (cannot) return close();
        const values = (names: string[], of: (name: string) => number | null) =>
          Object.fromEntries(names.map((name) => [name, of(name)]));
        const part = (of: (name: string) => number | null) => {
          const payRates = values(need.rates, of);
          return {
            ...values(need.miles, of),
            // On a team a rate is this driver's alone, so that it doesn't take the place of the other's own.
            ...(!need.rates.length
              ? {}
              : trip.drivers.length > 1
                ? { driverRates: [{ driverId, payRates }] }
                : { payRates }),
            ...(need.hours ? { paidHours: [{ driverId, hours: of("hours") }] } : {}),
          };
        };
        save.mutate(
          // All of it was missing when this was opened, which is what the server holds it to.
          { ...part((name) => Number(form[name])), was: part(() => null) },
          {
            onSuccess: () => {
              say(`Pay for ${trip.tripNumber} saved.`);
              close();
            },
          },
        );
      }}
    >
      {!closed ? (
        <p>{trip.tripNumber} is no longer closed. Edit it on the trip page.</p>
      ) : (
        <>
          {need.others && (
            <p>
              The load is split by loaded miles across trips. Enter the miles missing on each. They can't all
              be 0.
            </p>
          )}
          {nothing && !need.others && <p>Pay details are complete.</p>}
          <div className="pair">
            {need.miles.map((name) =>
              box(name, name === "loadedMiles" ? "Loaded miles" : "Empty miles", 99_999, "0.1"),
            )}
            {need.hours && box("hours", "Hours", 744, "0.01")}
            {need.rates.map((name: Rate) =>
              box(
                name,
                `${RATES[name].label}${{ dollars: ", $", percent: ", %", minutes: ", minutes" }[RATES[name].unit]}`,
                RATES[name].most,
                RATES[name].unit === "minutes" ? "1" : "0.0001",
              ),
            )}
          </div>
          {need.rates.length > 0 && (
            <p className="muted">
              Applies to this trip only
              {trip.drivers.length > 1 &&
                (need.miles.length ? ". Rates apply to this driver, miles to both" : " and this driver")}
              . Set driver rates to apply them to future trips.
            </p>
          )}
        </>
      )}
    </Sheet>
  );
}

/** Reads a statement as it is now, then asks about it. */
export function ApproveById({ id, close }: { id: string; close: () => void }) {
  const query = useStatement(id, true);
  return (
    <ReadingSheet
      query={{ ...query, data: query.isFetchedAfterMount ? query.data : undefined }}
      what="Statement"
      close={close}
    >
      {query.data && <Approve statement={query.data} close={close} />}
    </ReadingSheet>
  );
}
