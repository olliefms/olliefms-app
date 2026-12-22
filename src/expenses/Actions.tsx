import { type Body, OllieApiError, type OllieClient } from "@olliefms/sdk";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useInstall, useMe } from "../app.js";
import { money } from "../loads/model.js";
import { addDays, dayFull, here, when } from "../time.js";
import { useCan, useHolds } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { fileNames, fileScan, NamedDocuments, ScanBox, useNamed } from "../ui/Documents.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet, Zoned } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { findHolders, holderOf } from "../ui/units.js";
import {
  bodyOf,
  CARRIES,
  CATEGORIES,
  type Draft,
  draftOf,
  type Expense,
  FUELS,
  fuelGap,
  isDecided,
  lookalikes,
  nameSays,
  PAID,
  payChange,
  payNow,
  payWords,
  type Review,
  receiptType,
  sameToDecide,
  touched,
  UNITS,
} from "./model.js";
import {
  READS,
  useExpense,
  useExpenseSave,
  useExpenses,
  useFleetClock,
  useNamedWork,
  useNames,
  useOwnOnly,
  useWrites,
} from "./queries.js";

const MOST = 1_000_000;
const CHANGED =
  "Somebody else changed this expense while it was open here. Nothing is saved. Open it again to see how it is now.";
const lacksReceipt = (e: unknown): boolean => e instanceof OllieApiError && e.code === "documents-missing";

/**
 * Files a receipt before its expense is there, which only an expense approved at once needs. However
 * often the form is sent it is filed once: an expense refused for something else still has its receipt.
 */
function useFiled() {
  const [filed, setFiled] = useState<{ papers: string; id: string }>();
  return async (client: OllieClient, category: string, pages: File[], key: string): Promise<string[]> => {
    if (!pages.length) return [];
    const papers = [category, ...fileNames(pages)].join();
    if (filed?.papers === papers) return [filed.id];
    const { id } = await client.documents.create(
      { metadata: { type: receiptType(category) }, pages },
      { idempotencyKey: `${key}-scan` },
    );
    setFiled({ papers, id });
    return [id];
  };
}
const receiptOf = ({ id, category }: Expense) => ({
  type: receiptType(category),
  links: [{ kind: "expense" as const, id }],
});

function Waive(props: { value: string; set: (reason: string) => void }) {
  return (
    <label className="field">
      Why there is no receipt
      <input required maxLength={500} value={props.value} onChange={(e) => props.set(e.target.value)} />
    </label>
  );
}

const DECIDES = { all: "Approve all of it", part: "Approve part of it", none: "Reject it" };

