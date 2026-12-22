import { type Body, OllieApiError } from "@olliefms/sdk";
import { type ReactNode, useState } from "react";
import { useInstall } from "../app.js";
import type { Driver } from "../fleet/model.js";
import type { useTerminals } from "../fleet/queries.js";
import { money } from "../loads/model.js";
import { openedOn } from "../save.js";
import { dayOf } from "../time.js";
import { useCan } from "../trips/queries.js";
import { fileNames, ScanBox } from "../ui/Documents.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import {
  ADJUSTS,
  type Adjustment,
  type Deduction,
  type Escrow,
  HOW_OFTEN,
  METHODS,
  type Method,
  nameSays,
  PERIODS,
  RATES,
  type Rate,
  type Rates,
  rateSays,
  type Schedule,
  type Statement,
  TAKES,
  USED,
} from "./model.js";
import { useEscrows, usePayees, usePaySave } from "./queries.js";

export type Terminal = NonNullable<ReturnType<typeof useTerminals>["data"]>[number];
type Person = { id: string; name: string };
type Draft = Record<string, string>;

const MOST = 9_999_999.99;

/** What a sheet's boxes hold, and what was changed in them. */
function useBoxes(first: Draft) {
  const [was] = useState(first);
  const [now, setNow] = useState(first);
  const set = (name: string, value: string) => setNow((all) => ({ ...all, [name]: value }));
  const typed = (name: string) => (now[name] ?? "").trim();
  const changed = (name: string) => typed(name) !== (was[name] ?? "").trim();
  const line = (name: string, label: string, more: { required?: boolean; most?: number } = {}) => (
    <label className="field">
      {label}
      <input
        required={more.required}
        maxLength={more.most ?? 200}
        value={now[name] ?? ""}
        onChange={(e) => set(name, e.target.value)}
      />
    </label>
  );
  const day = (name: string, label: string, more: { required?: boolean; min?: string } = {}) => (
    <label className="field">
      {label}
      <input
        type="date"
        required={more.required}
        min={more.min || undefined}
        value={now[name] ?? ""}
        onChange={(e) => set(name, e.target.value)}
      />
    </label>
  );
  const dollars = (name: string, label: string, more: { required?: boolean; zero?: boolean } = {}) => (
    <label className="field">
      {label}
      <input
        type="number"
        inputMode="decimal"
        required={more.required}
        min={more.zero ? 0 : 0.01}
        max={MOST}
        step="0.01"
        value={now[name] ?? ""}
        onChange={(e) => set(name, e.target.value)}
      />
    </label>
  );
  const choice = (name: string, label: string, options: Record<string, string>, first?: string) => (
    <label className="field">
      {label}
      <select required={!!first} value={now[name] ?? ""} onChange={(e) => set(name, e.target.value)}>
        {first && <option value="">{first}</option>}
        {Object.entries(options).map(([value, words]) => (
          <option key={value} value={value}>
            {words}
          </option>
        ))}
      </select>
    </label>
  );
  return { was, now, set, typed, changed, line, day, dollars, choice };
}
const number = (typed: string) => (typed ? Number(typed) : null);
const asDraft = (record: object, names: readonly string[]): Draft =>
  Object.fromEntries(
    names.map((name) => [name, String((record as Record<string, unknown>)[name] ?? "")] as const),
  );

function EscrowChoice(props: { driverId: string; value: string; set: (id: string) => void }) {
  const escrows = useEscrows(props.driverId);
  const open = (escrows.data ?? []).filter(({ closedOn }) => !closedOn);
  return (
    <>
      <label className="field">
        Escrow account
        <select required value={props.value} onChange={(e) => props.set(e.target.value)}>
          <option value="">Choose one</option>
          {open.map(({ id, name, balance }) => (
            <option key={id} value={id}>
              {name}, {money(balance)}
            </option>
          ))}
        </select>
      </label>
      {escrows.data && !open.length && (
        <p className="old">
          This driver has no open escrow account. Open one on the driver's pay page first.
        </p>
      )}
    </>
  );
}

