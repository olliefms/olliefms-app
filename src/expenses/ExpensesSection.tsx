import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, NavLink, Route, Routes } from "react-router";
import { NotFound, useInstall, useMe, useTitle } from "../app.js";
import { money } from "../loads/model.js";
import { addDays, dayFull } from "../time.js";
import { AccountPage } from "../tolls/AccountPage.js";
import { BookTolls } from "../tolls/Book.js";
import { LoadStatement } from "../tolls/Load.js";
import { useAccounts } from "../tolls/queries.js";
import { Tolls } from "../tolls/Tolls.js";
import { useCan, useEvery } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { DayBox } from "../ui/DayBox.js";
import { Glyph } from "../ui/Glyph.js";
import { NeedRow } from "../ui/NeedRow.js";
import { Pager, usePiece } from "../ui/Pages.js";
import { Reading } from "../ui/Reading.js";
import { Opens } from "../ui/Sheets.js";
import { type Column, Say, Table } from "../ui/Table.js";
import { ChangeById, ExpenseForm, ReviewById, SendAgain } from "./Actions.js";
import { ExpensePage } from "./ExpensePage.js";
import { CATEGORIES, type Category, type Expense, expenseSays, lookalikes, PAID, STATUS } from "./model.js";
import { useExpenses, useFleetClock, useNames, useOwnOnly, useWrites } from "./queries.js";
import { ExpenseRows, whose } from "./Rows.js";

const VIEWS = { today: "Today", all: "All expenses", totals: "Totals", tolls: "Tolls" };
const LATELY = 30;
const Some = () => <p className="old">Showing the newest.</p>;

function Views({
  view,
  tolls = "open",
}: {
  view: keyof typeof VIEWS;
  tolls?: Parameters<typeof Tolls>[0]["view"];
}) {
  const writes = useWrites();
  const may = useCan();
  // A server from before it had tolls has none to show.
  const accounts = useAccounts().data;
  useTitle(view === "today" ? "Expenses" : VIEWS[view]);
  return (
    <>
      <header className="top">
        <h1>Expenses</h1>
        <div className="actions">
          <nav className="views" aria-label="Views">
            <NavLink to="/expenses" end>
              {VIEWS.today}
            </NavLink>
            <NavLink to="/expenses/all">{VIEWS.all}</NavLink>
            <NavLink to="/expenses/totals">{VIEWS.totals}</NavLink>
            {(accounts || view === "tolls") && <NavLink to="/expenses/tolls">{VIEWS.tolls}</NavLink>}
          </nav>
          {view === "tolls"
            ? may("tolls.import") &&
              accounts?.some(({ archived }) => !archived) && (
                <Link className="button" to="/expenses/tolls/load">
                  Load statement
                </Link>
              )
            : writes && (
                <Opens main sheet={(close) => <ExpenseForm close={close} />}>
                  Add expense
                </Opens>
              )}
        </div>
      </header>
      {view === "today" ? (
        <Today />
      ) : view === "all" ? (
        <All />
      ) : view === "tolls" ? (
        <Tolls view={tolls} />
      ) : (
        <Totals />
      )}
    </>
  );
}

function Today() {
  const may = useCan();
  const { today } = useFleetClock();
  const names = useNames();
  const waiting = useExpenses({ status: "submitted" });
  const open = waiting.data?.expenses ?? [];
  // An expense entered twice can be approved the first time already.
  const [from = today] = [addDays(today, -LATELY), ...open.map((e) => addDays(e.incurredOn, -1))].sort();
  const lately = useExpenses({ from }, !!waiting.data);
  const recent = lately.data?.expenses ?? [];
  const rejected = useExpenses({ status: "rejected" });
  const sentBack = [...(rejected.data?.expenses ?? [])].reverse();
  const review = may("expenses.review");
  return (
    <div className="today even">
      <div>
        <section className="card list" aria-labelledby="needs">
          <h2 id="needs">
            {!waiting.data
              ? "To review"
              : open.length
                ? `${waiting.data.more ? "More than " : ""}${open.length} expense${open.length === 1 ? "" : "s"} ${review ? "to review" : "waiting for review"}`
                : "No expenses to review"}
          </h2>
          <Reading query={waiting} what="Expenses">
            {waiting.data?.more && <Some />}
            {(lately.data?.more || lately.error) && <p className="old">Duplicate check incomplete.</p>}
            <ul>
              {open.map((expense) => (
                <Waiting
                  key={expense.id}
                  expense={expense}
                  twice={lookalikes(expense, recent).length > 0}
                  names={names}
                  today={today}
                />
              ))}
            </ul>
          </Reading>
        </section>
      </div>
      <div>
        <Reading query={rejected} what="Rejected expenses">
          {rejected.data?.more && <Some />}
          <ExpenseRows
            title="Rejected, not resubmitted"
            expenses={sentBack}
            today={today}
            names={names}
            note={({ review: said }) => said?.note && <p className="muted">{said.note}</p>}
          />
        </Reading>
        <Month today={today} />
      </div>
    </div>
  );
}

