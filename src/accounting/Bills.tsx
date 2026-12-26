import { Link, useParams } from "react-router";
import { useInstall, useTitle } from "../app.js";
import { CATEGORIES } from "../expenses/model.js";
import { useFleetClock, useNames } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { dayFull, when } from "../time.js";
import { useAsked } from "../ui/asked.js";
import { NamedDocuments } from "../ui/Documents.js";
import { Glyph } from "../ui/Glyph.js";
import { Pager, usePiece } from "../ui/Pages.js";
import { dial } from "../ui/phone.js";
import { Reading } from "../ui/Reading.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { type Column, Say, Table } from "../ui/Table.js";
import { add, type Bill, type BillPayment, BOXES, billSays, PAID_BY, type Vendor } from "./model.js";
import { ReasonSheet, RecordPage, Some } from "./parts.js";
import {
  READS,
  useAccountNames,
  useBill,
  useBillPayment,
  useBillPayments,
  useBills,
  useOpenBills,
  useVendor,
  useVendors,
  useWritesBooks,
} from "./queries.js";
import { ChangeVendor, VendorForm } from "./VendorForms.js";

const SHOWS = { open: "Bills", vendors: "Vendors", payments: "Bill payments" };

/** Bills, who they are from, and what was paid. */
export function Bills({ show }: { show: keyof typeof SHOWS }) {
  const writes = useWritesBooks();
  useTitle(SHOWS[show]);
  return (
    <>
      <header className="top">
        <h1>{SHOWS[show]}</h1>
        {writes && (
          <div className="actions">
            {show === "vendors" ? (
              <Opens main sheet={(close) => <VendorForm close={close} />}>
                Add vendor
              </Opens>
            ) : (
              <>
                <Link className="button" to="/accounting/bills/new">
                  <Glyph>New bill</Glyph>
                </Link>
                <Link className="button quiet" to="/accounting/bills/pay">
                  <Glyph>Record payment</Glyph>
                </Link>
              </>
            )}
          </div>
        )}
      </header>
      {show === "open" ? <BillList /> : show === "vendors" ? <VendorList /> : <PaymentList />}
    </>
  );
}

const WHICH = { open: "To pay", all: "All", paid: "Paid", void: "Void" };
function BillList() {
  const { params, q, set, box } = useAsked();
  const asked = params.get("status") ?? "";
  const which = asked in WHICH ? asked : "open";
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={100} placeholder="Vendor or bill number" {...box} />
        </label>
        <label className="field">
          Show
          <select
            value={which}
            onChange={(e) => set("status", e.target.value === "open" ? "" : e.target.value)}
          >
            {Object.entries(WHICH).map(([key, words]) => (
              <option key={key} value={key}>
                {words}
              </option>
            ))}
          </select>
        </label>
      </search>
      {which === "open" ? <ToPay q={q} /> : <Every q={q} which={which} />}
    </>
  );
}
const billColumns = (today: string): Column<Bill>[] => [
  { name: "Vendor", cell: ({ vendorName }) => vendorName },
  {
    name: "Bill",
    head: true,
    cell: ({ id, billNumber }) => <Link to={`/accounting/bills/${id}`}>{billNumber}</Link>,
  },
  { name: "Date", cell: ({ billedOn }) => dayFull(billedOn, today) },
  { name: "Due", cell: ({ dueOn }) => dayFull(dueOn, today) },
  { name: "Memo", cell: ({ memo }) => memo },
  {
    name: "Status",
    cell: (bill) => {
      const { title, tone } = billSays(
        { ...bill, status: bill.status === "partial" ? "open" : bill.status },
        today,
      );
      return (
        <Say title={tone === "bad" || tone === "watch" ? title : BILL_STATUS[bill.status]} tone={tone} />
      );
    },
  },
  { name: "Total", amount: true, cell: ({ total }) => money(total) },
  { name: "Balance", amount: true, cell: ({ status, balance }) => money(status === "void" ? 0 : balance) },
];
const BILL_STATUS: Record<Bill["status"], string> = {
  open: "Open",
  partial: "Partly paid",
  paid: "Paid",
  void: "Void",
};
function ToPay({ q }: { q: string }) {
  const { today } = useFleetClock();
  const query = useOpenBills();
  const words = q.toLowerCase();
  const bills = (query.data?.items ?? []).filter(({ vendorName, billNumber }) =>
    `${vendorName} ${billNumber}`.toLowerCase().includes(words),
  );
  const list = usePiece(bills);
  return (
    <Reading query={query} what="Bills">
      {query.data?.more && <Some what="bills" />}
      <Table
        title="To pay"
        columns={billColumns(today)}
        rows={list.rows}
        empty={q ? "No bills found." : "No open bills."}
      >
        {bills.length > 0 && !query.data?.more && (
          <p className="muted">Total to pay: {money(add(bills.map(({ balance }) => balance)))}</p>
        )}
      </Table>
      <Pager list={list} what="bills" />
    </Reading>
  );
}
function Every({ q, which }: { q: string; which: string }) {
  const { today } = useFleetClock();
  const query = useBills({
    ...(q ? { q } : {}),
    ...(which === "all" ? {} : { status: which as Bill["status"] }),
  });
  const list = usePiece(query.data?.items ?? []);
  return (
    <Reading query={query} what="Bills">
      {query.data?.more && <Some what="bills" />}
      <Table title="Bills" columns={billColumns(today)} rows={list.rows} empty="No bills found." />
      <Pager list={list} what="bills" />
    </Reading>
  );
}