function ReviewSheet({ expense: given, close }: { expense: Expense; close: () => void }) {
  const { client } = useInstall().session;
  // What is decided on is what is shown here, whatever has been changed since.
  const [expense] = useState(given);
  const names = useNames();
  const { today } = useFleetClock();
  const me = useMe();
  const near = useNear(expense);
  const receipts = useNamed(expense.documentIds);
  const [decision, setDecision] = useState<keyof typeof DECIDES>(
    expense.status === "rejected" ? "none" : expense.disposition === "partial" ? "part" : "all",
  );
  const boxes = useBoxes({
    amount: expense.disposition === "partial" ? String(expense.approvedAmount ?? "") : "",
    note: expense.review?.note ?? "",
    chargeTo: expense.chargeTo,
    waive: expense.documentsWaived?.reason ?? "",
  });
  const { typed, set, now } = boxes;
  const [billable, setBillable] = useState(expense.billable);
  // Kept, because trying again clears the refusal that asked for a reason.
  const [asks, setAsks] = useState(false);
  const driver = expense.driverId ? (names.get(expense.driverId) ?? "The driver") : undefined;
  const approved = decision === "none" ? null : decision === "all" ? expense.amount : Number(typed("amount"));
  const chargeTo = now.chargeTo as Expense["chargeTo"];
  const change = payChange({ ...expense, chargeTo }, approved);
  const none =
    !expense.documentIds.length || (receipts.allowed && !receipts.pending && !receipts.documents.length);
  const waives = (none && !receipts.error && change !== 0) || asks;
  const [sent] = useState({ key: "" });
  const save = useExpenseSave(async (review: Review, idempotencyKey) => {
    // Looked at on every try: a lost answer doesn't say whether it was decided, or what was changed since.
    const current = await client.expenses.get(expense.id);
    if (!sameToDecide(current, expense)) {
      // Only what this sheet asked for already can be its own decision, and not somebody else's.
      if (sent.key === idempotencyKey && isDecided(current, review, expense, me.id)) return current;
      throw new Error(CHANGED);
    }
    sent.key = idempotencyKey;
    return client.expenses.review(expense.id, review, { idempotencyKey });
  });
  return (
    <Sheet
      title={`Review ${nameSays(expense)}`}
      submit={decision === "none" ? "Reject it" : "Approve it"}
      dismiss="Not yet"
      busy={save.isPending}
      problem={lacksReceipt(save.error) ? undefined : save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            decision: decision === "none" ? "reject" : "approve",
            ...(decision === "part" ? { approvedAmount: Number(typed("amount")) } : {}),
            ...(typed("note") ? { note: typed("note") } : {}),
            ...(chargeTo === expense.chargeTo ? {} : { chargeTo }),
            ...(billable === expense.billable ? {} : { billable }),
            ...(waives && typed("waive") ? { waiveDocuments: { reason: typed("waive") } } : {}),
          },
          {
            onSuccess: (now) => {
              if (now.amount !== expense.amount)
                say(
                  `This expense was changed to ${money(now.amount)} at that moment, not the ${money(expense.amount)} shown. Check it, and review it again if that is wrong.`,
                  true,
                );
              else
                say(
                  `${nameSays(now)}: ${now.status === "rejected" ? "rejected" : now.disposition === "partial" ? `${money(now.approvedAmount ?? 0)} of it approved` : "approved"}.`,
                );
              close();
            },
            onError: (e) => {
              if (lacksReceipt(e)) setAsks(true);
            },
          },
        )
      }
    >
      <p className="muted">
        {[
          driver,
          expense.truckId && names.get(expense.truckId),
          expense.trailerId && names.get(expense.trailerId),
          expense.vendor,
          dayFull(expense.incurredOn, today),
        ]
          .filter(Boolean)
          .join(", ")}
        . {expense.paidBy === "driver" ? "The driver paid it with their own money." : "The company paid it."}
      </p>
      {expense.notes && <p className="notes">{expense.notes}</p>}
      {near.length > 0 && (
        <p className="old">
          {near.length === 1 ? "Another expense looks" : `${near.length} other expenses look`} the same:{" "}
          {near
            .map((other) => `${nameSays(other)}, ${dayFull(other.incurredOn, today)}, ${other.status}`)
            .join("; ")}
          . If it is entered twice, void or delete one of them: rejecting it can charge the driver.
        </p>
      )}
      <Resent expense={expense} />
      <NamedDocuments ids={expense.documentIds} />
      <fieldset className="ticks">
        <legend>Decision</legend>
        {Object.entries(DECIDES).map(([value, words]) => (
          <label key={value}>
            <input
              type="radio"
              name="decision"
              checked={decision === value}
              onChange={() => setDecision(value as keyof typeof DECIDES)}
            />
            {value === "all" ? `${words}, ${money(expense.amount)}` : words}
          </label>
        ))}
      </fieldset>
      {decision === "part" &&
        boxes.dollars("amount", "Approved amount, $", {
          required: true,
          most: Math.round(expense.amount * 100 - 1) / 100,
        })}
      {boxes.line("note", decision === "all" ? "Note" : "Why, as whoever entered it reads it", {
        required: decision !== "all",
        most: 1000,
      })}
      <div className="pair">{boxes.choice("chargeTo", "Who carries the cost", CARRIES)}</div>
      {expense.loadId && (
        <div className="ticks">
          <label>
            <input type="checkbox" checked={billable} onChange={(e) => setBillable(e.target.checked)} />
            To be billed to the load's customer
          </label>
        </div>
      )}
      {(decision !== "part" || typed("amount")) && <p>{payWords(change, driver, payNow(expense))}</p>}
      {waives && (
        <>
          <p className="old" role={asks ? "alert" : undefined}>
            No receipt is on file.{" "}
            {driver
              ? "What changes a driver's pay needs one, or a reason why there is none."
              : "A cost the company paid and doesn't approve needs one, or a reason why there is none."}
          </p>
          <Waive value={now.waive ?? ""} set={(reason) => set("waive", reason)} />
        </>
      )}
    </Sheet>
  );
}