/** Adds one amount to a driver's pay, or takes one off, once. */
export function AddAdjustment(props: {
  driver?: Person;
  /** The draft it goes straight onto. */
  statement?: Statement;
  /** The approved statement it puts right. */
  corrects?: Statement;
  close: () => void;
}) {
  const { statement, corrects, close } = props;
  const { client } = useInstall().session;
  const may = useCan();
  const { payees, everybody } = usePayees();
  const boxes = useBoxes({ driverId: props.driver?.id ?? "", occurredOn: dayOf(Date.now()) });
  const { now, set, typed } = boxes;
  const [files, setFiles] = useState<File[]>([]);
  // Kept, because trying again clears the refusal that asked for a reason.
  const [asks, setAsks] = useState(false);
  const driverId = now.driverId ?? "";
  const charge = now.kind === "chargeback";
  const save = usePaySave(
    async ({ body }: { body: Body<"payAdjustments.create">; papers: string[] }, idempotencyKey) => {
      const document =
        charge && files.length
          ? await client.documents.create(
              {
                metadata: { type: "other", title: "Chargeback", links: [{ kind: "driver", id: driverId }] },
                pages: files,
              },
              { idempotencyKey: `${idempotencyKey}-scan` },
            )
          : undefined;
      return client.payAdjustments.create(
        { ...body, ...(document ? { documentId: document.id } : {}) },
        { idempotencyKey },
      );
    },
  );
  const missing =
    save.error instanceof OllieApiError && save.error.code === "documents-missing" ? save.error : undefined;
  return (
    <Sheet
      title={
        corrects
          ? `Correct ${nameSays(corrects)}`
          : statement
            ? `Add to ${nameSays(statement)}`
            : `Adjust ${props.driver ? `${props.driver.name}'s` : "a driver's"} pay`
      }
      submit="Add it"
      busy={save.isPending}
      problem={missing ? undefined : save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            papers: charge ? fileNames(files) : [],
            body: {
              driverId,
              kind: now.kind as Adjustment["kind"],
              amount: Number(typed("amount")),
              note: typed("note"),
              ...(typed("occurredOn") ? { occurredOn: typed("occurredOn") } : {}),
              ...(typed("reference") ? { reference: typed("reference") } : {}),
              ...(statement ? { settlementId: statement.id } : {}),
              ...(corrects ? { correctsSettlementId: corrects.id } : {}),
              ...(now.kind === "escrow_withdrawal" ? { escrowAccountId: typed("escrow") } : {}),
              ...(charge && typed("waive") ? { waiveDocuments: typed("waive") } : {}),
            },
          },
          {
            onSuccess: () => {
              say(
                statement
                  ? "It is on the statement."
                  : "It waits for the driver's next statement that reaches its day.",
              );
              close();
            },
            onError: (e) => {
              if (e instanceof OllieApiError && e.code === "documents-missing") setAsks(true);
            },
          },
        )
      }
    >
      {corrects && (
        <p className="muted">
          An approved statement keeps its lines. The correction goes on the driver's next one, and both name
          each other.
        </p>
      )}
      {!props.driver && (
        <>
          {boxes.choice(
            "driverId",
            "Driver",
            Object.fromEntries(payees.map(({ id, name }) => [id, name])),
            "Choose one",
          )}
          {!everybody && (
            <p className="muted">
              Only drivers with a statement are listed, as you aren't shown the drivers.
            </p>
          )}
        </>
      )}
      <div className="pair">
        {boxes.choice("kind", "What for", ADJUSTS, "Choose one")}
        {boxes.dollars("amount", "Amount, $", { required: true })}
      </div>
      {now.kind === "escrow_withdrawal" && driverId && (
        <EscrowChoice
          key={driverId}
          driverId={driverId}
          value={now.escrow ?? ""}
          set={(id) => set("escrow", id)}
        />
      )}
      {boxes.line("note", "Why, as the driver reads it", { required: true, most: 1000 })}
      <div className="pair">
        {boxes.day("occurredOn", "Day it belongs to", { required: true })}
        {boxes.line("reference", "Reference", { most: 120 })}
      </div>
      {charge && (
        <>
          {may("documents.create") && <ScanBox label="The paper behind it" onChange={setFiles} />}
          {asks && (
            <p className="problem" role="alert">
              {missing?.message ?? "A chargeback to this driver needs the paper behind it."}
            </p>
          )}
          {boxes.line("waive", "If there is no paper, say why", {
            required: asks && !files.length,
            most: 500,
          })}
        </>
      )}
    </Sheet>
  );
}

