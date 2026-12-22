import type { Body, Result } from "@olliefms/sdk";
import { type ReactNode, useState } from "react";
import { useNavigate } from "react-router";
import { useInstall, useOnline } from "../app.js";
import { useTerminals } from "../fleet/queries.js";
import { money } from "../loads/model.js";
import { openedOn, refused } from "../save.js";
import { dayFull, dayOf } from "../time.js";
import { useCan, useHolds, useTrip } from "../trips/queries.js";
import { download } from "../ui/download.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { useSheets } from "../ui/Sheets.js";
import { AddAdjustment } from "./Forms.js";
import {
  filledIn,
  isTripPay,
  type Lacks,
  type Line,
  lacks,
  nameSays,
  PAID_BY,
  periodSays,
  RATES,
  type Rate,
  rateSays,
  SKIPPED,
  type Statement,
  sameStatement,
  sameSums,
} from "./model.js";
import { usePayees, usePaySave, useStatement } from "./queries.js";

/** A button that opens a sheet. */
export function Opens(props: {
  children: ReactNode;
  sheet: (close: () => void) => ReactNode;
  main?: boolean;
  /** What it is about, for whoever hears the button without seeing what is beside it. */
  about?: string;
}) {
  const online = useOnline();
  const show = useSheets();
  return (
    <button
      type="button"
      className={`button${props.main ? "" : " quiet"}`}
      disabled={!online}
      onClick={() => show(props.sheet)}
    >
      {props.children}
      {props.about && <span className="hidden"> {props.about}</span>}
    </button>
  );
}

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
              {drivers.length} left out, because {SKIPPED[reason] ?? reason}
              {known.length === drivers.length ? `: ${known.join(", ")}.` : "."}
            </p>
          );
        })}
      </Sheet>
    );
  return (
    <Sheet
      title="Start statements"
      submit="Start them"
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
                  : "Nobody has anything to settle for that period who hasn't a draft already.",
              );
              close();
            },
          },
        )
      }
    >
      <p className="muted">
        Every driver with something to settle, and no draft yet, gets one. Nothing is paid and no driver is
        told until a statement is approved. A driver who is archived isn't included: start theirs on their own
        pay page.
      </p>
      <label className="field">
        A day in the pay period, empty for the latest that has ended
        <input
          type="date"
          value={form.periodEnd}
          onChange={(e) => setForm({ ...form, periodEnd: e.target.value })}
        />
      </label>
      {bases.length > 1 && (
        <label className="field">
          For
          <select value={form.terminalId} onChange={(e) => setForm({ ...form, terminalId: e.target.value })}>
            <option value="">Every terminal's drivers</option>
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
  latest: "The latest pay period that has ended",
  with: "The pay period with a certain day in it",
  own: "Days I choose myself",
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
      title={`Start a statement for ${driver.name}`}
      submit="Start it"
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
        For
        <select value={days} onChange={(e) => setDays(e.target.value as keyof typeof DAYS)}>
          {Object.entries(DAYS).map(([value, words]) => (
            <option key={value} value={value}>
              {words}
            </option>
          ))}
        </select>
      </label>
      {days === "with" && box("periodEnd", "A day in the pay period")}
      {days === "own" && (
        <>
          <div className="pair">
            {box("periodStart", "First day")}
            {box("periodEnd", "Last day", form.periodStart)}
          </div>
          {box("payDate", "To be paid")}
        </>
      )}
    </Sheet>
  );
}

export function Totals({ statement }: { statement: Statement }) {
  const { earnings, deductions, netPay, carriedOut, status } = statement;
  // The server leaves out a trip whose pay it doesn't know, so what follows from the sum isn't known either.
  const short = statement.incompleteTripIds.length > 0;
  return (
    <dl className="facts">
      <div>
        <dt>{short ? "Earned, so far as known" : "Earned"}</dt>
        <dd>{money(earnings)}</dd>
      </div>
      <div>
        <dt>Taken off</dt>
        <dd>{money(deductions)}</dd>
      </div>
      <div className="total">
        <dt>{status === "paid" ? "Paid" : "To pay"}</dt>
        <dd>{short ? "Not known yet" : money(netPay)}</dd>
      </div>
      {carriedOut > 0 && !short && (
        <div>
          <dt>Owed from the next statement</dt>
          <dd>{money(carriedOut)}</dd>
        </div>
      )}
    </dl>
  );
}