/** What a reviewer said before, and what was said back. */
export function Resent({ expense: { status, resubmission } }: { expense: Expense }) {
  if (status !== "submitted" || !resubmission) return null;
  const { resubmittedAt, note, rejectionNote } = resubmission;
  return (
    <div className="old">
      <p>
        Sent again {when(resubmittedAt)}, after it was rejected{rejectionNote ? `: ${rejectionNote}` : "."}
      </p>
      {note && (
        <p>
          <strong>Told the reviewer:</strong> {note}
        </p>
      )}
    </div>
  );
}

/** Others that look like this one entered again. */
export function useNear(expense: Expense): Expense[] {
  const { from, to } = around(expense);
  const { data } = useExpenses({ category: expense.category, from, to }, expense.status !== "voided");
  return lookalikes(expense, data?.expenses ?? []);
}
const around = ({ incurredOn }: Expense) => {
  return { from: addDays(incurredOn, -1), to: addDays(incurredOn, 1) };
};

/** Reviews an expense as it is now, and not as a list last read it. */
export function ReviewById({ id, close }: { id: string; close: () => void }) {
  const query = useExpense(id, true);
  // What was read before the sheet opened isn't what is decided on.
  const fresh = query.isFetchedAfterMount ? query : { ...query, data: undefined };
  return (
    <ReadingSheet query={fresh} what="Expense" close={close}>
      {fresh.data && <ReviewSheet expense={fresh.data} close={close} />}
    </ReadingSheet>
  );
}

/** What a new expense is about, where it is opened from something. */
export interface Start {
  draft: Draft;
  /** The job it pays for. */
  maintenanceId?: string;
  /** What each thing in the draft is called, by its id. */
  names?: Record<string, string>;
}

type Linked = "driverId" | "truckId" | "trailerId" | "tripId" | "loadId";

/** Records an expense, or changes one. A driver records only their own, without what the office decides. */
export function ExpenseForm(props: { expense?: Expense; start?: Start; close: () => void }) {
  const { terminals } = useFleetClock();
  // A day and a time mean nothing until it is known whose clock they are on.
  return terminals.isLoading ? (
    <ReadingSheet query={terminals} what="Expense" close={props.close}>
      {null}
    </ReadingSheet>
  ) : (
    <Form {...props} />
  );
}