const ADJUSTMENT = ["amount", "occurredOn", "note", "reference"] as const;
export function EditAdjustment({ adjustment, close }: { adjustment: Adjustment; close: () => void }) {
  const { client } = useInstall().session;
  const [given] = useState(adjustment);
  const boxes = useBoxes(asDraft(given, ADJUSTMENT));
  const [guard] = useState(() => openedOn("adjustment"));
  const save = usePaySave(async (body: Body<"payAdjustments.update">, idempotencyKey) => {
    await guard(idempotencyKey, async () => {
      const now = asDraft(await client.payAdjustments.get(given.id), ADJUSTMENT);
      return Object.keys(body).some((name) => now[name] !== boxes.was[name]);
    });
    return client.payAdjustments.update(given.id, body, { idempotencyKey });
  });
  return (
    <Sheet
      title={`Change: ${ADJUSTS[given.kind].toLowerCase()}`}
      submit="Save changes"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const body = Object.fromEntries(
          ADJUSTMENT.filter(boxes.changed).map((name) => [
            name,
            name === "amount" ? Number(boxes.typed(name)) : boxes.typed(name) || null,
          ]),
        );
        if (!Object.keys(body).length) return close();
        save.mutate(body, { onSuccess: close });
      }}
    >
      {boxes.dollars("amount", "Amount, $", { required: true })}
      {boxes.line("note", "Why, as the driver reads it", { required: true, most: 1000 })}
      <div className="pair">
        {boxes.day("occurredOn", "Day it belongs to", { required: true })}
        {boxes.line("reference", "Reference", { most: 120 })}
      </div>
    </Sheet>
  );
}

export function VoidAdjustment({ adjustment, close }: { adjustment: Adjustment; close: () => void }) {
  const { client } = useInstall().session;
  const boxes = useBoxes({ reason: "" });
  const what = `${ADJUSTS[adjustment.kind]}, ${money(adjustment.amount)}`;
  const save = usePaySave((reason: string, idempotencyKey) =>
    client.payAdjustments.void(adjustment.id, { reason }, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Void: ${what}`}
      submit="Void it"
      dismiss="Keep it"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(boxes.typed("reason"), {
          onSuccess: () => {
            say(`Voided: ${what}.`);
            close();
          },
        })
      }
    >
      <p className="muted">No statement counts it any more. It stays on record with your reason.</p>
      {boxes.line("reason", "Why?", { required: true, most: 500 })}
    </Sheet>
  );
}

const DEDUCTION = [
  "description",
  "amount",
  "frequency",
  "startsOn",
  "endsOn",
  "totalAmount",
  "leaseReference",
] as const;
/** What is taken off every statement, or once a month: new, or changed. */
export function DeductionForm(props: { driver: Person; deduction?: Deduction; close: () => void }) {
  const { driver, close } = props;
  const { client } = useInstall().session;
  const [given] = useState(props.deduction);
  const boxes = useBoxes(
    given
      ? asDraft(given, DEDUCTION)
      : { frequency: "every_statement", startsOn: dayOf(Date.now()), startingPaid: "" },
  );
  const { now, set, typed, changed } = boxes;
  const kind = given?.kind ?? now.kind;
  const [guard] = useState(() => openedOn("deduction"));
  const read = (name: string) =>
    name === "amount" || name === "totalAmount" ? number(typed(name)) : typed(name) || null;
  const save = usePaySave(async (body: Record<string, unknown>, idempotencyKey) => {
    if (!given) return client.payDeductions.create(body as Body<"payDeductions.create">, { idempotencyKey });
    await guard(idempotencyKey, async () => {
      const theirs = (await client.payDeductions.list(driver.id)).items.find(({ id }) => id === given.id);
      const said = theirs && asDraft(theirs, DEDUCTION);
      return !said || Object.keys(body).some((name) => said[name] !== boxes.was[name]);
    });
    return client.payDeductions.update(given.id, body, { idempotencyKey });
  });
  return (
    <Sheet
      title={
        given ? `Change ${TAKES[given.kind].toLowerCase()}` : `Take a regular amount off ${driver.name}'s pay`
      }
      submit={given ? "Save changes" : "Set it up"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const names = DEDUCTION.filter(given ? changed : (name) => typed(name));
        const body: Record<string, unknown> = Object.fromEntries(names.map((name) => [name, read(name)]));
        if (given && !names.length) return close();
        if (!given)
          Object.assign(body, {
            driverId: driver.id,
            kind,
            ...(typed("startingPaid") ? { startingPaid: Number(typed("startingPaid")) } : {}),
            ...(kind === "escrow_deposit" ? { escrowAccountId: typed("escrow") } : {}),
          });
        save.mutate(body, { onSuccess: close });
      }}
    >
      {!given && boxes.choice("kind", "What for", TAKES, "Choose one")}
      {!given && kind === "escrow_deposit" && (
        <EscrowChoice driverId={driver.id} value={now.escrow ?? ""} set={(id) => set("escrow", id)} />
      )}
      {(kind === "loan" || kind === "escrow_deposit") && (
        <p className="muted">
          It is taken only as far as the pay goes. What can't be taken isn't owed from the next statement.
        </p>
      )}
      {boxes.line("description", "Description, printed on the statement")}
      <div className="pair">
        {boxes.dollars("amount", "Amount each time, $", { required: true })}
        {boxes.choice("frequency", "How often", HOW_OFTEN)}
        {boxes.day("startsOn", "Starts", { required: true })}
        {boxes.day("endsOn", "Ends, if on a day", { min: now.startsOn })}
        {boxes.dollars("totalAmount", "Stops once this much is paid, $")}
        {!given && boxes.dollars("startingPaid", "Of that, paid already, $", { zero: true })}
      </div>
      {boxes.line("leaseReference", "Clause of the lease that allows it", { most: 200 })}
    </Sheet>
  );
}