export function BillRows(props: { title: string; bills: Bill[]; empty: string; vendor?: boolean }) {
  const { title, bills, empty, vendor = true } = props;
  const { today } = useFleetClock();
  return (
    <section className="card list" aria-label={title}>
      <h2>{title}</h2>
      {bills.length ? (
        <ul>
          {bills.map((bill) => {
            const { title: standing, tone } = billSays(bill, today);
            return (
              <li key={bill.id}>
                <div className="split">
                  <h3>
                    <Link to={`/accounting/bills/${bill.id}`}>
                      {vendor ? `${bill.vendorName}, ${bill.billNumber}` : `Bill ${bill.billNumber}`}
                    </Link>
                  </h3>
                  <span className="amount">{money(bill.total)}</span>
                </div>
                <p className={`say tone-${tone}`}>{standing}</p>
                <p className="muted">
                  Dated {dayFull(bill.billedOn, today)}
                  {bill.memo && `. ${bill.memo}`}
                </p>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted">{empty}</p>
      )}
    </section>
  );
}

export function BillPage() {
  const { id = "" } = useParams();
  return (
    <RecordPage back={{ to: "/accounting/bills", words: "Bills" }} query={useBill(id)} what="Bill">
      {(bill) => <BillDetail bill={bill} />}
    </RecordPage>
  );
}
function BillDetail({ bill }: { bill: Bill }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const accounts = useAccountNames();
  const names = useNames();
  const writes = useWritesBooks();
  const { title: standing, tone } = billSays(bill, today);
  const title = `Bill ${bill.billNumber} from ${bill.vendorName}`;
  useTitle(title);
  const owed = bill.status === "open" || bill.status === "partial";
  return (
    <>
      <header className="top">
        <div>
          <p className={`say tone-${tone}`}>{standing}</p>
          <h1 className="record">{title}</h1>
          <p className="muted">
            Dated {dayFull(bill.billedOn, today)}, due {dayFull(bill.dueOn, today)}.{" "}
            <Link to={`/accounting/bills/vendors/${bill.vendorId}`}>View vendor</Link>
          </p>
        </div>
        {writes && bill.status !== "void" && (
          <div className="actions">
            {owed && (
              <Link className="button" to={`/accounting/bills/pay?bill=${bill.id}`}>
                <Glyph>Record payment</Glyph>
              </Link>
            )}
            <Link className="button quiet" to={`/accounting/bills/${bill.id}/edit`}>
              <Glyph>Edit</Glyph>
            </Link>
            {!bill.payments.length && (
              <Opens
                sheet={(close) => (
                  <ReasonSheet
                    title={`Void bill ${bill.billNumber}`}
                    submit="Void bill"
                    words="It stops counting as of today. Its expenses can go on another bill. This can't be undone."
                    done="Bill voided."
                    change={(reason, idempotencyKey) =>
                      client.accounting.voidBill(bill.id, { reason }, { idempotencyKey })
                    }
                    close={close}
                  />
                )}
              >
                Void
              </Opens>
            )}
          </div>
        )}
      </header>
      {bill.voided && (
        <p className="old">
          Voided {when(bill.voided.at)}. {bill.voided.reason}
        </p>
      )}
      <section className="card">
        <h2>Costs</h2>
        <dl className="facts">
          {bill.lines.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a bill's lines have no names and are replaced together
            <div key={i}>
              <dt>
                {line.expense ? (
                  <Link to={`/expenses/${line.expense.id}`}>{CATEGORIES[line.expense.category]} expense</Link>
                ) : (
                  (accounts.get(line.accountId ?? "") ?? "An account")
                )}
                {line.description && `, ${line.description}`}
                {line.truckId && `, ${names.get(line.truckId) ?? "one truck"}`}
              </dt>
              <dd>{money(line.amount)}</dd>
            </div>
          ))}
          <div className="total">
            <dt>Total</dt>
            <dd>{money(bill.total)}</dd>
          </div>
          {bill.payments.map((payment) => (
            <div key={payment.paymentId}>
              <dt>
                <Link to={`/accounting/bills/payments/${payment.paymentId}`}>
                  {payment.method === "vendor_credit" ? "Credit" : "Paid"} {dayFull(payment.paidOn, today)}
                </Link>
              </dt>
              <dd>{money(-payment.amount)}</dd>
            </div>
          ))}
          {bill.payments.length > 0 && (
            <div className="total">
              <dt>Balance</dt>
              <dd>{money(bill.balance)}</dd>
            </div>
          )}
        </dl>
        {bill.memo && <p className="notes">{bill.memo}</p>}
      </section>
      {bill.documentId && <NamedDocuments ids={[bill.documentId]} />}
    </>
  );
}

const vendorColumns: Column<Vendor>[] = [
  { name: "Vendor", cell: ({ id, name }) => <Link to={`/accounting/bills/vendors/${id}`}>{name}</Link> },
  { name: "Phone", cell: ({ phone }) => phone && <a href={dial(phone)}>{phone}</a> },
  { name: "Email", cell: ({ email }) => email && <a href={`mailto:${email}`}>{email}</a> },
  { name: "Account no.", cell: ({ accountNumber }) => accountNumber },
  {
    name: "Terms",
    cell: ({ termsDays }) => (termsDays === null ? null : termsDays ? `Net ${termsDays}` : "Due on receipt"),
  },
  { name: "1099", cell: ({ form1099 }) => form1099 && BOXES[form1099] },
  {
    name: "W-9",
    cell: ({ form1099, w9ReceivedOn }) =>
      w9ReceivedOn ? "On file" : form1099 && <Say title="Missing" tone="watch" />,
  },
];

function VendorList() {
  const { params, q, set, box } = useAsked();
  const archived = params.get("archived") === "true";
  const query = useVendors(q, archived ? "true" : "false");
  const vendors = [...(query.data?.items ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const list = usePiece(vendors);
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={100} placeholder="Name" {...box} />
        </label>
        <label className="field">
          Show
          <select
            value={String(archived)}
            onChange={(e) => set("archived", e.target.value === "true" ? "true" : "")}
          >
            <option value="false">In use</option>
            <option value="true">Archived</option>
          </select>
        </label>
      </search>
      <Reading query={query} what="Vendors">
        {query.data?.more && <Some what="vendors" />}
        <Table
          title="Vendors"
          columns={vendorColumns}
          rows={list.rows}
          empty={q || archived ? "No vendors found." : "No vendors yet."}
        />
        <Pager list={list} what="vendors" />
      </Reading>
    </>
  );
}

export function VendorPage() {
  const { id = "" } = useParams();
  return (
    <RecordPage
      back={{ to: "/accounting/bills/vendors", words: "Vendors" }}
      query={useVendor(id)}
      what="Vendor"
    >
      {(vendor) => <VendorDetail vendor={vendor} />}
    </RecordPage>
  );
}
function VendorDetail({ vendor }: { vendor: Vendor }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const writes = useWritesBooks();
  const accounts = useAccountNames();
  const bills = useBills({ vendorId: vendor.id });
  const payments = useBillPayments(vendor.id);
  const owed = add((bills.data?.items ?? []).filter((b) => b.status !== "void").map((b) => b.balance));
  useTitle(vendor.name);
  const named = new URLSearchParams({ vendor: vendor.id, name: vendor.name });
  const facts: [string, string | null | undefined][] = [
    ["Account number", vendor.accountNumber],
    ["Terms", `${vendor.termsDays} days`],
    ["Default account", vendor.defaultAccountId && accounts.get(vendor.defaultAccountId)],
    ["Form 1099", vendor.form1099 && BOXES[vendor.form1099]],
    [
      "W-9",
      vendor.w9ReceivedOn ? `Received ${dayFull(vendor.w9ReceivedOn, today)}` : vendor.form1099 && "Missing",
    ],
  ];
  return (
    <>
      <header className="top">
        <div>
          <h1 className="record">{vendor.name}</h1>
          {bills.data && !bills.data.more && (
            <p className="muted">{owed ? `Balance: ${money(owed)}` : "No balance"}</p>
          )}
        </div>
        {writes && (
          <div className="actions">
            {!vendor.archived && (
              <Link className="button" to={`/accounting/bills/new?${named}`}>
                <Glyph>New bill</Glyph>
              </Link>
            )}
            {owed > 0 && (
              <Link className="button quiet" to={`/accounting/bills/pay?${named}`}>
                <Glyph>Record payment</Glyph>
              </Link>
            )}
            <Opens sheet={(close) => <ChangeVendor id={vendor.id} close={close} />}>Edit</Opens>
            <Opens
              sheet={(close) => (
                <Sure
                  title={vendor.archived ? `Restore ${vendor.name}` : `Archive ${vendor.name}`}
                  submit={vendor.archived ? "Restore" : "Archive"}
                  dismiss="Cancel"
                  words={
                    vendor.archived
                      ? "New bills can be entered again."
                      : "No new bills can be entered. You can restore it later."
                  }
                  done={vendor.archived ? `${vendor.name} restored.` : `${vendor.name} archived.`}
                  reads={READS}
                  change={(idempotencyKey) =>
                    client.accounting.updateVendor(
                      vendor.id,
                      { archived: !vendor.archived },
                      { idempotencyKey },
                    )
                  }
                  close={close}
                />
              )}
            >
              {vendor.archived ? "Restore" : "Archive"}
            </Opens>
          </div>
        )}
      </header>
      {vendor.archived && <p className="old">This vendor is archived.</p>}
      <div className="today even">
        <div>
          <section className="card">
            <h2>Details</h2>
            <dl className="facts">
              {facts.map(
                ([label, value]) =>
                  value && (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ),
              )}
              {vendor.phone && (
                <div>
                  <dt>Phone</dt>
                  <dd>
                    <a href={dial(vendor.phone)}>{vendor.phone}</a>
                  </dd>
                </div>
              )}
              {vendor.email && (
                <div>
                  <dt>Email</dt>
                  <dd>
                    <a href={`mailto:${vendor.email}`}>{vendor.email}</a>
                  </dd>
                </div>
              )}
            </dl>
            {vendor.remitTo && (
              <>
                <h3>Remit to</h3>
                <p className="notes">{vendor.remitTo}</p>
              </>
            )}
            {vendor.notes && <p className="notes">{vendor.notes}</p>}
          </section>
        </div>
        <div>
          <Reading query={bills} what="Bills">
            {bills.data?.more && <Some what="bills" />}
            <BillRows title="Bills" bills={bills.data?.items ?? []} empty="None yet." vendor={false} />
          </Reading>
          <Reading query={payments} what="Payments">
            {payments.data && payments.data.items.length > 0 && (
              <>
                {payments.data.more && <p className="old">Showing the latest payments.</p>}
                <PaymentRows payments={payments.data.items} />
              </>
            )}
          </Reading>
        </div>
      </div>
    </>
  );
}

const paidColumns = (today: string): Column<BillPayment>[] => [
  { name: "Date", cell: ({ paidOn }) => dayFull(paidOn, today) },
  {
    name: "Vendor",
    head: true,
    cell: ({ id, vendorName }) => <Link to={`/accounting/bills/payments/${id}`}>{vendorName}</Link>,
  },
  { name: "Method", cell: ({ method }) => PAID_BY[method] },
  { name: "Reference", cell: ({ reference }) => reference },
  { name: "Bills", cell: ({ applications }) => applications.map(({ billNumber }) => billNumber).join(", ") },
  { name: "Status", cell: ({ voided }) => voided && "Void" },
  { name: "Amount", amount: true, cell: ({ amount }) => money(amount) },
];

function PaymentList() {
  const { today } = useFleetClock();
  const query = useBillPayments();
  const list = usePiece(query.data?.items ?? []);
  return (
    <Reading query={query} what="Payments">
      {query.data?.more && <p className="old">Showing the latest. See a vendor for older ones.</p>}
      <Table title="Payments" columns={paidColumns(today)} rows={list.rows} empty="No payments yet." />
      <Pager list={list} what="payments" />
    </Reading>
  );
}
function PaymentRows({ payments }: { payments: BillPayment[] }) {
  const { today } = useFleetClock();
  return (
    <section className="card list" aria-label="Payments">
      <h2>Payments</h2>
      {payments.length ? (
        <ul>
          {payments.map((payment) => (
            <li key={payment.id}>
              <div className="split">
                <h3>
                  <Link to={`/accounting/bills/payments/${payment.id}`}>
                    {PAID_BY[payment.method]}, {dayFull(payment.paidOn, today)}
                  </Link>
                </h3>
                <span className="amount">{money(payment.amount)}</span>
              </div>
              {payment.voided && <p className="say tone-quiet">Void</p>}
              <p className="muted">
                {payment.reference && `${payment.reference}. `}
                For {payment.applications.map(({ billNumber }) => billNumber).join(", ")}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No payments yet.</p>
      )}
    </section>
  );
}

export function BillPaymentPage() {
  const { id = "" } = useParams();
  return (
    <RecordPage
      back={{ to: "/accounting/bills/payments", words: "Payments" }}
      query={useBillPayment(id)}
      what="Payment"
    >
      {(payment) => <PaymentDetail payment={payment} />}
    </RecordPage>
  );
}
function PaymentDetail({ payment }: { payment: BillPayment }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const writes = useWritesBooks();
  const accounts = useAccountNames();
  const title = `${money(payment.amount)} to ${payment.vendorName}`;
  useTitle(title);
  return (
    <>
      <header className="top">
        <div>
          <h1 className="record">{title}</h1>
          <p className="muted">
            {PAID_BY[payment.method]}
            {payment.reference && ` ${payment.reference}`}, {dayFull(payment.paidOn, today)},{" "}
            {payment.method === "vendor_credit" ? "off" : "from"}{" "}
            {payment.accountId ? (accounts.get(payment.accountId) ?? "an account") : "the usual bank account"}
          </p>
        </div>
        {writes && !payment.voided && (
          <div className="actions">
            <Opens
              sheet={(close) => (
                <ReasonSheet
                  title="Void payment"
                  submit="Void payment"
                  words="Its bills become owed again as of today."
                  done="Payment voided."
                  change={(reason, idempotencyKey) =>
                    client.accounting.voidBillPayment(payment.id, { reason }, { idempotencyKey })
                  }
                  close={close}
                />
              )}
            >
              Void
            </Opens>
          </div>
        )}
      </header>
      {payment.voided && (
        <p className="old">
          Voided {when(payment.voided.at)}. {payment.voided.reason}
        </p>
      )}
      <section className="card">
        <h2>Applied to</h2>
        <dl className="facts">
          {payment.applications.map(({ billId, billNumber, amount }) => (
            <div key={billId}>
              <dt>
                <Link to={`/accounting/bills/${billId}`}>Bill {billNumber}</Link>
              </dt>
              <dd>{money(amount)}</dd>
            </div>
          ))}
        </dl>
        {payment.notes && <p className="notes">{payment.notes}</p>}
      </section>
    </>
  );
}
