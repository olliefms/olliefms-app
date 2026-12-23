import type { ReactNode } from "react";
import { Link } from "react-router";
import { useTitle } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { dayFull } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { DAY, DayBox } from "../ui/DayBox.js";
import { Reading } from "../ui/Reading.js";
import { BASES, BOXES, type Books, ledgerPath, monthName, type Profit, spans, TYPES } from "./model.js";
import { BasisBox, basisOf, NotPosted } from "./parts.js";
import { use1099, useAging, useBalanceSheet, useChecks, useProfit, useTrialBalance } from "./queries.js";

const REPORTS = {
  profit: "Profit and loss",
  balance: "Balance sheet",
  aging: "Accounts payable",
  trial: "Trial balance",
  "1099": "Form 1099 totals",
  checks: "Reconciliation check",
};
type Which = keyof typeof REPORTS;

export function Reports({ books }: { books: Books }) {
  const { params, set } = useAsked();
  const asked = params.get("report") ?? "";
  const which = (asked in REPORTS ? asked : "profit") as Which;
  useTitle(REPORTS[which]);
  return (
    <>
      <header className="top">
        <h1>Reports</h1>
      </header>
      <div className="filters">
        <label className="field">
          Report
          <select
            value={which}
            onChange={(e) => set("report", e.target.value === "profit" ? "" : e.target.value)}
          >
            {Object.entries(REPORTS).map(([key, words]) => (
              <option key={key} value={key}>
                {words}
              </option>
            ))}
          </select>
        </label>
      </div>
      {which === "profit" ? (
        <ProfitReport books={books} />
      ) : which === "balance" ? (
        <BalanceReport books={books} />
      ) : which === "aging" ? (
        <AgingReport />
      ) : which === "trial" ? (
        <TrialReport books={books} />
      ) : which === "1099" ? (
        <Report1099 />
      ) : (
        <ChecksReport books={books} />
      )}
    </>
  );
}

/** The day a report is about, today unless the page's address says another. */
function useAsOf() {
  const { today } = useFleetClock();
  const { params, set } = useAsked();
  const said = params.get("asOf") ?? "";
  const asOf = DAY.test(said) ? said : today;
  return {
    asOf,
    today,
    box: <DayBox label="As of" value={asOf} onChange={(day) => set("asOf", day === today ? "" : day)} />,
    basis: params.get("basis"),
    basisBox: <BasisBox value={params.get("basis") ?? ""} onChange={(basis) => set("basis", basis)} />,
  };
}

function Table(props: { title: string; note?: ReactNode; head: string[]; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a table wider than the screen is scrolled by keyboard
    <section className="card scroll" aria-label={props.title} tabIndex={0}>
      <h2>{props.title}</h2>
      {props.note}
      <table className="sums">
        <thead>
          <tr>
            {props.head.map((words) => (
              <th key={words} scope="col">
                {words}
              </th>
            ))}
          </tr>
        </thead>
        {props.children}
      </table>
    </section>
  );
}

// ---- profit and loss ----