const ESCROW = ["name", "targetAmount", "minimumAmount"] as const;
export function EscrowForm(props: { driver: Person; escrow?: Escrow; close: () => void }) {
  const { driver, close } = props;
  const { client } = useInstall().session;
  const [given] = useState(props.escrow);
  const boxes = useBoxes(given ? asDraft(given, ESCROW) : { name: "Escrow" });
  const [guard] = useState(() => openedOn("account"));
  const save = usePaySave(async (body: Record<string, unknown>, idempotencyKey) => {
    if (!given)
      return client.escrowAccounts.create(body as Body<"escrowAccounts.create">, { idempotencyKey });
    await guard(idempotencyKey, async () => {
      const now = asDraft(await client.escrowAccounts.get(given.id), ESCROW);
      return Object.keys(body).some((name) => now[name] !== boxes.was[name]);
    });
    return client.escrowAccounts.update(given.id, body, { idempotencyKey });
  });
  return (
    <Sheet
      title={given ? `Change ${given.name}` : `Open an escrow account for ${driver.name}`}
      submit={given ? "Save changes" : "Open it"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const names = ESCROW.filter(given ? boxes.changed : (name) => boxes.typed(name));
        if (given && !names.length) return close();
        save.mutate(
          {
            ...(given ? {} : { driverId: driver.id }),
            ...Object.fromEntries(
              names.map((name) => [name, name === "name" ? boxes.typed(name) : number(boxes.typed(name))]),
            ),
          },
          { onSuccess: close },
        );
      }}
    >
      {boxes.line("name", "Name", { required: true, most: 100 })}
      <div className="pair">
        {boxes.dollars("targetAmount", "Target, $")}
        {boxes.dollars("minimumAmount", "Meant to keep at least, $")}
      </div>
      <p className="muted">
        Neither stops anything: this app only says when they are passed. To end the deposits at the target,
        set "Stops once this much is paid" on the regular deduction.
      </p>
      {!given && (
        <p className="muted">
          A regular deduction fills it. An adjustment pays out of it. Both move the money once their statement
          is approved.
        </p>
      )}
    </Sheet>
  );
}

