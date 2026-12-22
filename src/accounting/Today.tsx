import { Link } from "react-router";
import { useInstall } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { addDays, dayFull, when } from "../time.js";
import { useBoxes } from "../ui/boxes.js";
import { Glyph } from "../ui/Glyph.js";
import { NeedRow } from "../ui/NeedRow.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import {
  add,
  type BankAccount,
  type Books,
  billSays,
  type Checklist,
  monthName,
  monthStart,
  otherBlockers,
  recordName,
  recordPath,
  toLookAt,
} from "./model.js";
import { NotPosted } from "./parts.js";
import {
  useBankAccounts,
  useBooksSave,
  useChecklist,
  useOpenBills,
  useProfit,
  useWorksheet,
  useWritesBooks,
} from "./queries.js";

const SOON = 7;

export function Today({ books }: { books: Books }) {
  return (
    <div className="today even">
      <div>
        <Posting books={books} />
        <BillsDue />
        <BankLines />
      </div>
      <div>
        <ToClose books={books} />
        <SoFar />
      </div>
    </div>
  );
}

function Posting({ books }: { books: Books }) {
  const { waiting, failed, failures } = books.posting;
  return (
    <>
      {waiting > 0 && (
        <p className="old" role="status">
          {waiting === 1 ? "1 changed record is" : `${waiting} changed records are`} being posted now.
        </p>
      )}
      {failed > 0 && (
        <section className="card list" aria-labelledby="failed">
          <h2 id="failed">
            {failed} record{failed === 1 ? "" : "s"} couldn't be posted
          </h2>
          <p className="muted">They are tried again every hour, and as soon as the record changes.</p>
          <ul>
            {failures.map(({ source, error, at }) => {
              const to = recordPath(source);
              return (
                <li key={`${source.kind}${source.id}`}>
                  <strong>
                    {to ? <Link to={to}>{recordName(source.kind)}</Link> : recordName(source.kind)}
                  </strong>
                  <p className="muted">
                    {error} Last tried {when(at)}.
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}

function BillsDue() {
  const { today } = useFleetClock();
  const writes = useWritesBooks();
  const query = useOpenBills();
  const bills = query.data?.items ?? [];
  const due = bills.filter((bill) => billSays(bill, today).tone !== "quiet");
  const later = bills.length - due.length;
  return (
    <section className="card list" aria-labelledby="due">
      <h2 id="due">
        {due.length
          ? `${due.length} bill${due.length === 1 ? "" : "s"} to pay: ${money(add(due.map(({ balance }) => balance)))}`
          : query.data
            ? `No bills due in the next ${SOON} days`
            : "Bills to pay"}
      </h2>
      <Reading query={query} what="Bills">
        <ul>
          {due.map((bill) => {
            const { title, tone } = billSays(bill, today);
            return (
              <NeedRow
                key={bill.id}
                to={`/accounting/bills/${bill.id}`}
                title={`${bill.vendorName}: ${money(bill.balance)}`}
                tone={tone}
                facts={[`${title}.`, `Bill ${bill.billNumber}.`]}
              >
                {writes && (
                  <div className="actions">
                    <Link className="button quiet" to={`/accounting/bills/pay?bill=${bill.id}`}>
                      <Glyph>Record a payment</Glyph>
                      <span className="hidden"> of bill {bill.billNumber}</span>
                    </Link>
                  </div>
                )}
              </NeedRow>
            );
          })}
        </ul>
        {query.data?.more && <p className="old">There are more bills than are counted here.</p>}
        {later > 0 && (
          <p>
            <Link to="/accounting/bills">
              {later} more bill{later === 1 ? "" : "s"} due later
            </Link>
          </p>
        )}
      </Reading>
    </section>
  );
}

function BankLines() {
  const query = useBankAccounts();
  const accounts = (query.data ?? []).filter(({ archived }) => !archived);
  return (
    <Reading query={query} what="Bank accounts">
      {accounts.length > 0 && (
        <section className="card list" aria-labelledby="bank">
          <h2 id="bank">Bank and cards</h2>
          <ul>
            {accounts.map((account) => (
              <OneBank key={account.id} account={account} />
            ))}
          </ul>
        </section>
      )}
    </Reading>
  );
}
export function OneBank({ account }: { account: BankAccount }) {
  const { today } = useFleetClock();
  const { data } = useWorksheet(account.id, today);
  const open = data?.openLines.count ?? 0;
  return (
    <li>
      <div className="split">
        <h3>
          <Link to={`/accounting/bank/${account.id}`}>{account.name}</Link>
        </h3>
        {data && <span className="amount">{money(data.bookBalance)}</span>}
      </div>
      <p className="muted">
        {[account.institution, account.last4 && `ending ${account.last4}`].filter(Boolean).join(", ")}
      </p>
      {open > 0 && (
        <p className="say tone-watch">
          {open} line{open === 1 ? "" : "s"} to match
        </p>
      )}
      <p className="muted">
        {account.reconciledThrough
          ? `Reconciled through ${dayFull(account.reconciledThrough, today)}`
          : "Not reconciled yet"}
      </p>
    </li>
  );
}

function ToClose({ books }: { books: Books }) {
  const { today } = useFleetClock();
  const writes = useWritesBooks();
  const query = useChecklist();
  const list = query.data;
  const over = !!list && list.through < today;
  const looks = list && over ? toLookAt(list) : [];
  const stopped = list ? otherBlockers(list) : [];
  return (
    <section className="card">
      <h2>
        {!list ? "The month to close" : over ? `Close ${monthName(list.through)}` : "No month to close"}
      </h2>
      <Reading query={query} what="The month to close">
        {list && !over && (
          <p className="muted">
            {monthName(list.through)} can be closed once it is over.
            {books.closedThrough && ` The books are closed through ${dayFull(books.closedThrough, today)}.`}
          </p>
        )}
        {list && over && (
          <>
            {looks.length ? (
              <>
                <p>Worth a look first. None of it stops you.</p>
                <ul className="plain">
                  {looks.map(({ key, says, to }) => (
                    <li key={key}>{to ? <Link to={to}>{says}</Link> : says}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p>Everything is in order for {monthName(list.through)}.</p>
            )}
            {(stopped.length > 0 || list.posting.failed > 0) && (
              <p className="problem">
                {[
                  list.posting.failed > 0 && "It can't be closed until every record is posted.",
                  ...stopped.map((said) => `${said}.`),
                ]
                  .filter(Boolean)
                  .join(" ")}
              </p>
            )}
            {writes && !list.blockers.length && (
              <Opens main sheet={(close) => <CloseMonth list={list} books={books} close={close} />}>
                Close {monthName(list.through)}
              </Opens>
            )}
          </>
        )}
      </Reading>
    </section>
  );
}

function CloseMonth(props: { list: Checklist; books: Books; close: () => void }) {
  const { list, books, close } = props;
  const { client } = useInstall().session;
  const boxes = useBoxes({ note: "" });
  const month = monthName(list.through);
  const save = useBooksSave((note: string, idempotencyKey) =>
    client.accounting.close({ through: list.through, ...(note ? { note } : {}) }, { idempotencyKey }),
  );
  const counted = [
    books.accrueRevenue && list.unbilled.amount > 0 && `${money(list.unbilled.amount)} of loads not invoiced`,
    books.accrueDriverPay &&
      list.unsettled.amount > 0 &&
      `${money(list.unsettled.amount)} of driver pay not on a statement`,
  ].filter(Boolean);
  return (
    <Sheet
      title={`Close ${month}`}
      submit="Close the month"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(boxes.typed("note"), {
          onSuccess: () => {
            say(`${month} is closed.`);
            close();
          },
        })
      }
    >
      <p>
        Nothing more is dated in {month} once it is closed. A later change to one of its records counts from
        the first open day, and you can open the month again from Books.
      </p>
      {counted.length > 0 && <p>It counts {counted.join(" and ")}, and takes that back out the day after.</p>}
      {boxes.line("note", "Note", { most: 500 })}
    </Sheet>
  );
}

function SoFar() {
  const { today } = useFleetClock();
  const month = useProfit({ from: monthStart(today), to: today });
  const last = addDays(monthStart(today), -1);
  const before = useProfit({ from: monthStart(last), to: last });
  return (
    <section className="card scroll">
      <h2>What you made</h2>
      <Reading query={month} what="This month">
        <NotPosted count={Math.max(month.data?.notPosted ?? 0, before.data?.notPosted ?? 0)} />
        {month.data && (
          <table className="sums">
            <thead>
              <tr>
                <th scope="col">
                  <span className="hidden">What</span>
                </th>
                <th scope="col">{monthName(today).split(" ")[0]} so far</th>
                <th scope="col">{monthName(last).split(" ")[0]}</th>
              </tr>
            </thead>
            <tbody>
              {(["income", "expenses", "net"] as const).map((what) => (
                <tr key={what}>
                  <th scope="row">{{ income: "Income", expenses: "Expenses", net: "Profit" }[what]}</th>
                  <td>{money(month.data.total[what])}</td>
                  <td>{before.data ? money(before.data.total[what]) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Reading>
      <p>
        <Link to="/accounting/reports">See it by account, truck, driver or customer</Link>
      </p>
    </section>
  );
}
