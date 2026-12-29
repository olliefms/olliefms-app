import { type Body, OllieApiError } from "@olliefms/sdk";
import { type ReactNode, useState } from "react";
import { useInstall } from "../app.js";
import type { Driver } from "../fleet/model.js";
import type { useTerminals } from "../fleet/queries.js";
import { money } from "../loads/model.js";
import { openedOn } from "../save.js";
import { dayOf } from "../time.js";
import { useCan } from "../trips/queries.js";
import { number, useBoxes } from "../ui/boxes.js";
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
import { OpenBonuses } from "./OpenBonuses.js";
import type { PayPlan } from "./plans.js";
import { useEscrows, usePayees, usePaySave } from "./queries.js";

export type Terminal = NonNullable<ReturnType<typeof useTerminals>["data"]>[number];
type Person = { id: string; name: string };
type Draft = Record<string, string>;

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
        <p className="old">No open escrow account. Open one on the driver's pay page.</p>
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
      submit="Add"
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
                  ? "Added to the statement."
                  : "Added. It goes on the statement that covers its date.",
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
      {corrects && <p className="muted">The correction is added to the driver's next statement.</p>}
      {!props.driver && (
        <>
          {boxes.choice(
            "driverId",
            "Driver",
            Object.fromEntries(payees.map(({ id, name }) => [id, name])),
            "Choose one",
          )}
          {!everybody && <p className="muted">Only drivers with a statement are listed.</p>}
        </>
      )}
      <div className="pair">
        {boxes.choice("kind", "Type", ADJUSTS, "Choose one")}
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
      {boxes.line("note", "Reason (visible to driver)", { required: true, most: 1000 })}
      <div className="pair">
        {boxes.day("occurredOn", "Date", { required: true })}
        {boxes.line("reference", "Reference", { most: 120 })}
      </div>
      {charge && (
        <>
          {may("documents.create") && <ScanBox label="Supporting document" onChange={setFiles} />}
          {asks && (
            <p className="problem" role="alert">
              {missing?.message ?? "A supporting document is required for this chargeback."}
            </p>
          )}
          {boxes.line("waive", "Reason for no document", {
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
      title={`Edit: ${ADJUSTS[given.kind].toLowerCase()}`}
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
      {boxes.line("note", "Reason (visible to driver)", { required: true, most: 1000 })}
      <div className="pair">
        {boxes.day("occurredOn", "Date", { required: true })}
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
      submit="Void"
      dismiss="Cancel"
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
      <p className="muted">It's removed from pay and kept on record with your reason.</p>
      {boxes.line("reason", "Reason", { required: true, most: 500 })}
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
      title={given ? `Edit ${TAKES[given.kind].toLowerCase()}` : `Recurring deduction: ${driver.name}`}
      submit={given ? "Save changes" : "Set up"}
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
      {!given && boxes.choice("kind", "Type", TAKES, "Choose one")}
      {!given && kind === "escrow_deposit" && (
        <EscrowChoice driverId={driver.id} value={now.escrow ?? ""} set={(id) => set("escrow", id)} />
      )}
      {(kind === "loan" || kind === "escrow_deposit") && (
        <p className="muted">Limited to available pay. Any shortfall isn't carried over.</p>
      )}
      {boxes.line("description", "Statement description")}
      <div className="pair">
        {boxes.dollars("amount", "Amount, $", { required: true })}
        {boxes.choice("frequency", "Frequency", HOW_OFTEN)}
        {boxes.day("startsOn", "Starts", { required: true })}
        {boxes.day("endsOn", "End date", { min: now.startsOn })}
        {boxes.dollars("totalAmount", "Total to deduct, $")}
        {!given && boxes.dollars("startingPaid", "Already deducted, $", { zero: true })}
      </div>
      {boxes.line("leaseReference", "Lease clause", { most: 200 })}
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
      title={given ? `Edit ${given.name}` : `Open escrow account: ${driver.name}`}
      submit={given ? "Save changes" : "Open"}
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
        {boxes.dollars("minimumAmount", "Minimum balance, $")}
      </div>
      <p className="muted">
        Deposits stop at the target and resume after a withdrawal. Until the driver's last day, statements
        can't take the balance below the minimum.
      </p>
      {!given && <p className="muted">Fund it with a recurring deduction. Withdraw with an adjustment.</p>}
    </Sheet>
  );
}

const POSTED = { interest: "Interest", opening: "Opening balance" };
export function EscrowEntry({ escrow, close }: { escrow: Escrow; close: () => void }) {
  const { client } = useInstall().session;
  const boxes = useBoxes({ kind: "interest", occurredOn: dayOf(Date.now()) });
  const { typed } = boxes;
  const save = usePaySave((body: Body<"escrowAccounts.entries.create">, idempotencyKey) =>
    client.escrowAccounts.entries.create(escrow.id, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Add to ${escrow.name}`}
      submit="Add"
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
      {boxes.choice("kind", "Type", POSTED)}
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

/** The rates a driver, or everyone on a pay plan or at a terminal, is paid by. */
export function RatesForm(props: {
  close: () => void;
  driver?: Driver;
  /** What lies under a driver's own rates, and whose it is. */
  under?: Rates | undefined;
  whose?: "terminal" | "plan";
  terminal?: Terminal;
  plan?: PayPlan;
}) {
  const { close, terminal, driver, plan, under, whose = "terminal" } = props;
  const { client } = useInstall().session;
  const { payees } = usePayees();
  const [given] = useState(driver ?? plan ?? terminal);
  const first = (from: Driver | Terminal | PayPlan): Draft => ({
    ...ratesDraft(from.payRates),
    through: ("settlesThroughDriverId" in from && from.settlesThroughDriverId) || "",
  });
  const boxes = useBoxes(given ? first(given) : {});
  const { now, set, typed, changed } = boxes;
  const [guard] = useState(() => openedOn(driver ? "driver" : plan ? "pay plan" : "terminal"));
  const save = usePaySave(
    async (
      body: { payRates?: Body<"drivers.update">["payRates"]; settlesThroughDriverId?: string | null },
      idempotencyKey,
    ) => {
      if (!given) return;
      const read = () =>
        driver
          ? client.drivers.get(given.id)
          : plan
            ? client.payPlans.get(given.id)
            : client.terminals.get(given.id);
      await guard(idempotencyKey, async () => {
        const theirs = first(await read());
        return Object.keys(theirs).some((name) => changed(name) && theirs[name] !== boxes.was[name]);
      });
      if (driver) await client.drivers.update(given.id, body, { idempotencyKey });
      else if (plan) await client.payPlans.update(given.id, body, { idempotencyKey });
      else await client.terminals.update(given.id, body, { idempotencyKey });
    },
    ["drivers", "terminals", "trips"],
  );
  if (!given) return null;
  const method = (now.payMethod || under?.payMethod || "per_mile") as Method;
  const { name } = given;
  return (
    <Sheet
      title={`Pay rates: ${name}`}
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
            say(`Pay rates saved for ${name}.`);
            close();
          },
        });
      }}
    >
      <p className="muted">
        Applies to trips dispatched from now on.
        {driver && ` Blank uses the ${whose}'s rate.`}
        {plan && " Blank rates aren't paid."}
      </p>
      <label className="field">
        Paid
        <select value={now.payMethod ?? ""} onChange={(e) => set("payMethod", e.target.value)}>
          <option value="">
            {under?.payMethod
              ? `${whose === "plan" ? "Plan" : "Terminal"} default: ${METHODS[under.payMethod].toLowerCase()}`
              : "Per mile (default)"}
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
                placeholder={
                  typeof theirs === "number"
                    ? `${whose === "plan" ? "Plan" : "Terminal"}: ${rateSays(rate, theirs)}`
                    : ""
                }
                value={now[rate] ?? ""}
                onChange={(e) => set(rate, e.target.value)}
              />
            </label>
          );
        })}
      </div>
      {driver && (
        <label className="field">
          Statement for
          <select value={now.through ?? ""} onChange={(e) => set("through", e.target.value)}>
            <option value="">Driver</option>
            {payees
              .filter(({ id }) => id !== driver.id)
              .map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}'s, who hired them
                </option>
              ))}
            {now.through && !payees.some(({ id }) => id === now.through) && (
              <option value={now.through}>Current</option>
            )}
          </select>
        </label>
      )}
      {changed("through") && <OpenBonuses />}
    </Sheet>
  );
}