const POSTED = { interest: "Interest you pay on it", opening: "What it held before it was kept here" };
export function EscrowEntry({ escrow, close }: { escrow: Escrow; close: () => void }) {
  const { client } = useInstall().session;
  const boxes = useBoxes({ kind: "interest", occurredOn: dayOf(Date.now()) });
  const { typed } = boxes;
  const save = usePaySave((body: Body<"escrowAccounts.entries.create">, idempotencyKey) =>
    client.escrowAccounts.entries.create(escrow.id, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Add money to ${escrow.name}`}
      submit="Add it"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            kind: typed("kind") as keyof typeof POSTED,
            amount: Number(typed("amount")),
            occurredOn: typed("occurredOn"),
            ...(typed("note") ? { note: typed("note") } : {}),
          },
          { onSuccess: close },
        )
      }
    >
      {boxes.choice("kind", "What it is", POSTED)}
      <div className="pair">
        {boxes.dollars("amount", "Amount, $", { required: true })}
        {boxes.day("occurredOn", "Day", { required: true })}
      </div>
      {boxes.line("note", "Note", { most: 500 })}
    </Sheet>
  );
}

const RATE_NAMES = Object.keys(RATES) as Rate[];
const ratesDraft = (rates: Rates | undefined): Draft => asDraft(rates ?? {}, ["payMethod", ...RATE_NAMES]);

/** The rates a driver, or everyone at a terminal, is paid by. */
export function RatesForm(
  props: { close: () => void } & (
    | { driver: Driver; terminal: Terminal | undefined }
    | { driver?: undefined; terminal: Terminal }
  ),
) {
  const { close, terminal, driver } = props;
  const { client } = useInstall().session;
  const { payees } = usePayees();
  const [given] = useState(driver ?? terminal);
  const first = (from: Driver | Terminal): Draft => ({
    ...ratesDraft(from.payRates),
    through: ("settlesThroughDriverId" in from && from.settlesThroughDriverId) || "",
  });
  const boxes = useBoxes(given ? first(given) : {});
  const { now, set, typed, changed } = boxes;
  const [guard] = useState(() => openedOn(driver ? "driver" : "terminal"));
  const save = usePaySave(
    async (
      body: { payRates?: Body<"drivers.update">["payRates"]; settlesThroughDriverId?: string | null },
      idempotencyKey,
    ) => {
      if (!given) return;
      const read = () => (driver ? client.drivers.get(given.id) : client.terminals.get(given.id));
      await guard(idempotencyKey, async () => {
        const theirs = first(await read());
        return Object.keys(theirs).some((name) => changed(name) && theirs[name] !== boxes.was[name]);
      });
      if (driver) await client.drivers.update(given.id, body, { idempotencyKey });
      else await client.terminals.update(given.id, body, { idempotencyKey });
    },
    ["drivers", "terminals", "trips"],
  );
  if (!given) return null;
  // Under a driver's own rates lie the terminal's.
  const under = driver ? terminal?.payRates : undefined;
  const method = (now.payMethod || under?.payMethod || "per_mile") as Method;
  const name = driver ? driver.name : terminal.name;
  return (
    <Sheet
      title={driver ? `How ${name} is paid` : `How drivers of ${name} are paid`}
      submit="Save changes"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const payRates = Object.fromEntries(
          (["payMethod", ...RATE_NAMES] as const)
            .filter(changed)
            .map((rate) => [rate, rate === "payMethod" ? typed(rate) || null : number(typed(rate))]),
        );
        const body = {
          ...(Object.keys(payRates).length ? { payRates } : {}),
          ...(changed("through") ? { settlesThroughDriverId: typed("through") || null } : {}),
        };
        if (!Object.keys(body).length) return close();
        save.mutate(body, {
          onSuccess: () => {
            say(`How ${driver ? `${name} is` : `drivers of ${name} are`} paid is saved.`);
            close();
          },
        });
      }}
    >
      <p className="muted">
        Rates are fixed when a trip is dispatched, so these count for trips dispatched from now on.
        {driver && " A box left empty takes the terminal's rate."}
      </p>
      <label className="field">
        Paid
        <select value={now.payMethod ?? ""} onChange={(e) => set("payMethod", e.target.value)}>
          <option value="">
            {under?.payMethod
              ? `As at the terminal: ${METHODS[under.payMethod].toLowerCase()}`
              : "By the mile, as nothing else is said"}
          </option>
          {Object.entries(METHODS).map(([value, words]) => (
            <option key={value} value={value}>
              {words}
            </option>
          ))}
        </select>
      </label>
      <div className="pair">
        {USED[method].map((rate) => {
          const { label, unit, most } = RATES[rate];
          const theirs = under?.[rate];
          return (
            <label key={rate} className="field">
              {label}
              {{ dollars: ", $", percent: ", %", minutes: ", minutes" }[unit]}
              <input
                type="number"
                inputMode="decimal"
                min={0}
                max={most}
                step={unit === "minutes" ? 1 : 0.0001}
                placeholder={typeof theirs === "number" ? `Terminal's: ${rateSays(rate, theirs)}` : ""}
                value={now[rate] ?? ""}
                onChange={(e) => set(rate, e.target.value)}
              />
            </label>
          );
        })}
      </div>
      {driver && (
        <label className="field">
          On whose statement
          <select value={now.through ?? ""} onChange={(e) => set("through", e.target.value)}>
            <option value="">Their own</option>
            {payees
              .filter(({ id }) => id !== driver.id)
              .map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}'s, who hired them
                </option>
              ))}
            {now.through && !payees.some(({ id }) => id === now.through) && (
              <option value={now.through}>As it is now</option>
            )}
          </select>
        </label>
      )}
    </Sheet>
  );
}