function Waiting(props: { expense: Expense; twice: boolean; names: Map<string, string>; today: string }) {
  const { expense, twice, names, today } = props;
  const may = useCan();
  const who = whose(expense, names);
  const paper = expense.documentIds.length > 0;
  return (
    <NeedRow
      to={`/expenses/${expense.id}`}
      title={`${CATEGORIES[expense.category]}, ${money(expense.amount)}`}
      tone={twice ? "bad" : "watch"}
      facts={[
        twice && "Possible duplicate.",
        expense.resubmission && "Resubmitted.",
        who && `${who}.`,
        `${expense.vendor ? `${expense.vendor}, ` : ""}${dayFull(expense.incurredOn, today)}.`,
        expense.paidBy === "driver" && "Paid by driver.",
        !paper && "No receipt.",
      ]}
    >
      {may("expenses.review") && (
        <div className="actions">
          <Opens
            about={` ${CATEGORIES[expense.category]}, ${money(expense.amount)}${who && `, ${who}`}`}
            sheet={(close) => <ReviewById id={expense.id} close={close} />}
          >
            Review
          </Opens>
        </div>
      )}
    </NeedRow>
  );
}

type By = "category" | "truck" | "trailer" | "driver";
function useTotals(from: string, to: string, groupBy: By) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["expenses", "totals", from, to, groupBy],
    enabled: !!from && !!to && from <= to,
    placeholderData: keepPreviousData,
    refetchInterval: useEvery(),
    queryFn: ({ signal }) => client.expenses.totals({ from, to, groupBy }, { signal }),
  });
}
const sum = (amounts: number[]) =>
  amounts.reduce((total, amount) => total + Math.round(amount * 100), 0) / 100;

/** What was approved this month, by kind. */
function Month({ today }: { today: string }) {
  const totals = useTotals(`${today.slice(0, 7)}-01`, today, "category");
  const groups = (totals.data?.groups ?? [])
    .filter(({ approved }) => approved > 0)
    .sort((a, b) => b.approved - a.approved);
  return (
    <Reading query={totals} what="This month">
      <section className="card">
        <h2>Approved this month</h2>
        {groups.length ? (
          <dl className="facts">
            {groups.map(({ key, approved }) => (
              <div key={key}>
                <dt>{CATEGORIES[key as Category]}</dt>
                <dd>{money(approved)}</dd>
              </div>
            ))}
            <div className="total">
              <dt>Total</dt>
              <dd>{money(sum(groups.map(({ approved }) => approved)))}</dd>
            </div>
          </dl>
        ) : (
          <p className="muted">None yet.</p>
        )}
      </section>
    </Reading>
  );
}

const BY: Record<By, string> = {
  category: "Category",
  truck: "Truck",
  trailer: "Trailer",
  driver: "Driver",
};
const NAMELESS: Record<By, string> = {
  category: "Other",
  truck: "No truck",
  trailer: "No trailer",
  driver: "No driver",
};

/** The days a list or a sum covers, kept in the page's address: this month unless others are asked for. */
function useDays(first: string, today: string) {
  const { params, set } = useAsked();
  const from = params.get("from") ?? first;
  const to = params.get("to") ?? today;
  const boxes = (
    <>
      <DayBox label="From" value={from} max={to} onChange={(day) => set("from", day)} />
      <DayBox label="To" value={to} min={from} onChange={(day) => set("to", day)} />
    </>
  );
  return { from, to, boxes };
}