function Form(props: { expense?: Expense; start?: Start; close: () => void }) {
  const { start, close } = props;
  const { client } = useInstall().session;
  const [expense] = useState(props.expense);
  const may = useCan();
  const own = !useHolds()("expenses:write");
  const go = useNavigate();
  const names = useNames();
  const clock = useFleetClock();
  const [{ zone, today }] = useState(clock);
  const work = useNamedWork(expense ?? {});
  const [was] = useState<Draft | undefined>(() => expense && draftOf(expense, zone));
  const boxes = useBoxes(
    was ?? { paidBy: own ? "driver" : "company", incurredOn: today, unit: "gal", ...start?.draft },
  );
  const { now, set, typed } = boxes;
  const [names1, setNames1] = useState<Record<string, string>>(start?.names ?? {});
  const [files, setFiles] = useState<File[]>([]);
  const file = useFiled();
  const [approve, setApprove] = useState(false);
  const [asks, setAsks] = useState(false);
  const [waive, setWaive] = useState("");
  // A driver who moves an expense to another day may not have been in its truck then.
  const [unseated, setUnseated] = useState(false);
  const [leaves, setLeaves] = useState(false);
  const fuel = now.category === "fuel";
  const body = (): Record<string, unknown> => {
    const draft = { ...now };
    // A unit alone says nothing.
    if (!typed("quantity")) draft.unit = "";
    if (!typed("loadId") && (!was || was.loadId)) draft.billable = "";
    if (leaves) draft.truckId = draft.trailerId = "";
    const body = bodyOf(draft, was, !own, zone);
    // Whoever isn't told the fleet's clock can be a day off it: left as it was, today is the server's.
    if (!was && !clock.known && !boxes.changed("incurredOn")) delete body.incurredOn;
    return body;
  };
  const save = useExpenseSave(
    async (
      { body, category }: { body: Record<string, unknown>; category: string; papers: string[] },
      key,
    ) => {
      if (expense) {
        const current = await client.expenses.get(expense.id);
        const mine = Object.keys(body).every(
          (name) => JSON.stringify((current as Record<string, unknown>)[name]) === JSON.stringify(body[name]),
        );
        const sentBack = expense.status === "rejected";
        // A lost answer: it was saved after all.
        const done = mine && (current.status === expense.status || current.status === "submitted");
        if (!done && (current.status !== expense.status || touched(body, current, expense)))
          throw new Error(CHANGED);
        const saved = done
          ? current
          : await client.expenses.update(expense.id, body, { idempotencyKey: key });
        return {
          // A change of its notes alone, or none, doesn't send it for review again by itself.
          saved:
            sentBack && saved.status === "rejected"
              ? await client.expenses.resubmit(expense.id, {}, { idempotencyKey: `${key}-again` })
              : saved,
          warning: "",
        };
      }
      const documentIds = body.approve ? await file(client, category, files, key) : [];
      const saved = await client.expenses.create(
        { ...(body as Body<"expenses.create">), ...(documentIds.length ? { documentIds } : {}) },
        { idempotencyKey: key },
      );
      const warning = body.approve ? "" : await fileScan(client, receiptOf(saved), files, key);
      return { saved, warning };
    },
  );
  const worked: Record<string, string | null | undefined> = {
    [expense?.tripId ?? "-"]: work.trip?.tripNumber,
    [expense?.loadId ?? "-"]: work.load?.loadNumber,
  };
  // Approved as it is entered, it says first what that does to the driver's pay.
  const driver = typed("driverId") && approve ? (names.get(typed("driverId")) ?? "The driver") : undefined;
  const effect =
    driver && typed("amount") && now.chargeTo
      ? payWords(
          payChange(
            {
              amount: Number(typed("amount")),
              paidBy: now.paidBy as Expense["paidBy"],
              chargeTo: now.chargeTo as Expense["chargeTo"],
            },
            Number(typed("amount")),
          ),
          driver,
        )
      : "";
  const pick = (
    name: Linked,
    label: string,
    find: (q: string, signal: AbortSignal) => Promise<Choice[]>,
    chosen?: (choice: Choice) => void,
  ) => {
    const id = typed(name);
    return (
      <Pick
        label={label}
        of={`expense-${name}`}
        optional
        find={find}
        value={id ? { id, label: names1[id] ?? names.get(id) ?? worked[id] ?? "The one it has" } : undefined}
        onChange={(choice) => {
          set(name, choice?.id ?? "");
          if (choice) {
            setNames1((all) => ({ ...all, [choice.id]: choice.label }));
            chosen?.(choice);
          }
        }}
      />
    );
  };
  const holders = (kind: "driver" | "truck" | "trailer") => async (q: string, signal: AbortSignal) =>
    (await findHolders(client, [kind])(q, signal)).map((choice) => ({ ...choice, id: holderOf(choice).id }));
  const gap =
    fuel && typed("quantity") && typed("unitPrice")
      ? fuelGap(Number(typed("amount")), Number(typed("quantity")), Number(typed("unitPrice")))
      : undefined;
  return (
    <Sheet
      title={expense ? `Change ${nameSays(expense)}` : own ? "Add an expense" : "Record an expense"}
      submit={expense ? (expense.status === "rejected" ? "Send it again" : "Save it") : "Record it"}
      busy={save.isPending}
      problem={lacksReceipt(save.error) ? undefined : save.error?.message}
      close={close}
      onSubmit={() => {
        const changes = body();
        if (expense && expense.status !== "rejected" && !Object.keys(changes).length) return close();
        save.mutate(
          {
            category: now.category ?? "",
            papers: fileNames(files),
            body: {
              ...changes,
              ...(start?.maintenanceId && !expense ? { maintenanceId: start.maintenanceId } : {}),
              ...(approve && !expense
                ? { approve: asks && waive.trim() ? { waiveDocuments: { reason: waive.trim() } } : {} }
                : {}),
            },
          },
          {
            onSuccess: ({ saved, warning }) => {
              const again = expense && expense.status !== "submitted" && saved.status === "submitted";
              say(
                expense
                  ? `It is saved${again ? ", and waits for review again" : ""}.`
                  : `${nameSays(saved)} is recorded${saved.status === "submitted" ? " and waits for review" : " and approved"}.${effect && ` ${effect}`}${warning}`,
                !!warning,
              );
              close();
              if (!expense && !start) go(`/expenses/${saved.id}`);
            },
            onError: (e) => {
              if (lacksReceipt(e)) setAsks(true);
              if (own && expense && e instanceof OllieApiError && e.code === "link-unavailable")
                setUnseated(true);
            },
          },
        );
      }}
    >
      {expense?.status === "approved" && (
        <p className="old">It is approved. A change to anything but the notes sends it back for review.</p>
      )}
      {expense?.status === "rejected" && (
        <p className="old">
          It was rejected{expense.review?.note ? `: ${expense.review.note}` : "."} Saving it sends it for
          review again.
        </p>
      )}
      <div className="pair">
        {boxes.choice("category", "What for", CATEGORIES, "Choose one")}
        {boxes.dollars("amount", "Amount, $", { required: true, most: MOST })}
      </div>
      <div className="pair">
        {boxes.day("incurredOn", "Day", { required: true, max: clock.known ? today : "" })}
        <label className="field">
          {zone === here ? "Time, if known" : <Zoned words="Time, if known" zone={zone} />}
          <input type="time" value={now.time ?? ""} onChange={(e) => set("time", e.target.value)} />
        </label>
      </div>
      <div className="pair">
        {boxes.choice(
          "paidBy",
          "Who paid",
          own ? { driver: "I did, with my own money", company: "The company, by card or check" } : PAID,
        )}
        {boxes.line("vendor", "Where it was paid")}
      </div>
      {fuel && (
        <>
          <div className="pair">
            <Figure label="Quantity" step="0.001" value={now.quantity} set={(v) => set("quantity", v)} />
            {boxes.choice("unit", "Measured in", UNITS, now.quantity ? "Choose one" : undefined)}
          </div>
          <div className="pair">
            <Figure
              label="Price for each, $"
              step="0.0001"
              value={now.unitPrice}
              set={(v) => set("unitPrice", v)}
            />
            <label className="field">
              Fuel
              <select value={now.fuelType ?? ""} onChange={(e) => set("fuelType", e.target.value)}>
                <option value="">Not said</option>
                {Object.entries(FUELS).map(([value, words]) => (
                  <option key={value} value={value}>
                    {words}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {gap !== undefined && (
            <p className="old">
              That quantity at that price comes to {money(gap)}, not {money(Number(typed("amount")))}. Check
              them, unless the receipt has something else on it too.
            </p>
          )}
        </>
      )}
      <div className="pair">
        <label className="field">
          State or province
          <input
            maxLength={2}
            pattern="[A-Za-z]{2}"
            title="Two letters, such as TN"
            placeholder="TN"
            value={now.jurisdiction ?? ""}
            onChange={(e) => set("jurisdiction", e.target.value)}
          />
        </label>
        <Figure label="Odometer" step="1" value={now.odometer} set={(v) => set("odometer", v)} />
      </div>
      {!own && (expense?.maintenanceId || start?.maintenanceId) && (
        <p className="muted">It pays for a job, so it stays on that job's truck or trailer.</p>
      )}
      {!own && (
        <>
          <div className="pair">
            {pick("driverId", "Driver", holders("driver"))}
            {pick("truckId", "Truck", holders("truck"))}
          </div>
          <div className="pair">
            {pick("trailerId", "Trailer", holders("trailer"))}
            {may("trips.list") &&
              pick("tripId", "Trip", async (q, signal) => {
                const { items } = await client.trips.list(
                  { limit: 10, order: "newest", ...(q ? { q } : {}) },
                  { signal },
                );
                return items.map((trip) => ({
                  id: trip.id,
                  label: trip.tripNumber,
                  more: trip.drivers.map(({ name }) => name).join(" and "),
                }));
              })}
          </div>
          <div className="pair">
            {may("loads.list") &&
              pick("loadId", "Load", async (q, signal) => {
                const { items } = await client.loads.list(
                  { limit: 10, order: "newest", ...(q ? { q } : {}) },
                  { signal },
                );
                return items.map((load) => ({
                  id: load.id,
                  label: load.loadNumber ?? "A load",
                  ...(load.customerRef ? { more: load.customerRef } : {}),
                }));
              })}
            {boxes.choice(
              "chargeTo",
              "Who carries the cost",
              expense || (approve && typed("driverId"))
                ? CARRIES
                : { "": "Whoever usually does", ...CARRIES },
              !expense && approve && typed("driverId") ? "Choose one" : undefined,
            )}
          </div>
          {!expense && (
            <p className="muted">
              Usually that is the company, or an owner-operator for their own costs. With a driver named, the
              truck and trip they were on are filled in if the time is known, or it is dated today.
            </p>
          )}
          {typed("loadId") && (
            <div className="ticks">
              <label>
                <input
                  type="checkbox"
                  checked={!!now.billable}
                  onChange={(e) => set("billable", e.target.checked ? "yes" : "")}
                />
                To be billed to the load's customer
              </label>
            </div>
          )}
        </>
      )}
      {boxes.line("paymentRef", "Card's last four, or check number", { most: 64 })}
      <label className="field">
        Notes
        <textarea
          rows={2}
          maxLength={10_000}
          value={now.notes ?? ""}
          onChange={(e) => set("notes", e.target.value)}
        />
      </label>
      {unseated && (
        <div className="ticks">
          <label>
            <input type="checkbox" checked={leaves} onChange={(e) => setLeaves(e.target.checked)} />
            Leave the truck and trailer off it
          </label>
        </div>
      )}
      {!expense && may("documents.create") && <ScanBox label="Receipt" onChange={setFiles} />}
      {!expense && may("expenses.review") && (
        <div className="ticks">
          <label>
            <input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} />
            Approve it now, all of it
          </label>
        </div>
      )}
      {approve && typed("driverId") && (
        <p>
          {effect || "Fill in the amount and who carries the cost to see what this does to the driver's pay."}
        </p>
      )}
      {approve && asks && (
        <>
          <p className="problem" role="alert">
            Approving this changes the driver's pay, so it needs a receipt, or a reason why there is none.
          </p>
          {!files.length && <Waive value={waive} set={setWaive} />}
        </>
      )}
    </Sheet>
  );
}

function Figure(props: { label: string; step: string; value?: string; set: (value: string) => void }) {
  return (
    <label className="field">
      {props.label}
      <input
        type="number"
        inputMode="decimal"
        min={props.step === "1" ? 0 : props.step}
        step={props.step}
        value={props.value ?? ""}
        onChange={(e) => props.set(e.target.value)}
      />
    </label>
  );
}

/** Reads the expense first, so that a change is made to how it is now. */
export function ChangeById({ id, close }: { id: string; close: () => void }) {
  const query = useExpense(id, true);
  const fresh = query.isFetchedAfterMount ? query : { ...query, data: undefined };
  return (
    <ReadingSheet query={fresh} what="Expense" close={close}>
      {fresh.data && <ExpenseForm expense={fresh.data} close={close} />}
    </ReadingSheet>
  );
}

function AddReceipt({ expense, close }: { expense: Expense; close: () => void }) {
  const { client } = useInstall().session;
  const [files, setFiles] = useState<File[]>([]);
  const save = useExpenseSave((_: string[], idempotencyKey) =>
    client.documents.create({ metadata: receiptOf(expense), pages: files }, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Add a receipt for ${nameSays(expense)}`}
      submit="Add it"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(fileNames(files), {
          onSuccess: () => {
            say("The receipt is on file.");
            close();
          },
        })
      }
    >
      <ScanBox label="One PDF, or a picture of each page" required onChange={setFiles} />
    </Sheet>
  );
}

/** Sends a rejected expense for review again as it stands, with what was missing or why it should count. */
export function SendAgain({ expense, close }: { expense: Expense; close: () => void }) {
  const { client } = useInstall().session;
  const may = useCan();
  const boxes = useBoxes({ note: "" });
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState("");
  const [filed] = useState({ papers: "" });
  const save = useExpenseSave(
    async ({ note, papers }: { note: string; papers: string[] }, idempotencyKey) => {
      // The receipt goes first, and once: the rest can be refused and tried again.
      if (papers.length && filed.papers !== papers.join()) {
        await client.documents.create(
          { metadata: receiptOf(expense), pages: files },
          { idempotencyKey: `${idempotencyKey}-scan` },
        );
        filed.papers = papers.join();
      }
      return client.expenses.resubmit(expense.id, note ? { note } : {}, { idempotencyKey });
    },
  );
  return (
    <Sheet
      title={`Send ${nameSays(expense)} again`}
      submit="Send it again"
      busy={save.isPending}
      problem={problem || save.error?.message}
      close={close}
      onSubmit={() => {
        const note = boxes.typed("note");
        const empty = !files.length && !note;
        setProblem(empty ? "Add what was missing, or say why it should count as it is." : "");
        if (empty) return;
        save.mutate(
          { note, papers: fileNames(files) },
          {
            onSuccess: () => {
              say(`${nameSays(expense)} waits for review again.`);
              close();
            },
          },
        );
      }}
    >
      <p className="old">It was rejected{expense.review?.note ? `: ${expense.review.note}` : "."}</p>
      {may("documents.create") && <ScanBox label="A receipt, if one was missing" onChange={setFiles} />}
      {boxes.line("note", "What to tell whoever reviews it", { most: 1000 })}
      <p className="muted">If the amount or something else on it was wrong, change that instead.</p>
    </Sheet>
  );
}

function VoidSheet({ expense, close }: { expense: Expense; close: () => void }) {
  const { client } = useInstall().session;
  const boxes = useBoxes({ reason: "" });
  const save = useExpenseSave((reason: string, idempotencyKey) =>
    client.expenses.void(expense.id, { reason }, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Void ${nameSays(expense)}?`}
      submit="Void it"
      dismiss="Keep it"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(boxes.typed("reason"), {
          onSuccess: () => {
            say("It is voided.");
            close();
          },
        })
      }
    >
      <p>It stays on record and counts for nothing. This can't be undone.</p>
      {boxes.line("reason", "Why", { required: true, most: 500 })}
    </Sheet>
  );
}

/** Everything this person can do to an expense. */
export function ExpenseActions({ expense }: { expense: Expense }) {
  const { client } = useInstall().session;
  const may = useCan();
  const holds = useHolds();
  const me = useMe();
  const go = useNavigate();
  const own = useOwnOnly();
  const { id, status, submittedBy, resubmission } = expense;
  const review = may("expenses.review");
  const writes = useWrites(expense);
  // One that was reviewed before stays on record, so it is voided instead.
  const deletes =
    status === "submitted" &&
    !resubmission &&
    (holds("expenses:delete") || (writes && submittedBy === me.id));
  if (status === "voided") return null;
  return (
    <div className="actions">
      {review && (
        <Opens main={status === "submitted"} sheet={(close) => <ReviewById id={id} close={close} />}>
          {status === "submitted" ? "Review" : "Review again"}
        </Opens>
      )}
      {writes && (status !== "approved" || review) && (
        <>
          {status === "rejected" && (
            <Opens main={own} sheet={(close) => <SendAgain expense={expense} close={close} />}>
              Send it again
            </Opens>
          )}
          <Opens sheet={(close) => <ChangeById id={id} close={close} />}>Change</Opens>
        </>
      )}
      {writes && status !== "rejected" && may("documents.create") && (
        <Opens sheet={(close) => <AddReceipt expense={expense} close={close} />}>Add a receipt</Opens>
      )}
      {deletes && (
        <Opens
          sheet={(close) => (
            <Sure
              title={`Delete ${nameSays(expense)}?`}
              submit="Delete it"
              dismiss="Keep it"
              words="It goes for good. Its receipts stay on file as documents."
              done="It is deleted."
              reads={READS}
              change={() =>
                client.expenses.delete(id).catch((e: unknown) => {
                  // Gone already: a first try whose answer was lost.
                  if (!(e instanceof OllieApiError && e.status === 404)) throw e;
                })
              }
              after={() => go("/expenses")}
              close={close}
            />
          )}
        >
          Delete
        </Opens>
      )}
      {review && !deletes && (
        <Opens sheet={(close) => <VoidSheet expense={expense} close={close} />}>Void</Opens>
      )}
    </div>
  );
}
