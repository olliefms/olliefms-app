import { Link, NavLink, useParams } from "react-router";
import { useInstall, useTitle } from "../app.js";
import { CATEGORIES } from "../expenses/model.js";
import { useFleetClock, useNames } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { dayFull, when } from "../time.js";
import { useAsked } from "../ui/asked.js";
import { NamedDocuments } from "../ui/Documents.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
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

const SHOWS = { open: "Bills", vendors: "Vendors", payments: "Payments" };

/** Bills, who they are from, and what was paid. */
export function Bills({ show }: { show: keyof typeof SHOWS }) {
  const writes = useWritesBooks();
  return (
    <>
      <div className="top">
        <nav className="views" aria-label="Bills, vendors or payments">
          <NavLink to="/accounting/bills" end>
            {SHOWS.open}
          </NavLink>
          <NavLink to="/accounting/bills/vendors">{SHOWS.vendors}</NavLink>
          <NavLink to="/accounting/bills/payments">{SHOWS.payments}</NavLink>
        </nav>
        {writes && (
          <div className="actions">
            {show === "vendors" ? (
              <Opens main sheet={(close) => <VendorForm close={close} />}>
                Add a vendor
              </Opens>
            ) : (
              <>
                <Link className="button" to="/accounting/bills/new">
                  <Glyph>Enter a bill</Glyph>
                </Link>
                <Link className="button quiet" to="/accounting/bills/pay">
                  <Glyph>Record a payment</Glyph>
                </Link>
              </>
            )}
          </div>
        )}
      </div>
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
function ToPay({ q }: { q: string }) {
  const query = useOpenBills();
  const words = q.toLowerCase();
  const bills = (query.data?.items ?? []).filter(({ vendorName, billNumber }) =>
    `${vendorName} ${billNumber}`.toLowerCase().includes(words),
  );
  return (
    <Reading query={query} what="Bills">
      {query.data?.more && <Some what="bills" />}
      <BillRows
        title={bills.length ? `To pay: ${money(add(bills.map(({ balance }) => balance)))}` : "To pay"}
        bills={bills}
        empty={q ? "No bill to pay matches." : "Every bill is paid."}
      />
    </Reading>
  );
}
function Every({ q, which }: { q: string; which: string }) {
  const query = useBills({
    ...(q ? { q } : {}),
    ...(which === "all" ? {} : { status: which as Bill["status"] }),
  });
  return (
    <Reading query={query} what="Bills">
      {query.data?.more && <Some what="bills" />}
      <BillRows title="Bills" bills={query.data?.items ?? []} empty="There are no such bills." />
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
          <h1>{title}</h1>
          <p className="muted">
            Dated {dayFull(bill.billedOn, today)}, due {dayFull(bill.dueOn, today)}.{" "}
            <Link to={`/accounting/bills/vendors/${bill.vendorId}`}>See the vendor</Link>
          </p>
        </div>
        {writes && bill.status !== "void" && (
          <div className="actions">
            {owed && (
              <Link className="button" to={`/accounting/bills/pay?bill=${bill.id}`}>
                <Glyph>Record a payment</Glyph>
              </Link>
            )}
            <Link className="button quiet" to={`/accounting/bills/${bill.id}/edit`}>
              <Glyph>Change</Glyph>
            </Link>
            {!bill.payments.length && (
              <Opens
                sheet={(close) => (
                  <ReasonSheet
                    title={`Void bill ${bill.billNumber}`}
                    submit="Void the bill"
                    words="For a bill entered twice or by mistake. It stops counting from today, and its expenses may go on another bill. It can't be brought back."
                    done="The bill is void."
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
        <h2>What it is for</h2>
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
              <dt>Still owed</dt>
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

function VendorList() {
  const { params, q, set, box } = useAsked();
  const archived = params.get("archived") === "true";
  const query = useVendors(q, archived ? "true" : "false");
  const vendors = [...(query.data?.items ?? [])].sort((a, b) => a.name.localeCompare(b.name));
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
        <section className="card list" aria-label="Vendors">
          <h2>Vendors</h2>
          {vendors.length ? (
            <ul>
              {vendors.map(({ id, name, phone, form1099, w9ReceivedOn }) => (
                <li key={id}>
                  <h3>
                    <Link to={`/accounting/bills/vendors/${id}`}>{name}</Link>
                  </h3>
                  {phone && <p className="muted">{phone}</p>}
                  {form1099 && !w9ReceivedOn && <p className="say tone-watch">No W-9 on record</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              {q || archived ? "There are no such vendors." : "There are no vendors yet."}
            </p>
          )}
        </section>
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
    ["Your account number", vendor.accountNumber],
    ["Bills are due after", `${vendor.termsDays} days`],
    ["Usually for", vendor.defaultAccountId && accounts.get(vendor.defaultAccountId)],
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
          <h1>{vendor.name}</h1>
          {bills.data && !bills.data.more && (
            <p className="muted">{owed ? `You owe ${money(owed)}` : "Nothing is owed"}</p>
          )}
        </div>
        {writes && (
          <div className="actions">
            {!vendor.archived && (
              <Link className="button" to={`/accounting/bills/new?${named}`}>
                <Glyph>Enter a bill</Glyph>
              </Link>
            )}
            {owed > 0 && (
              <Link className="button quiet" to={`/accounting/bills/pay?${named}`}>
                <Glyph>Record a payment</Glyph>
              </Link>
            )}
            <Opens sheet={(close) => <ChangeVendor id={vendor.id} close={close} />}>Change</Opens>
            <Opens
              sheet={(close) => (
                <Sure
                  title={vendor.archived ? `Use ${vendor.name} again` : `Archive ${vendor.name}`}
                  submit={vendor.archived ? "Use it again" : "Archive"}
                  dismiss="Cancel"
                  words={
                    vendor.archived
                      ? "New bills can be entered for it again."
                      : "It takes no new bills. What there is stays, and you can bring it back."
                  }
                  done={vendor.archived ? `${vendor.name} is in use again.` : `${vendor.name} is archived.`}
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
              {vendor.archived ? "Use it again" : "Archive"}
            </Opens>
          </div>
        )}
      </header>
      {vendor.archived && <p className="old">This vendor is archived.</p>}
      <div className="today even">
        <div>
          <section className="card">
            <h2>About them</h2>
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
                    <a href={`tel:${vendor.phone}`}>{vendor.phone}</a>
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
                <h3>Where payments go</h3>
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
                {payments.data.more && <p className="old">These are the latest of their payments.</p>}
                <PaymentRows payments={payments.data.items} vendor={false} />
              </>
            )}
          </Reading>
        </div>
      </div>
    </>
  );
}

function PaymentList() {
  const query = useBillPayments();
  return (
    <Reading query={query} what="Payments">
      {query.data?.more && <p className="old">These are the latest. A vendor's page has more of its own.</p>}
      <PaymentRows payments={query.data?.items ?? []} />
    </Reading>
  );
}
function PaymentRows({ payments, vendor = true }: { payments: BillPayment[]; vendor?: boolean }) {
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
                    {vendor ? payment.vendorName : PAID_BY[payment.method]}, {dayFull(payment.paidOn, today)}
                  </Link>
                </h3>
                <span className="amount">{money(payment.amount)}</span>
              </div>
              {payment.voided && <p className="say tone-quiet">Void</p>}
              <p className="muted">
                {vendor && `${PAID_BY[payment.method]}. `}
                {payment.reference && `${payment.reference}. `}
                For {payment.applications.map(({ billNumber }) => billNumber).join(", ")}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Nothing is recorded as paid yet.</p>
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
          <h1>{title}</h1>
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
                  title="Void this payment"
                  submit="Void the payment"
                  words="For a check that was never cashed or a payment entered twice. Its bills are owed again from today."
                  done="The payment is void, and its bills are owed again."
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
        <h2>What it paid</h2>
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