function Approve({ statement: given, close }: { statement: Statement; close: () => void }) {
  const { client } = useInstall().session;
  // What is approved is what is shown here, whatever has been added since.
  const [statement] = useState(given);
  const today = dayOf(Date.now());
  const save = usePaySave(async (_: null, idempotencyKey) => {
    // Looked at on every try: a lost answer doesn't say whether it was approved, or what was added since.
    const now = await client.settlements.get(statement.id);
    if (now.status !== "draft" && sameSums(now, statement)) return now;
    if (!sameStatement(now, statement))
      throw new Error(
        "Somebody else changed this statement while it was open here. Nothing is approved. Open it again to see how it is now.",
      );
    return client.settlements.approve(statement.id, { idempotencyKey });
  });
  return (
    <Sheet
      title={`Approve ${statement.driverName}'s statement?`}
      submit="Approve it"
      dismiss="Not yet"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(null, {
          onSuccess: (approved) => {
            if (sameSums(approved, statement)) say(`${nameSays(approved)} is approved.`);
            else
              say(
                `${nameSays(approved)} is approved with ${money(approved.netPay)} to pay, not the ${money(statement.netPay)} shown, because it changed at that moment. Check it, and open it again if that is wrong.`,
                true,
              );
            close();
          },
        })
      }
    >
      <p className="muted">
        {periodSays(statement, today)}. To be paid {dayFull(statement.payDate, today)}.
      </p>
      <Totals statement={statement} />
      <p>
        {statement.driverName} is told and can read it. The trips, expenses and adjustments it counts can't
        change unless it is opened again.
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
          failed.push(`${nameSays(statement)}: it was changed meanwhile, so look at it first.`);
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
      title={one ? `Record payment of ${nameSays(one)}` : "Record a pay day"}
      submit={one ? "Record it" : `Record ${paying.length} as paid`}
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
                ? `${nameSays(one)} is recorded as paid.`
                : `${done} statement${done === 1 ? " is" : "s are"} recorded as paid.`;
              if (failed.length) say(`${done ? `${words} ` : ""}Not recorded: ${failed.join(" ")}`, true);
              else say(words);
              close();
            },
          },
        );
      }}
    >
      <p className="muted">
        This records a payment you made. It moves no money, and a paid statement never changes again.
      </p>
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
        {!one && " in all"}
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
          How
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
        {one ? "Check or trace number" : "Trace number, if they share one"}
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
      title={draft ? "Dates and notes" : "Office notes"}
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
          {day("payDate", "To be paid")}
          {note("driverNotes", "Notes printed on it for the driver")}
        </>
      )}
      {note("internalNotes", "Notes for the office only")}
    </Sheet>
  );
}

/** Asks before something that needs no more than a yes. */
export function Sure(props: {
  title: string;
  submit: string;
  dismiss: string;
  words: string;
  done: string;
  change: (idempotencyKey: string) => Promise<unknown>;
  after?: () => void;
  close: () => void;
}) {
  const save = usePaySave((_: null, idempotencyKey) => props.change(idempotencyKey));
  return (
    <Sheet
      title={props.title}
      submit={props.submit}
      dismiss={props.dismiss}
      busy={save.isPending}
      problem={save.error?.message}
      close={props.close}
      onSubmit={() =>
        save.mutate(null, {
          onSuccess: () => {
            say(props.done);
            props.close();
            props.after?.();
          },
        })
      }
    >
      <p>{props.words}</p>
    </Sheet>
  );
}

