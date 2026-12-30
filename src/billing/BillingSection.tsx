import type { Result } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, NavLink, Route, Routes, useSearchParams } from "react-router";
import { NotFound, useInstall, useTitle } from "../app.js";
import { type Item, useAttention, useListsOffice } from "../attention/attention.js";
import { EditFactor, FactorForm } from "../factoring/FactorForm.js";
import { FactoringPage } from "../factoring/FactoringPage.js";
import { FactorPage } from "../factoring/FactorPage.js";
import { SchedulePage } from "../factoring/SchedulePage.js";
import { money } from "../loads/model.js";
import { addDays, dayFull, dayOf, MINUTE } from "../time.js";
import { useCan, useHolds, useNow } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { Glyph } from "../ui/Glyph.js";
import { NeedRow } from "../ui/NeedRow.js";
import { Paged, Pager, usePages, usePiece } from "../ui/Pages.js";
import { Reading } from "../ui/Reading.js";
import { type Column, Flag, listed, Say, Table } from "../ui/Table.js";
import { ItemActions } from "./Actions.js";
import { BillSeveral } from "./BillSeveral.js";
import { EditCarrierStatement, NewCarrierStatement } from "./CarrierForm.js";
import { CarrierPage } from "./CarrierPage.js";
import { CarrierStatements } from "./CarrierStatements.js";
import { InvoicePage } from "./InvoicePage.js";
import {
  billingWords,
  cents,
  type Invoice,
  isOwed,
  METHODS,
  type Payment,
  STATUS,
  standing,
} from "./model.js";
import { PaymentForm } from "./PaymentForm.js";
import { PaymentPage, UseCredit } from "./PaymentPage.js";
import { useNeverSent, useOwed, usePayments } from "./queries.js";
import { InvoiceRows, PaymentRows } from "./Rows.js";

const VIEWS = {
  today: "Today",
  month: "Month",
  all: "All invoices",
  payments: "Payments",
  carrier: "Carrier statements",
  carrierLoads: "Carrier statements",
  factoring: "Factoring",
};