/** How often statements are made and when they are paid: the company's, or a pay plan's or terminal's own. */
export function ScheduleForm(props: {
  schedule: Schedule | null;
  of?: { kind: "terminal" | "plan"; id: string; name: string };
  close: () => void;
}) {
  const { of, close } = props;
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
        const { paySchedule: theirs } = !of
          ? await client.settings.paySchedule.get()
          : of.kind === "plan"
            ? await client.payPlans.get(of.id)
            : await client.terminals.get(of.id);
        return JSON.stringify(first(theirs)) !== JSON.stringify(boxes.was);
      });
      if (of?.kind === "plan") await client.payPlans.update(of.id, { paySchedule }, { idempotencyKey });
      else if (of) await client.terminals.update(of.id, { paySchedule }, { idempotencyKey });
      else await client.settings.paySchedule.put({ paySchedule }, { idempotencyKey });
    },
    ["terminals"],
  );
  return (
    <Sheet
      title={of ? `Pay schedule: ${of.name}` : "Company pay schedule"}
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
              say("Pay schedule saved. Applies to new statements.");
              close();
            },
          },
        )
      }
    >
      <label className="field">
        Frequency
        <select value={now.frequency} onChange={(e) => boxes.set("frequency", e.target.value)}>
          <option value="">{of ? "Company schedule" : "No schedule"}</option>
          {Object.entries(PERIODS).map(([value, words]) => (
            <option key={value} value={value}>
              {words}
            </option>
          ))}
        </select>
      </label>
      {now.frequency && (
        <div className="pair">
          {every && boxes.day("anchor", "First day of a period", { required: true })}
          <label className="field">
            Days from period end to pay date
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
      {JSON.stringify(now) !== JSON.stringify(boxes.was) && <OpenBonuses />}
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