const BY = {
  none: "Total",
  month: "By month",
  truck: "By truck",
  driver: "By driver",
  customer: "By customer",
} as const;
function ProfitReport({ books }: { books: Books }) {
  const { today } = useFleetClock();
  const { params, set, setAll } = useAsked();
  const all = spans(today, books.fiscalYearStartMonth);
  const said = params.get("span") ?? "";
  const own = said === "days";
  const span = all[said] ?? (all.year as (typeof all)[string]);
  const [first, last] = [params.get("from") ?? "", params.get("to") ?? ""];
  const from = own && DAY.test(first) ? first : span.from;
  const to = own && DAY.test(last) ? last : span.to;
  const asked = params.get("by") ?? "";
  const groupBy = (asked in BY ? asked : "none") as keyof typeof BY;
  const good = from <= to;
  const query = useProfit({ from, to, ...basisOf(params.get("basis")), groupBy }, good);
  const shown = query.data;
  return (
    <>
      <div className="filters">
        <label className="field">
          Period
          <select
            value={own ? "days" : said in all ? said : "year"}
            onChange={(e) => {
              const span = e.target.value;
              if (span === "days") setAll({ span, from, to });
              else set("span", span === "year" ? "" : span);
            }}
          >
            {Object.entries(all).map(([key, { name }]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
            <option value="days">Custom</option>
          </select>
        </label>
        <label className="field">
          Show
          <select
            value={groupBy}
            onChange={(e) => set("by", e.target.value === "none" ? "" : e.target.value)}
          >
            {Object.entries(BY).map(([key, words]) => (
              <option key={key} value={key}>
                {words}
              </option>
            ))}
          </select>
        </label>
        <BasisBox value={params.get("basis") ?? ""} onChange={(basis) => set("basis", basis)} />
        {own && <DayBox label="From" value={from} onChange={(day) => set("from", day)} />}
        {own && <DayBox label="To" value={to} onChange={(day) => set("to", day)} />}
      </div>
      {!good && <p className="old">Start date is after end date.</p>}
      {good && (
        <Reading query={query} what="Profit and loss">
          {shown && (
            <>
              <NotPosted count={shown.notPosted} />
              {shown.groupBy !== "none" && <Groups shown={shown} />}
              <ByAccount shown={shown} today={today} />
            </>
          )}
        </Reading>
      )}
    </>
  );
}

const perMile = (amount: number | null) =>
  amount === null
    ? ""
    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 }).format(
        amount,
      );
const whole = (n: number | null) => (n === null ? "" : Math.round(n).toLocaleString("en-US"));

function Groups({ shown }: { shown: Profit }) {
  const may = useCan();
  const { groupBy, groups, total } = shown;
  const miles = groupBy !== "customer" && total.miles !== null;
  const rows = groupBy === "month" ? groups : [...groups].sort((a, b) => b.net - a.net);
  const paths = {
    truck: may("trucks.get") && "/fleet/trucks",
    driver: may("drivers.get") && "/fleet/drivers",
    customer: may("customers.get") && "/customers",
  };
  const path = groupBy in paths ? paths[groupBy as keyof typeof paths] : false;
  const title = BY[groupBy];
  const cells = (group: Profit["total"]) => (
    <>
      <td>{money(group.income)}</td>
      <td>{money(group.expenses)}</td>
      <td>{money(group.net)}</td>
      {miles && <td>{whole(group.miles)}</td>}
      {miles && <td>{perMile(group.incomePerMile)}</td>}
      {miles && <td>{perMile(group.expensesPerMile)}</td>}
      {miles && <td>{perMile(group.netPerMile)}</td>}
    </>
  );
  return (
    <Table
      title={title}
      head={[
        title.slice(3).replace(/^./, (c) => c.toUpperCase()),
        "Income",
        "Expenses",
        "Profit",
        ...(miles ? ["Miles", "Income per mile", "Expenses per mile", "Profit per mile"] : []),
      ]}
    >
      <tbody>
        {rows.map((group) => {
          const name =
            group.key === null
              ? "Unassigned"
              : groupBy === "month"
                ? monthName(group.key)
                : (group.name ?? "Unnamed");
          return (
            <tr key={group.key ?? ""}>
              <th scope="row">
                {path && group.key ? <Link to={`${path}/${group.key}`}>{name}</Link> : name}
              </th>
              {cells(group)}
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">Total</th>
          {cells(total)}
        </tr>
      </tfoot>
    </Table>
  );
}

function ByAccount({ shown, today }: { shown: Profit; today: string }) {
  const { from, to, basis, income, expenses, total } = shown;
  const rows = (accounts: Profit["income"]) =>
    accounts.map(({ accountId, number, name, amount }) => (
      <tr key={accountId}>
        <th scope="row">
          <Link to={`/accounting/books/accounts/${accountId}?${new URLSearchParams({ from, to, basis })}`}>
            {number} {name}
          </Link>
        </th>
        <td>{money(amount)}</td>
      </tr>
    ));
  const sum = (words: string, amount: number) => (
    <tr>
      <th scope="row">{words}</th>
      <td>
        <strong>{money(amount)}</strong>
      </td>
    </tr>
  );
  return (
    <Table
      title={`${dayFull(from, today)} to ${dayFull(to, today)}`}
      note={<p className="muted">{BASES[basis]}</p>}
      head={["Account", "Amount"]}
    >
      <tbody>
        {rows(income)}
        {sum("Income", total.income)}
      </tbody>
      <tbody>
        {rows(expenses)}
        {sum("Expenses", total.expenses)}
      </tbody>
      <tfoot>{sum(total.net < 0 ? "Loss" : "Profit", total.net)}</tfoot>
    </Table>
  );
}

// ---- the others ----

function BalanceReport({ books }: { books: Books }) {
  const { asOf, today, box, basis, basisBox } = useAsOf();
  const query = useBalanceSheet({ asOf, ...basisOf(basis) });
  const shown = query.data;
  const part = (
    words: string,
    accounts: { accountId: string; number: string; name: string; amount: number }[],
    total: number,
    more?: ReactNode,
  ) => (
    <tbody>
      {accounts.map(({ accountId, number, name, amount }) => (
        <tr key={accountId}>
          <th scope="row">
            <Link to={ledgerPath(accountId, books, asOf, shown?.basis)}>
              {number} {name}
            </Link>
          </th>
          <td>{money(amount)}</td>
        </tr>
      ))}
      {more}
      <tr>
        <th scope="row">{words}, total</th>
        <td>
          <strong>{money(total)}</strong>
        </td>
      </tr>
    </tbody>
  );
  return (
    <>
      <div className="filters">
        {box}
        {basisBox}
      </div>
      <Reading query={query} what="Balance sheet">
        {shown && (
          <>
            <NotPosted count={shown.notPosted} />
            <Table
              title={`On ${dayFull(shown.asOf, today)}`}
              note={<p className="muted">{BASES[shown.basis]}</p>}
              head={["Account", "Amount"]}
            >
              {part(TYPES.asset, shown.assets.accounts, shown.assets.total)}
              {part(TYPES.liability, shown.liabilities.accounts, shown.liabilities.total)}
              {part(
                TYPES.equity,
                shown.equity.accounts,
                shown.equity.total,
                <tr>
                  <th scope="row">Net income, year to date</th>
                  <td>{money(shown.equity.currentEarnings)}</td>
                </tr>,
              )}
              <tfoot>
                <tr>
                  <th scope="row">Liabilities and equity</th>
                  <td>
                    <strong>{money(shown.liabilitiesAndEquity)}</strong>
                  </td>
                </tr>
              </tfoot>
            </Table>
          </>
        )}
      </Reading>
    </>
  );
}

function TrialReport({ books }: { books: Books }) {
  const { asOf, today, box, basis, basisBox } = useAsOf();
  const query = useTrialBalance({ asOf, ...basisOf(basis) });
  const shown = query.data;
  return (
    <>
      <div className="filters">
        {box}
        {basisBox}
      </div>
      <Reading query={query} what="Trial balance">
        {shown && (
          <>
            <NotPosted count={shown.notPosted} />
            <Table
              title={`On ${dayFull(shown.asOf, today)}`}
              note={<p className="muted">{BASES[shown.basis]}. Income and expenses are year to date.</p>}
              head={["Account", "Debit", "Credit"]}
            >
              <tbody>
                {shown.accounts.map(({ accountId, number, name, debit, credit }) => (
                  <tr key={accountId}>
                    <th scope="row">
                      <Link to={ledgerPath(accountId, books, asOf, shown.basis)}>
                        {number} {name}
                      </Link>
                    </th>
                    <td>{debit ? money(debit) : ""}</td>
                    <td>{credit ? money(credit) : ""}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total</th>
                  <td>{money(shown.totals.debit)}</td>
                  <td>{money(shown.totals.credit)}</td>
                </tr>
              </tfoot>
            </Table>
          </>
        )}
      </Reading>
    </>
  );
}

const AGES = {
  current: "Not due yet",
  days1to30: "1 to 30 days late",
  days31to60: "31 to 60",
  days61to90: "61 to 90",
  over90: "Over 90",
} as const;
function AgingReport() {
  const { asOf, today, box } = useAsOf();
  const query = useAging(asOf);
  const shown = query.data;
  const ages = Object.keys(AGES) as (keyof typeof AGES)[];
  return (
    <>
      <div className="filters">{box}</div>
      <Reading query={query} what="Accounts payable">
        {shown &&
          (shown.vendors.length ? (
            <Table
              title={`Owed on ${dayFull(shown.asOf, today)}`}
              head={["Vendor", ...Object.values(AGES), "Total"]}
            >
              <tbody>
                {shown.vendors.map(({ vendorId, vendorName, buckets, total }) => (
                  <tr key={vendorId}>
                    <th scope="row">
                      <Link to={`/accounting/bills/vendors/${vendorId}`}>{vendorName}</Link>
                    </th>
                    {ages.map((age) => (
                      <td key={age}>{buckets[age] ? money(buckets[age]) : ""}</td>
                    ))}
                    <td>{money(total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total</th>
                  {ages.map((age) => (
                    <td key={age}>{money(shown.totals[age])}</td>
                  ))}
                  <td>{money(shown.totals.total)}</td>
                </tr>
              </tfoot>
            </Table>
          ) : (
            <section className="card">
              <p className="muted">No payables as of {dayFull(shown.asOf, today)}.</p>
            </section>
          ))}
      </Reading>
    </>
  );
}

function Report1099() {
  const { today } = useFleetClock();
  const { params, set } = useAsked();
  const may = useCan();
  const now = Number(today.slice(0, 4));
  const years = [now, now - 1, now - 2, now - 3];
  const said = Number(params.get("year"));
  // The forms go out in January, so until spring the year that is over is the one that is wanted.
  const usual = Number(today.slice(5, 7)) <= 3 ? now - 1 : now;
  const year = years.includes(said) ? said : usual;
  const query = use1099(year);
  const shown = query.data;
  const payees = [...(shown?.payees ?? [])].sort((a, b) => b.paid - a.paid);
  const missing = payees.filter((one) => one.reportable && !one.w9ReceivedOn && one.kind === "vendor");
  return (
    <>
      <div className="filters">
        <label className="field">
          Year
          <select value={year} onChange={(e) => set("year", e.target.value)}>
            {years.map((one) => (
              <option key={one}>{one}</option>
            ))}
          </select>
        </label>
      </div>
      <Reading query={query} what="Form 1099 totals">
        {shown && (
          <>
            {!shown.thresholdFinal && (
              <p className="old">
                The amount for {year} is subject to inflation adjustment. Confirm before filing.
              </p>
            )}
            {missing.length > 0 && (
              <p className="old">Missing W-9: {missing.map(({ name }) => name).join(", ")}.</p>
            )}
            <Table
              title={`Paid in ${year}`}
              note={
                <p className="muted">
                  Forms are required from {money(shown.threshold)} a year. Totals only: the forms aren't filed
                  for you.
                </p>
              }
              head={["Name", "Paid", "Form due", "By card (excluded)", "Unbilled (excluded)"]}
            >
              <tbody>
                {payees.map((one) => (
                  <tr key={`${one.kind}${one.id}`}>
                    <th scope="row">
                      {one.kind === "vendor" ? (
                        <Link to={`/accounting/bills/vendors/${one.id}`}>{one.name}</Link>
                      ) : may("settlements.list") ? (
                        <Link to={`/driver-pay/drivers/${one.id}`}>{one.name}</Link>
                      ) : (
                        one.name
                      )}
                      <p className="muted">{BOXES[one.box]}</p>
                    </th>
                    <td>{money(one.paid)}</td>
                    <td>{one.reportable ? "Yes" : "No"}</td>
                    <td>{one.paidByCard ? money(one.paidByCard) : ""}</td>
                    <td>{one.notOnBills ? money(one.notOnBills) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {!payees.length && <p className="muted">No 1099 vendors were paid in {year}.</p>}
          </>
        )}
      </Reading>
    </>
  );
}

function ChecksReport({ books }: { books: Books }) {
  const { asOf, today, box } = useAsOf();
  const query = useChecks(asOf);
  const shown = query.data;
  const off = (shown?.items ?? []).filter(({ difference }) => difference !== 0).length;
  return (
    <>
      <div className="filters">{box}</div>
      <Reading query={query} what="Reconciliation check">
        {shown && (
          <>
            <NotPosted count={shown.notPosted} />
            <Table
              title={off ? `${off} account${off === 1 ? " differs" : "s differ"}` : "Books match records"}
              note={
                <p className="muted">
                  Account balances on {dayFull(shown.asOf, today)} compared with the underlying records.
                </p>
              }
              head={["Account", "Records", "Books", "Difference"]}
            >
              <tbody>
                {shown.items.map((one) => (
                  <tr key={one.rule}>
                    <th scope="row">
                      <Link to={ledgerPath(one.accountId, books, asOf, "accrual")}>
                        {one.number} {one.name}
                      </Link>
                      {one.postedLater !== 0 && (
                        <p className="muted">{money(one.postedLater)} posted later (month closed).</p>
                      )}
                    </th>
                    <td>{money(one.records)}</td>
                    <td>{money(one.ledger)}</td>
                    <td>{one.difference ? <strong>{money(one.difference)}</strong> : "None"}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {asOf < books.startsOn && <p className="old">Before the accounting start date.</p>}
          </>
        )}
      </Reading>
    </>
  );
}