/** Everything this person can do to a statement. */
export function StatementActions({ statement }: { statement: Statement }) {
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const go = useNavigate();
  const [problem, setProblem] = useState("");
  const { status, id, driverName } = statement;
  const missing = statement.incompleteTripIds.length > 0;
  const pdf = async () => {
    setProblem("");
    try {
      await download(client.settlements.pdf(id), `${statement.number ?? `${driverName} draft`}.pdf`);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "It can't be downloaded.");
    }
  };
  return (
    <>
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
            Add to it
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
            Correct on the next one
          </Opens>
        )}
        {status !== "paid" && may("settlements.update") && (
          <Opens sheet={(close) => <Edit statement={statement} close={close} />}>
            {status === "draft" ? "Dates and notes" : "Office notes"}
          </Opens>
        )}
        <button type="button" className="button quiet" disabled={!online} onClick={pdf}>
          Download PDF
        </button>
        {status === "approved" && may("settlements.reopen") && (
          <Opens
            sheet={(close) => (
              <Sure
                title={`Open ${nameSays(statement)} again?`}
                submit="Open it again"
                dismiss="Leave it"
                words="It is a draft again and keeps its number. The driver can't read it until it is approved again."
                done={`${nameSays(statement)} is a draft again.`}
                change={(idempotencyKey) => client.settlements.reopen(id, { idempotencyKey })}
                close={close}
              />
            )}
          >
            Open again
          </Opens>
        )}
        {status === "draft" && may("settlements.delete") && (
          <Opens
            sheet={(close) => (
              <Sure
                title={`Delete ${driverName}'s draft?`}
                submit="Delete it"
                dismiss="Keep it"
                words="What it counts isn't lost. It waits for the driver's next statement."
                done={`${driverName}'s draft is deleted.`}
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
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

/** Holds a line of a draft over to the next statement, or lets it back. */
export function Hold({ id, line, held }: { id: string; line: Line; held: boolean }) {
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
              say(
                `${line.description} ${held ? "is back on this statement" : "waits for the next statement"}.`,
              ),
          })
        }
      >
        {held ? "Count it now" : "Hold for the next one"}
        <span className="hidden">, {line.description}</span>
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
  return (
    holds("pay:write") &&
    holds("pay:read") &&
    (["trips.get", "trips.update", "trips.reopen", "trips.complete"] as const).every(may)
  );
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
      Fill in what is missing
    </Opens>
  );
}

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
  // Set once the trip may have been opened from here, until it is known to be completed again.
  const [begun, setBegun] = useState(false);
  const save = usePaySave(
    async (body: Body<"trips.update">) => {
      const now = await client.trips.get(trip.id);
      if (!begun && now.status !== trip.status)
        throw new Error(`${trip.tripNumber} isn't completed any more, so change it on its own page.`);
      const held = filledIn(now, body, driverId);
      if (held === "otherwise" || (held === "yes" && !begun))
        throw new Error(
          `Somebody else has filled in the pay for ${trip.tripNumber}. Nothing is changed. Open this again to see how it is now.`,
        );
      if (held === "yes" && now.status === "completed") return;
      setBegun(true);
      let problem: unknown;
      // A completed trip takes no changes, so it is opened for a moment and completed again.
      try {
        await client.trips.reopen(trip.id);
        if (held !== "yes") await client.trips.update(trip.id, body);
      } catch (e) {
        problem = e;
      }
      // Left open, it would drop off the statement, which could then be approved without it.
      try {
        await client.trips.complete(trip.id);
        setBegun(false);
      } catch {
        const open = `${trip.tripNumber} may be open now, and an open trip isn't on the statement. Don't approve it until the trip is completed again: save this again, or complete it on its own page.`;
        say(open, true);
        throw new Error(open);
      }
      if (problem) throw problem;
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
  // A trip's own rate counts for everybody on it, so it takes the place of a rate a co-driver has.
  const replaced = (trip.pay ?? [])
    .filter((one) => one.driverId !== driverId)
    .flatMap((one) =>
      need.rates.flatMap((name) => {
        const value = one.rates[name]?.value;
        return typeof value === "number" && form[name] && Number(form[name]) !== value
          ? `${trip.drivers.find(({ id }) => id === one.driverId)?.name ?? "The other driver"} is paid ${RATES[name].label.toLowerCase()} ${rateSays(name, value)}, and would be paid ${rateSays(name, Number(form[name]))} on this trip instead.`
          : [];
      }),
    );
  // Bringing a cancelled trip back to change it could dispatch its truck again.
  const cannot = trip.status === "cancelled" || nothing;
  return (
    <Sheet
      title={`${driver}'s pay for ${trip.tripNumber}`}
      submit={cannot ? "Close" : "Save"}
      dismiss={cannot ? "Go back" : "Cancel"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        if (cannot) return close();
        const read = (names: string[]) => Object.fromEntries(names.map((name) => [name, Number(form[name])]));
        save.mutate(
          {
            ...read(need.miles),
            ...(need.rates.length ? { payRates: read(need.rates) } : {}),
            ...(need.hours ? { paidHours: [{ driverId, hours: Number(form.hours) }] } : {}),
          },
          {
            onSuccess: () => {
              say(`The pay for ${trip.tripNumber} is filled in.`);
              close();
            },
          },
        );
      }}
    >
      {trip.status === "cancelled" ? (
        <p>
          This trip was cancelled, and a cancelled trip takes no changes. To pay for it, add the amount once
          by hand and hold the trip. It comes back on each new statement, so hold it there too and don't pay
          it again.
        </p>
      ) : (
        <>
          {need.others && (
            <p>
              Other trips carried part of the same load, and this trip's share is worked out from the loaded
              miles of each. Enter them on the trips that have none. They can't all be 0.
            </p>
          )}
          {nothing && !need.others && <p>Nothing is missing any more.</p>}
          <div className="pair">
            {need.miles.map((name) =>
              box(name, name === "loadedMiles" ? "Loaded miles" : "Empty miles", 99_999, "0.1"),
            )}
            {need.hours && box("hours", "Hours worked", 744, "0.01")}
            {need.rates.map((name: Rate) =>
              box(
                name,
                `${RATES[name].label}${{ dollars: ", $", percent: ", %", minutes: ", minutes" }[RATES[name].unit]}`,
                RATES[name].most,
                RATES[name].unit === "minutes" ? "1" : "0.0001",
              ),
            )}
          </div>
          {replaced.length > 0 && (
            <label>
              <input type="checkbox" required />
              <span>{replaced.join(" ")} That is right.</span>
            </label>
          )}
          {need.rates.length > 0 && (
            <p className="muted">
              What you enter counts for this trip only
              {trip.drivers.length > 1 && ", and for both its drivers"}. Set the driver's own rates so that
              the next trip has them.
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