function Views({ view }: { view: keyof typeof VIEWS }) {
  const may = useCan();
  const tabs = useRef<HTMLElement>(null);
  // On a phone they don't all fit, and the one that is open is to be seen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another view is another tab
  useEffect(() => {
    tabs.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [view]);
  const carrier = view === "carrier" || view === "carrierLoads";
  useTitle(view === "today" ? "Billing" : `Billing, ${VIEWS[view].toLowerCase()}`);
  return (
    <>
      <header className="top">
        <h1>Billing</h1>
        <div className="actions">
          <nav ref={tabs} className="views" aria-label="Views">
            <NavLink to="/billing" end>
              {VIEWS.today}
            </NavLink>
            {may("invoices.list") && (
              <>
                <NavLink to="/billing/month">{VIEWS.month}</NavLink>
                <NavLink to="/billing/all">{VIEWS.all}</NavLink>
              </>
            )}
            {may("payments.list") && <NavLink to="/billing/payments">{VIEWS.payments}</NavLink>}
            {may("carrierStatements.list") && <NavLink to="/billing/carrier">{VIEWS.carrier}</NavLink>}
            {may("factors.list") && <NavLink to="/billing/factoring">{VIEWS.factoring}</NavLink>}
          </nav>
          {carrier && may("carrierStatements.create") && may("customers.list") && (
            <Link className="button" to="/billing/carrier/new">
              <Glyph>Enter statement</Glyph>
            </Link>
          )}
          {!carrier && view !== "factoring" && may("payments.create") && may("customers.list") && (
            <Link className="button" to="/billing/payments/new">
              <Glyph>Record payment</Glyph>
            </Link>
          )}
        </div>
      </header>
      {view === "today" ? (
        <Today />
      ) : view === "month" ? (
        <Month />
      ) : view === "all" ? (
        <AllInvoices />
      ) : view === "factoring" ? (
        <FactoringPage />
      ) : carrier ? (
        <CarrierStatements show={view === "carrier" ? "statements" : "loads"} />
      ) : (
        <Payments />
      )}
    </>
  );
}

const SOON = 7;
/** The most invoices to send that are listed before somebody asks for the rest. */
const FEW = 10;

const OnlyNewest = () => <p className="old">Showing the newest payments.</p>;

function Today() {
  const now = useNow();
  const today = dayOf(now);
  const [allUnsent, setAllUnsent] = useState("");
  const list = useRef<HTMLUListElement>(null);
  // The button that was pressed is gone: on to the first row it brought.
  useEffect(() => {
    if (allUnsent)
      list.current?.querySelector<HTMLElement>(`a[href="/billing/invoices/${allUnsent}"]`)?.focus();
  }, [allUnsent]);
  const attention = useAttention("billing");
  const owed = useOwed();
  const credit = usePayments({ unapplied: "true" });
  const items = attention.data ?? [];
  const invoices = owed.data?.invoices ?? [];
  const soon = addDays(today, SOON);
  // The factor is sent its invoices with a schedule, and some customers are sent none at all.
  const unsent = invoices.filter((invoice) => !invoice.lastSentAt && !invoice.factorId);
  const never = useNeverSent(unsent.map((invoice) => invoice.customerId));
  // A newer server lists each of these among what needs attention.
  const told = new Set(items.map(({ subject }) => subject.id));
  const waiting = unsent.filter((invoice) => !never.has(invoice.customerId) && !told.has(invoice.id));
  const listsUnsent = useListsOffice() || items.some(({ kind }) => kind === "invoice_unsent");
  const more = items.filter(({ kind }) => kind === "invoice_unsent").slice(FEW);
  const hidden = new Set(allUnsent || more.length <= 1 ? [] : more);
  return (
    <div className="today even">
      <div>
        <section className="card list" aria-labelledby="needs">
          <h2 id="needs">
            {!attention.data
              ? "Needs attention"
              : items.length
                ? `${items.length} need${items.length === 1 ? "s" : ""} attention`
                : "Nothing needs attention"}
          </h2>
          <Reading query={attention} what="Needs attention">
            <ul ref={list}>
              {items.map((item) => {
                if (hidden.has(item)) return null;
                const { title, tone, more } = billingWords(item, today, now);
                const customer = item.related.find(({ type }) => type === "customer")?.label;
                return (
                  <NeedRow
                    key={item.key}
                    to={
                      item.subject.type === "load"
                        ? `/loads/${item.subject.id}`
                        : `/billing/invoices/${item.subject.id}`
                    }
                    title={title}
                    tone={tone}
                    facts={[customer && `${customer}.`, more]}
                  >
                    <ItemActions item={item} />
                  </NeedRow>
                );
              })}
            </ul>
            {hidden.size > 0 && (
              <button
                type="button"
                className="button quiet"
                onClick={() => setAllUnsent(more[0]?.subject.id ?? "")}
              >
                Show {hidden.size} more unsent
              </button>
            )}
          </Reading>
        </section>
        <Together items={items} />
      </div>
      <div>
        <Aging />
        {owed.isEnabled && (
          <Reading query={owed} what="Invoices">
            {owed.data?.more && <p className="old">Not all invoices are shown.</p>}
            {!listsUnsent && attention.data && (
              <InvoiceRows
                title="Not sent yet"
                invoices={waiting}
                today={today}
                empty="All open invoices are sent."
              />
            )}
            <InvoiceRows
              title={`Due in the next ${SOON} days`}
              invoices={invoices.filter(
                (invoice) => invoice.lastSentAt && !invoice.overdue && invoice.dueOn <= soon,
              )}
              today={today}
            />
          </Reading>
        )}
        {credit.isEnabled && (
          <Reading query={credit} what="Unapplied payments">
            {credit.data?.more && <OnlyNewest />}
            <PaymentRows
              title="Unapplied payments"
              payments={credit.data?.payments ?? []}
              today={today}
              left
            />
          </Reading>
        )}
      </div>
    </div>
  );
}

/** Customers with more than one load to invoice, who may want them on one. */
function Together({ items }: { items: Item[] }) {
  const may = useCan();
  const holds = useHolds();
  if (!may("invoices.create") || !may("loads.list") || !holds("rates:read")) return null;
  const waiting = new Map<string, { label: string; loads: number }>();
  for (const { kind, related } of items) {
    const customer = related.find(({ type }) => type === "customer");
    if (kind !== "load_ready_to_invoice" || !customer) continue;
    waiting.set(customer.id, {
      label: customer.label,
      loads: (waiting.get(customer.id)?.loads ?? 0) + 1,
    });
  }
  const several = [...waiting].filter(([, { loads }]) => loads > 1);
  if (!several.length) return null;
  return (
    <section className="card list">
      <h2>Bill several loads</h2>
      <ul>
        {several.map(([id, { label, loads }]) => (
          <li key={id}>
            <Link to={`/billing/invoices/new?${new URLSearchParams({ customer: id, name: label })}`}>
              {label}
            </Link>
            <p className="muted">{loads} loads are ready.</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

const AGES = [
  ["current", "Not due yet"],
  ["days1to30", "1 to 30 days late"],
  ["days31to60", "31 to 60 days late"],
  ["days61to90", "61 to 90 days late"],
  ["over90", "Over 90 days late"],
] as const;

/** What customers owe, by how late it is. */
export function Aging() {
  const { client } = useInstall().session;
  const allowed = useCan()("receivables.aging");
  const query = useQuery({
    queryKey: ["receivables", "aging"],
    enabled: allowed,
    refetchInterval: 5 * MINUTE,
    queryFn: () => client.receivables.aging({}),
  });
  if (!allowed) return null;
  return (
    <Reading query={query} what="Aging">
      {query.data && <Ages totals={query.data.totals} />}
    </Reading>
  );
}

function Ages({ totals }: { totals: Result<"receivables.aging">["totals"] }) {
  const owed = AGES.filter(([age]) => totals[age]);
  return (
    <section className="card">
      <h2>{money(totals.total)} owed to you</h2>
      {owed.length > 0 && (
        <dl className="facts sums">
          {owed.map(([age, label]) => (
            <div key={age}>
              <dt>{label}</dt>
              <dd>{money(totals[age])}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

const monthName = (month: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(
    new Date(`${month}-15T12:00:00Z`),
  );
const moved = (month: string, by: number) => addDays(`${month}-15`, by * 30).slice(0, 7);

/** The weeks of a month, Monday to Sunday, cut at its ends. */
export function weeksOf(month: string): { from: string; to: string }[] {
  const weeks = [];
  let from = `${month}-01`;
  while (from.startsWith(month)) {
    const weekday = (new Date(`${from}T12:00:00Z`).getUTCDay() + 6) % 7;
    let to = addDays(from, 6 - weekday);
    while (!to.startsWith(month)) to = addDays(to, -1);
    weeks.push({ from, to });
    from = addDays(to, 1);
  }
  return weeks;
}

/** What is due in a month, week by week, and what came in. */
function Month() {
  const today = dayOf(useNow());
  const [params] = useSearchParams();
  const asked = params.get("month") ?? "";
  const month = /^20\d{2}-(0[1-9]|1[0-2])$/.test(asked) ? asked : today.slice(0, 7);
  const owed = useOwed();
  const weeks = weeksOf(month);
  const end = weeks.at(-1)?.to ?? "";
  const payments = usePayments({ receivedFrom: `${month}-01`, receivedTo: end });
  const invoices = owed.data?.invoices ?? [];
  return (
    <>
      <nav className="actions" aria-label="Which month">
        <Link className="button quiet" to={`/billing/month?month=${moved(month, -1)}`}>
          <Glyph>Earlier</Glyph>
        </Link>
        {month !== today.slice(0, 7) && (
          <Link className="button quiet" to="/billing/month">
            <Glyph>This month</Glyph>
          </Link>
        )}
        <Link className="button quiet" to={`/billing/month?month=${moved(month, 1)}`}>
          <Glyph>Later</Glyph>
        </Link>
      </nav>
      <h2>{monthName(month)}</h2>
      <Reading query={owed} what="Invoices">
        {owed.data?.more && <p className="old">Not all invoices are shown.</p>}
        <InvoiceRows
          title={`Due before ${monthName(month)}`}
          invoices={invoices.filter(({ dueOn }) => dueOn < `${month}-01`)}
          today={today}
        />
        {weeks.map(({ from, to }) => (
          <InvoiceRows
            key={from}
            title={`Due ${dayFull(from, today)}${from === to ? "" : ` to ${dayFull(to, today)}`}`}
            invoices={invoices.filter(({ dueOn }) => dueOn >= from && dueOn <= to)}
            today={today}
            empty="Nothing due."
          />
        ))}
      </Reading>
      {payments.isEnabled && (
        <Reading query={payments} what="Payments">
          {payments.data?.more && <OnlyNewest />}
          <PaymentRows
            title={`Received, ${monthName(month)}`}
            payments={payments.data?.payments ?? []}
            today={today}
          />
        </Reading>
      )}
    </>
  );
}

function AllInvoices() {
  const { client } = useInstall().session;
  const today = dayOf(useNow());
  const { params, q, set, box } = useAsked();
  const asked = params.get("status") ?? "";
  const status = asked in STATUS ? (asked as Invoice["status"]) : undefined;
  const pages = usePages({
    queryKey: ["invoices", "all", status ?? "", q],
    // The server refuses an order made from money somebody isn't shown.
    sorts: [
      ...["invoiceNumber", "customerName", "invoicedOn", "dueOn"],
      ...(useHolds()("rates:read") ? ["balance"] : []),
    ],
    usual: "-invoicedOn",
    read: (paging, options) =>
      client.invoices.list(
        {
          ...(status ? { status } : {}),
          ...(q ? { q } : {}),
          ...paging,
        },
        options,
      ),
  });
  const maySeeLoads = useCan()("loads.list");
  const priced = pages.rows.some(({ total }) => total !== undefined);
  const columns: Column<Invoice>[] = [
    {
      name: "Invoice",
      sort: "invoiceNumber",
      cell: ({ id, invoiceNumber }) => <Link to={`/billing/invoices/${id}`}>{invoiceNumber}</Link>,
    },
    { name: "Customer", sort: "customerName", cell: ({ billTo }) => billTo.name },
    {
      name: "Load",
      cell: ({ loads }) =>
        listed(
          loads.map(({ id, loadNumber }) =>
            maySeeLoads ? (
              <Link key={id} to={`/loads/${id}`}>
                {loadNumber}
              </Link>
            ) : (
              loadNumber
            ),
          ),
        ),
    },
    { name: "Date", sort: "invoicedOn", cell: ({ invoicedOn }) => dayFull(invoicedOn, today) },
    { name: "Due", sort: "dueOn", cell: ({ dueOn }) => dayFull(dueOn, today) },
    {
      name: "Sent",
      cell: (invoice) =>
        invoice.lastSentAt ? dayFull(dayOf(invoice.lastSentAt), today) : isOwed(invoice) && "Not sent",
    },
    {
      name: "Status",
      cell: (invoice) => <Say {...standing(invoice, today)} />,
    },
    ...(priced
      ? [
          { name: "Total", amount: true, cell: ({ total }: Invoice) => total !== undefined && money(total) },
          {
            name: "Balance",
            sort: "balance",
            amount: true,
            cell: (invoice: Invoice) =>
              invoice.balance !== undefined && money(isOwed(invoice) ? invoice.balance : 0),
          },
        ]
      : []),
  ];
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={64} placeholder="Invoice number" {...box} />
        </label>
        <label className="field">
          Status
          <select value={status ?? ""} onChange={(e) => set("status", e.target.value)}>
            <option value="">Any</option>
            {Object.entries(STATUS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </search>
      <Paged list={pages} what="Invoices">
        <Table
          title="Invoices"
          columns={columns}
          rows={pages.rows}
          sorting={pages.sorting}
          empty="No invoices found."
        />
      </Paged>
    </>
  );
}

const SINCE = 90;
const WHOLE_DAY = /^20\d{2}-\d{2}-\d{2}$/;

function Payments() {
  const today = dayOf(useNow());
  const { params, q, set, box } = useAsked();
  const asked = params.get("since") ?? "";
  const since = WHOLE_DAY.test(asked) ? asked : addDays(today, -SINCE);
  // A year typed digit by digit is in the first century for a while.
  const [typed, setTyped] = useState(since);
  const payments = usePayments({ receivedFrom: since, ...(q ? { q } : {}) });
  const received = payments.data?.payments ?? [];
  const list = usePiece(received);
  const columns: Column<Payment>[] = [
    { name: "Received", cell: ({ receivedOn }) => dayFull(receivedOn, today) },
    {
      name: "Customer",
      head: true,
      cell: ({ id, customerName, voided }) => (
        <>
          <Link to={`/billing/payments/${id}`}>{customerName}</Link>
          {voided && <Flag>Void</Flag>}
        </>
      ),
    },
    { name: "Method", cell: ({ method }) => METHODS[method] },
    { name: "Reference", cell: ({ reference }) => reference },
    {
      name: "On account",
      amount: true,
      cell: ({ unapplied, voided }) => !voided && unapplied > 0 && money(unapplied),
    },
    { name: "Amount", amount: true, cell: ({ amount }) => money(amount) },
  ];
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={100} placeholder="Check number, reference or notes" {...box} />
        </label>
        <label className="field">
          Received from
          <input
            type="date"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              if (!e.target.value || WHOLE_DAY.test(e.target.value)) set("since", e.target.value);
            }}
          />
        </label>
      </search>
      <Reading query={payments} what="Payments">
        {payments.data?.more && <OnlyNewest />}
        <Table title="Payments" columns={columns} rows={list.rows} empty="No payments found.">
          {received.length > 1 && !payments.data?.more && (
            <p className="muted">
              Total:{" "}
              {money(
                received.reduce((sum, { amount, voided }) => sum + (voided ? 0 : cents(amount)), 0) / 100,
              )}
            </p>
          )}
        </Table>
        <Pager list={list} what="payments" />
      </Reading>
    </>
  );
}

export function BillingSection() {
  const may = useCan();
  const holds = useHolds();
  return (
    <Routes>
      <Route index element={<Views view="today" />} />
      {may("invoices.list") && (
        <>
          <Route path="month" element={<Views view="month" />} />
          <Route path="all" element={<Views view="all" />} />
          <Route path="invoices/:id" element={<InvoicePage />} />
          <Route path="invoices" element={<Navigate to="/billing/all" replace />} />
        </>
      )}
      {may("invoices.create") && may("loads.list") && holds("rates:read") && (
        <Route path="invoices/new" element={<BillSeveral />} />
      )}
      {may("factors.list") && (
        <>
          <Route path="factoring" element={<Views view="factoring" />} />
          <Route path="factoring/:id" element={<SchedulePage />} />
          <Route path="factoring/factors/:id" element={<FactorPage />} />
          <Route path="factoring/factors" element={<Navigate to="/billing/factoring" replace />} />
          {may("factors.create") && <Route path="factoring/factors/new" element={<FactorForm />} />}
          {may("factors.update") && <Route path="factoring/factors/:id/edit" element={<EditFactor />} />}
        </>
      )}
      {may("carrierStatements.list") && (
        <>
          <Route path="carrier" element={<Views view="carrier" />} />
          <Route path="carrier/loads" element={<Views view="carrierLoads" />} />
          <Route path="carrier/:id" element={<CarrierPage />} />
          {may("carrierStatements.create") && <Route path="carrier/new" element={<NewCarrierStatement />} />}
          {may("carrierStatements.update") && (
            <Route path="carrier/:id/edit" element={<EditCarrierStatement />} />
          )}
        </>
      )}
      {may("payments.list") && (
        <>
          <Route path="payments" element={<Views view="payments" />} />
          <Route path="payments/:id" element={<PaymentPage />} />
        </>
      )}
      {may("payments.create") && <Route path="payments/new" element={<PaymentForm />} />}
      {may("payments.apply") && <Route path="payments/:id/use" element={<UseCredit />} />}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
