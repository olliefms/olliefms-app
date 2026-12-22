import type { Body, OllieClient } from "@olliefms/sdk";
import { type FormEvent, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { CATEGORIES } from "../expenses/model.js";
import { useFleetClock, useNames } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { openedOn } from "../save.js";
import { addDays, dayFull } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { fileNames, ScanBox } from "../ui/Documents.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { Reading } from "../ui/Reading.js";
import { rowId, useRows } from "../ui/rows.js";
import { say } from "../ui/Said.js";
import { useSheets } from "../ui/Sheets.js";
import { findHolders, holderOf } from "../ui/units.js";
import { add, type Bill, type BillRow, everPaid, freshRow, type Unbilled } from "./model.js";
import { AccountBox } from "./parts.js";
import { READS, useBill, useBillPayments, useBooksSave, useUnbilled, useVendor } from "./queries.js";
import { VendorForm } from "./VendorForms.js";

type Line = Body<"accounting.createBill">["lines"][number];
interface Row extends BillRow {
  truck?: Choice | undefined;
  /** What else the line names, kept as it is. */
  names: { trailerId?: string | null; tripId?: string | null; loadId?: string | null };
}
/** An expense that is on the bill. */
interface Taken {
  id: string;
  amount: number;
  says: string;
}

export const findVendors =
  (client: OllieClient) =>
  async (q: string, signal: AbortSignal): Promise<Choice[]> =>
    (
      await client.accounting.listVendors({ limit: 20, archived: "false", ...(q ? { q } : {}) }, { signal })
    ).items.map(({ id, name }) => ({ id, label: name }));

const fresh = (): Row => ({ ...freshRow(), names: {} });
const costOf = (bill: Bill, names: Map<string, string>): Row[] =>
  bill.lines
    .filter(({ expense }) => !expense)
    .map((line) => ({
      ...freshRow(line.accountId ?? ""),
      amount: String(line.amount),
      description: line.description ?? "",
      truck: line.truckId
        ? { id: `truck:${line.truckId}`, label: names.get(line.truckId) ?? "The same truck" }
        : undefined,
      names: { trailerId: line.trailerId, tripId: line.tripId, loadId: line.loadId },
    }));
const takenOf = (bill: Bill): Taken[] =>
  bill.lines.flatMap(({ expense, amount, description }) =>
    expense ? [{ id: expense.id, amount, says: description ?? CATEGORIES[expense.category] }] : [],
  );
const linesOf = (rows: Row[], taken: Taken[]): Line[] => [
  ...rows
    .filter(({ amount, description, accountId }) => amount || description || accountId)
    .map(
      ({ accountId, amount, description, truck, names }): Line => ({
        ...(accountId ? { accountId } : {}),
        amount: Math.round(Number(amount) * 100) / 100,
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(truck ? { truckId: holderOf(truck).id } : {}),
        ...Object.fromEntries(Object.entries(names).filter(([, id]) => id)),
      }),
    ),
  ...taken.map(({ id }) => ({ expenseId: id })),
];

export function EditBill() {
  const { id = "" } = useParams();
  const query = useBill(id, true);
  const data = query.isFetchedAfterMount ? query.data : undefined;
  // The bill names only the payments that stand, and one that was voided counts here too.
  const payments = useBillPayments(data?.vendorId, !!data);
  return (
    <Reading query={{ ...query, data }} what="Bill">
      {data && (
        <Reading query={payments} what="Its payments">
          {payments.data && <BillForm key={id} bill={data} paid={everPaid(id, payments.data.items)} />}
        </Reading>
      )}
    </Reading>
  );
}

/** A vendor's bill: costs of its own, and what was recorded as an expense already. */
export function BillForm({ bill, paid = false }: { bill?: Bill; paid?: boolean }) {
  const { client } = useInstall().session;
  const go = useNavigate();
  const online = useOnline();
  const show = useSheets();
  const may = useCan();
  const names = useNames();
  const { today } = useFleetClock();
  const [params] = useSearchParams();
  const [given] = useState(bill);
  const named = params.get("vendor");
  const [vendor, setVendor] = useState<Choice | undefined>(
    given
      ? { id: given.vendorId, label: given.vendorName }
      : named
        ? { id: named, label: params.get("name") ?? "" }
        : undefined,
  );
  const about = useVendor(vendor?.id ?? "", false, !!vendor).data;
  const boxes = useBoxes({
    billNumber: given?.billNumber ?? "",
    billedOn: given?.billedOn ?? today,
    dueOn: given?.dueOn ?? "",
    memo: given?.memo ?? "",
  });
  const { typed, changed } = boxes;
  const [first] = useState<{ rows: Row[]; taken: Taken[] }>(() =>
    given ? { rows: costOf(given, names), taken: takenOf(given) } : { rows: [fresh()], taken: [] },
  );
  const rows = useRows<Row>(first.rows, "add-line");
  const [taken, setTaken] = useState(first.taken);
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState("");
  // What was paid was paid for these lines, so they stay.
  const [fixed] = useState(paid || !!given?.payments.length);
  const title = given ? `Change bill ${given.billNumber}` : "Enter a bill";
  useTitle(title);
  const total = add([...rows.rows.map(({ amount }) => Number(amount)), ...taken.map(({ amount }) => amount)]);
  const [guard] = useState(() => openedOn("bill"));
  const save = useBooksSave(
    async (input: { body: Record<string, unknown>; files: string[] }, idempotencyKey) => {
      if (given)
        await guard(
          idempotencyKey,
          async () => (await client.accounting.getBill(given.id)).updatedAt !== given.updatedAt,
        );
      const body = { ...input.body };
      if (files.length)
        body.documentId = (
          await client.documents.create(
            { metadata: { type: "other", title: `Bill ${typed("billNumber")}` }, pages: files },
            { idempotencyKey: `${idempotencyKey}-scan` },
          )
        ).id;
      return given
        ? client.accounting.updateBill(given.id, body, { idempotencyKey })
        : client.accounting.createBill(body as Body<"accounting.createBill">, { idempotencyKey });
    },
    [...READS, "documents"],
  );
  const send = (e: FormEvent) => {
    e.preventDefault();
    const lines = linesOf(rows.rows, taken);
    const wrong = !fixed
      ? !lines.length
        ? "Say what the bill is for: add a cost, or an expense."
        : total <= 0
          ? "A bill has to come to more than nothing."
          : ""
      : "";
    setProblem(wrong);
    if (wrong || !vendor) return;
    const body: Record<string, unknown> = {};
    for (const name of ["billNumber", "billedOn", "dueOn", "memo"])
      if (given ? changed(name) : typed(name)) body[name] = typed(name) || null;
    // Without a day it goes by the vendor's terms.
    if (body.dueOn === null) delete body.dueOn;
    if (!given) body.vendorId = vendor.id;
    if (!fixed && (!given || JSON.stringify(lines) !== JSON.stringify(linesOf(first.rows, first.taken))))
      body.lines = lines;
    if (given && !Object.keys(body).length && !files.length) return go(`/accounting/bills/${given.id}`);
    save.mutate(
      { body, files: fileNames(files) },
      {
        onSuccess: (saved) => {
          say(given ? "The bill is changed." : `Bill ${saved.billNumber} is entered, ${money(saved.total)}.`);
          go(`/accounting/bills/${saved.id}`);
        },
      },
    );
  };
  const due = typed("billedOn") && about ? addDays(typed("billedOn"), about.termsDays) : "";
  const usual = !!about?.defaultAccountId;
  return (
    <>
      <h1>{title}</h1>
      <form className="form" onSubmit={send}>
        <fieldset className="card">
          <legend>The bill</legend>
          {given ? (
            <p>From {given.vendorName}</p>
          ) : (
            <>
              <Pick
                label="Vendor"
                of="vendors"
                value={vendor}
                onChange={setVendor}
                find={findVendors(client)}
              />
              <button
                type="button"
                className="button quiet"
                disabled={!online}
                onClick={() =>
                  show((close) => (
                    <VendorForm close={close} after={({ id, name }) => setVendor({ id, label: name })} />
                  ))
                }
              >
                Add a vendor
              </button>
            </>
          )}
          {boxes.line("billNumber", "Bill number", { required: true, most: 100 })}
          <div className="pair">
            {boxes.day("billedOn", "Bill date", { required: true })}
            {boxes.day("dueOn", "Due", { required: !!given, min: typed("billedOn") })}
          </div>
          {!given && due && !typed("dueOn") && (
            <p className="muted">Left empty, it is due {dayFull(due, today)}, by the vendor's terms.</p>
          )}
          {boxes.line("memo", "Note", { most: 500 })}
          {may("documents.create") && (
            <ScanBox
              label={
                given?.documentId
                  ? "Another copy of the bill, in place of the one on file"
                  : "Copy of the bill"
              }
              onChange={setFiles}
            />
          )}
        </fieldset>
        {fixed ? (
          <p className="muted">
            What the bill is for can't change once something was paid on it, even where that payment is void
            now. To change it, void its payments and the bill, and enter it again.
          </p>
        ) : (
          <fieldset className="card">
            <legend>What it is for</legend>
            {rows.rows.map((row, i) => (
              <fieldset key={row.key} id={rowId(row.key)} tabIndex={-1} className="stop">
                <legend>Cost {i + 1}</legend>
                <AccountBox
                  label="Account"
                  {...(usual ? { none: "The vendor's usual account" } : {})}
                  value={row.accountId}
                  onChange={(accountId) => rows.set(row.key, { accountId })}
                />
                <div className="pair">
                  <label className="field">
                    Amount, $
                    <input
                      type="number"
                      inputMode="decimal"
                      required
                      step="0.01"
                      value={row.amount}
                      onChange={(e) => rows.set(row.key, { amount: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    What for
                    <input
                      maxLength={500}
                      value={row.description}
                      onChange={(e) => rows.set(row.key, { description: e.target.value })}
                    />
                  </label>
                </div>
                {may("trucks.list") && (
                  <Pick
                    label="Truck, if it is for one"
                    of="trucks"
                    optional
                    value={row.truck}
                    onChange={(truck) => rows.set(row.key, { truck })}
                    find={findHolders(client, ["truck"])}
                  />
                )}
                <button type="button" className="button quiet" onClick={() => rows.remove(row.key)}>
                  Remove<span className="hidden"> cost {i + 1}</span>
                </button>
              </fieldset>
            ))}
            <button type="button" id="add-line" className="button quiet" onClick={() => rows.add(fresh())}>
              Add a cost
            </button>
            <p className="muted">Give something taken off the bill a minus.</p>
          </fieldset>
        )}
        {!fixed && vendor && <Expenses vendor={vendor.label} taken={taken} setTaken={setTaken} />}
        {!fixed && (
          <p role="status">
            <strong>The bill comes to {money(total)}</strong>
          </p>
        )}
        {(problem || save.error) && (
          <p className="problem" role="alert">
            {problem || save.error?.message}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button" disabled={save.isPending || !online}>
            {save.isPending ? "Saving…" : given ? "Save changes" : "Enter the bill"}
          </button>
          <Link className="button quiet" to={given ? `/accounting/bills/${given.id}` : "/accounting/bills"}>
            Cancel
          </Link>
        </div>
      </form>
    </>
  );
}

/** What the company paid for already and is on no bill, such as fuel on a card, to be ticked onto this one. */
function Expenses(props: { vendor: string; taken: Taken[]; setTaken: (taken: Taken[]) => void }) {
  const { vendor, taken, setTaken } = props;
  const { today } = useFleetClock();
  const names = useNames();
  const [everyone, setEveryone] = useState(false);
  const query = useUnbilled(everyone ? "" : vendor, true);
  const says = ({ category, vendor: at, incurredOn, truckId, paymentRef }: Unbilled) =>
    [
      CATEGORIES[category],
      dayFull(incurredOn, today),
      at,
      truckId && names.get(truckId),
      paymentRef && `ref. ${paymentRef}`,
    ]
      .filter(Boolean)
      .join(", ");
  const found = query.data?.items ?? [];
  // One unticked stays in sight, to be ticked again: the server lists none that is on this bill still.
  const [seen, setSeen] = useState(taken);
  const beside = (list: Taken[]) => list.filter(({ id }) => !found.some((expense) => expense.id === id));
  const kept = beside([...seen, ...taken.filter(({ id }) => !seen.some((one) => one.id === id))]);
  const shown: Taken[] = [
    ...kept,
    ...found.map((expense) => ({ id: expense.id, amount: expense.amount, says: says(expense) })),
  ];
  const on = new Set(taken.map(({ id }) => id));
  return (
    <fieldset className="card">
      <legend>Expenses it covers</legend>
      <p className="muted">
        Tick what drivers or the shop recorded already, so that it isn't counted twice. Each has to be
        approved first.
      </p>
      <Reading query={query} what="Expenses">
        {shown.length ? (
          <>
            {found.length > 1 && (
              <button
                type="button"
                className="button quiet"
                onClick={() =>
                  setTaken([
                    ...beside(taken),
                    ...(found.every(({ id }) => on.has(id)) ? [] : shown.slice(kept.length)),
                  ])
                }
              >
                {found.every(({ id }) => on.has(id)) ? "Untick all" : `Tick all ${found.length}`}
              </button>
            )}
            <div className="ticks">
              {shown.map((expense) => (
                <label key={expense.id}>
                  <input
                    type="checkbox"
                    checked={on.has(expense.id)}
                    onChange={(e) => {
                      setSeen(kept.some(({ id }) => id === expense.id) ? kept : [...kept, expense]);
                      setTaken(
                        e.target.checked ? [...taken, expense] : taken.filter(({ id }) => id !== expense.id),
                      );
                    }}
                  />
                  <span>
                    {money(expense.amount)} {expense.says}
                  </span>
                </label>
              ))}
            </div>
            {query.data?.more && <p className="old">There are more expenses than are shown here.</p>}
          </>
        ) : (
          <p className="muted">
            {everyone ? "Every expense is on a bill." : `None are waiting under the name ${vendor}.`}
          </p>
        )}
      </Reading>
      <div className="ticks">
        <label>
          <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} />
          Show those of other names too, such as a fuel card's truck stops
        </label>
      </div>
    </fieldset>
  );
}