/** How often statements are made and when they are paid: the company's, or one terminal's own. */
export function ScheduleForm(props: { schedule: Schedule | null; terminal?: Terminal; close: () => void }) {
  const { terminal, close } = props;
  const { client } = useInstall().session;
  const [given] = useState(props.schedule);
  const first = (schedule: Schedule | null): Draft => ({
    frequency: schedule?.frequency ?? "",
    anchor: schedule?.anchor ?? "",
    offset: String(schedule?.payDayOffsetDays ?? ""),
  });
  const boxes = useBoxes(first(given));
  const { now, typed } = boxes;
  const every = now.frequency === "weekly" || now.frequency === "biweekly";
  const [guard] = useState(() => openedOn("schedule"));
  const save = usePaySave(
    async (paySchedule: Schedule | null, idempotencyKey) => {
      await guard(idempotencyKey, async () => {
        const theirs = terminal
          ? (await client.terminals.get(terminal.id)).paySchedule
          : (await client.settings.paySchedule.get()).paySchedule;
        return JSON.stringify(first(theirs)) !== JSON.stringify(boxes.was);
      });
      if (terminal) await client.terminals.update(terminal.id, { paySchedule }, { idempotencyKey });
      else await client.settings.paySchedule.put({ paySchedule }, { idempotencyKey });
    },
    ["terminals"],
  );
  return (
    <Sheet
      title={terminal ? `Pay schedule of ${terminal.name}` : "The company's pay schedule"}
      submit="Save changes"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          now.frequency
            ? {
                frequency: now.frequency as Schedule["frequency"],
                ...(every ? { anchor: typed("anchor") } : {}),
                payDayOffsetDays: Number(typed("offset")),
              }
            : null,
          {
            onSuccess: () => {
              say("The pay schedule is saved. Statements started from now on follow it.");
              close();
            },
          },
        )
      }
    >
      <label className="field">
        Statements are made
        <select value={now.frequency} onChange={(e) => boxes.set("frequency", e.target.value)}>
          <option value="">{terminal ? "As the company's are" : "On no schedule"}</option>
          {Object.entries(PERIODS).map(([value, words]) => (
            <option key={value} value={value}>
              {words}
            </option>
          ))}
        </select>
      </label>
      {now.frequency && (
        <div className="pair">
          {every && boxes.day("anchor", "First day of any one period", { required: true })}
          <label className="field">
            Paid this many days after a period ends
            <input
              type="number"
              inputMode="numeric"
              required
              min={0}
              max={31}
              step={1}
              value={now.offset}
              onChange={(e) => boxes.set("offset", e.target.value)}
            />
          </label>
        </div>
      )}
    </Sheet>
  );
}

/** What is left of a deduction, in words. */
export const deductionSays = (deduction: Deduction): ReactNode =>
  [
    HOW_OFTEN[deduction.frequency],
    deduction.remaining !== null &&
      `${money(deduction.remaining)} of ${money(deduction.totalAmount ?? 0)} left`,
    deduction.leaseReference && `Lease ${deduction.leaseReference}`,
  ]
    .filter(Boolean)
    .join(". ");