function Totals() {
  const { today } = useFleetClock();
  const { params, set } = useAsked();
  const names = useNames();
  const { from, to, boxes } = useDays(`${today.slice(0, 7)}-01`, today);
  const may = useCan();
  // Trucks and trailers can't be told apart by somebody who isn't told what they are called.
  const kinds = (Object.keys(BY) as By[]).filter(
    (kind) => (kind !== "truck" && kind !== "trailer") || may(`${kind}s.list`),
  );
  const by = kinds.find((kind) => kind === params.get("by")) ?? "category";
  const totals = useTotals(from, to, by);
  // What was asked for a moment ago stays until the new answer comes, and is named as what it is.
  const shown = totals.data?.groupBy as By | undefined;
  const groups = [...(totals.data?.groups ?? [])].sort((a, b) => b.approved - a.approved);
  const pay = groups.some(({ reimbursements }) => reimbursements !== undefined);
  const said = (key: string | null) =>
    !key || !shown
      ? NAMELESS[shown ?? by]
      : shown === "category"
        ? CATEGORIES[key as Category]
        : (names.get(key) ?? `A ${shown}`);
  return (
    <>
      <search className="filters">
        <label className="field">
          Group by
          <select value={by} onChange={(e) => set("by", e.target.value)}>
            {kinds.map((kind) => (
              <option key={kind} value={kind}>
                {BY[kind]}
              </option>
            ))}
          </select>
        </label>
        {boxes}
      </search>
      {from > to && <p className="old">Start date is after end date.</p>}
      <Reading query={totals} what="Totals">
        {totals.data && (
          <section className="card scroll">
            <h2>
              Approved, {dayFull(totals.data.from, today)} to {dayFull(totals.data.to, today)}
            </h2>
            {groups.length ? (
              <table>
                <thead>
                  <tr>
                    <th scope="col">{BY[shown ?? by]}</th>
                    <th scope="col">Reviewed</th>
                    <th scope="col">Approved</th>
                    {pay && <th scope="col">Reimbursed to drivers</th>}
                    {pay && <th scope="col">Charged to drivers</th>}
                  </tr>
                </thead>
                <tbody>
                  {groups.map((group) => (
                    <tr key={group.key}>
                      <th scope="row">
                        {group.key && shown ? (
                          <Link
                            to={`/expenses/all?${new URLSearchParams({ [shown]: group.key, from: totals.data.from, to: totals.data.to })}`}
                          >
                            {said(group.key)}
                          </Link>
                        ) : (
                          said(group.key)
                        )}
                      </th>
                      <td>{group.count}</td>
                      <td>{money(group.approved)}</td>
                      {pay && <td>{money(group.reimbursements ?? 0)}</td>}
                      {pay && <td>{money(group.deductions ?? 0)}</td>}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">Total</th>
                    <td>{groups.reduce((n, { count }) => n + count, 0)}</td>
                    <td>{money(sum(groups.map(({ approved }) => approved)))}</td>
                    {pay && <td>{money(sum(groups.map((g) => g.reimbursements ?? 0)))}</td>}
                    {pay && <td>{money(sum(groups.map((g) => g.deductions ?? 0)))}</td>}
                  </tr>
                </tfoot>
              </table>
            ) : (
              <p className="muted">Nothing reviewed in this period.</p>
            )}
            <p className="muted">
              Reviewed expenses only, including costs charged to drivers.
              {pay && " Rejected expenses without a driver count as charged."}
            </p>
          </section>
        )}
      </Reading>
    </>
  );
}

function All() {
  const { today } = useFleetClock();
  const { params, q, set, box } = useAsked();
  const names = useNames();
  const { from, to, boxes } = useDays(addDays(today, -LATELY), today);
  const status = params.get("status") ?? "";
  const category = params.get("category") ?? "";
  const holder = (["driver", "truck", "trailer"] as const).find((kind) => params.get(kind));
  const holderId = holder ? (params.get(holder) ?? "") : "";
  const query = useExpenses(
    {
      from,
      to,
      ...(status in STATUS ? { status: status as Expense["status"] } : {}),
      ...(category in CATEGORIES ? { category: category as Category } : {}),
      ...(holder ? { [`${holder}Id`]: holderId } : {}),
    },
    !!from && !!to && from <= to,
  );
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = (query.data?.expenses ?? [])
    .filter((expense) => {
      const text = [
        CATEGORIES[expense.category],
        expense.vendor,
        expense.notes,
        expense.paymentRef,
        expense.amount.toFixed(2),
        whose(expense, names),
      ]
        .join(" ")
        .toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => b.incurredOn.localeCompare(a.incurredOn) || b.createdAt.localeCompare(a.createdAt));
  const list = usePiece(found);
  const columns: Column<Expense>[] = [
    { name: "Date", cell: ({ incurredOn }) => dayFull(incurredOn, today) },
    {
      name: "Category",
      head: true,
      cell: ({ id, category }) => <Link to={`/expenses/${id}`}>{CATEGORIES[category]}</Link>,
    },
    { name: "Merchant", cell: ({ vendor }) => vendor },
    { name: "Driver", cell: ({ driverId }) => driverId && names.get(driverId) },
    {
      name: "Unit",
      cell: ({ truckId, trailerId }) =>
        [truckId, trailerId].flatMap((id) => (id ? (names.get(id) ?? []) : [])).join(", "),
    },
    { name: "Paid by", cell: ({ paidBy }) => PAID[paidBy] },
    { name: "Status", cell: (expense) => <Say {...expenseSays(expense)} /> },
    { name: "Amount", amount: true, cell: ({ amount }) => money(amount) },
  ];
  const choice = (name: string, label: string, value: string, options: Record<string, string>) => (
    <label className="field">
      {label}
      <select value={value in options ? value : ""} onChange={(e) => set(name, e.target.value)}>
        <option value="">Any</option>
        {Object.entries(options).map(([key, said]) => (
          <option key={key} value={key}>
            {said}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={100} placeholder="Merchant, driver, truck or amount" {...box} />
        </label>
        {choice("status", "Status", status, STATUS)}
        {choice("category", "Category", category, CATEGORIES)}
        {boxes}
      </search>
      {holder && (
        <p>
          Filtered by {names.get(holderId) ?? `one ${holder}`}.{" "}
          <button type="button" className="button quiet" onClick={() => set(holder, "")}>
            <Glyph>Show all</Glyph>
          </button>
        </p>
      )}
      {from > to && <p className="old">Start date is after end date.</p>}
      <Reading query={query} what="Expenses">
        {query.data?.more && <Some />}
        <Table title="Expenses" columns={columns} rows={list.rows} empty="No expenses found." />
        <Pager list={list} what="expenses" />
      </Reading>
    </>
  );
}

/** What a driver sees: their own, the ones they have to do something about first. */
function Mine() {
  const { driverProfileId } = useMe();
  const writes = useWrites();
  const { today } = useFleetClock();
  useTitle("Your expenses");
  const query = useExpenses({});
  const names = useNames();
  const all = [...(query.data?.expenses ?? [])].sort((a, b) => b.incurredOn.localeCompare(a.incurredOn));
  const of = (status: Expense["status"]) => all.filter((expense) => expense.status === status);
  if (!driverProfileId)
    return (
      <>
        <header className="top">
          <h1>Your expenses</h1>
        </header>
        <p className="muted">Your account isn't linked to a driver. Ask your office to link it.</p>
      </>
    );
  return (
    <>
      <header className="top">
        <h1>Your expenses</h1>
        {writes && (
          <Opens main sheet={(close) => <ExpenseForm close={close} />}>
            Add expense
          </Opens>
        )}
      </header>
      <Reading query={query} what="Expenses">
        {query.data?.more && <Some />}
        <ExpenseRows
          title="Rejected"
          expenses={of("rejected")}
          today={today}
          names={names}
          note={(expense) => (
            <>
              {expense.review?.note && <p className="muted">{expense.review.note}</p>}
              {writes && (
                <div className="actions">
                  <Opens
                    about={` ${CATEGORIES[expense.category]}, ${money(expense.amount)}`}
                    sheet={(close) => <SendAgain expense={expense} close={close} />}
                  >
                    Resubmit
                  </Opens>
                  <Opens
                    about={` ${CATEGORIES[expense.category]}, ${money(expense.amount)}`}
                    sheet={(close) => <ChangeById id={expense.id} close={close} />}
                  >
                    Edit
                  </Opens>
                </div>
              )}
            </>
          )}
        />
        <ExpenseRows title="Submitted" expenses={of("submitted")} today={today} names={names} empty="None." />
        <ExpenseRows title="Approved" expenses={of("approved")} today={today} names={names} />
        <ExpenseRows title="Voided" expenses={of("voided")} today={today} names={names} />
      </Reading>
    </>
  );
}

export function ExpensesSection() {
  const own = useOwnOnly();
  const may = useCan();
  return (
    <Routes>
      <Route index element={own ? <Mine /> : <Views view="today" />} />
      {!own && (
        <>
          <Route path="all" element={<Views view="all" />} />
          <Route path="totals" element={<Views view="totals" />} />
          {may("tolls.listAccounts") && (
            <>
              <Route path="tolls" element={<Views view="tolls" />} />
              <Route path="tolls/all" element={<Views view="tolls" tolls="all" />} />
              <Route path="tolls/totals" element={<Views view="tolls" tolls="totals" />} />
              <Route path="tolls/accounts" element={<Views view="tolls" tolls="accounts" />} />
              <Route path="tolls/accounts/:id" element={<AccountPage />} />
            </>
          )}
          {may("tolls.import") && <Route path="tolls/load" element={<LoadStatement />} />}
          {may("tolls.book") && <Route path="tolls/book" element={<BookTolls />} />}
        </>
      )}
      <Route path=":id" element={<ExpensePage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
