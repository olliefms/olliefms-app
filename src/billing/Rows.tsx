import { Link } from "react-router";
import { money } from "../loads/model.js";
import { dayFull } from "../time.js";
import { type Invoice, invoiceSays, isOwed, METHODS, type Payment } from "./model.js";

/** A group of invoices under one heading, with what they still come to. */
export function InvoiceRows(props: {
  title: string;
  invoices: Invoice[];
  today: string;
  empty?: string;
  note?: string;
}) {
  const { title, invoices, today, empty, note } = props;
  if (!invoices.length && !empty) return null;
  // A void invoice keeps its balance on record, and nobody owes it.
  const owed = invoices.filter((invoice) => isOwed(invoice) && invoice.balance !== undefined);
  return (
    <section className="card list loads">
      <div className="split">
        <h2>
          {title}
          {invoices.length > 0 && ` (${invoices.length})`}
        </h2>
        {owed.length > 0 && (
          <span className="muted">
            {money(owed.reduce((sum, { balance }) => sum + (balance ?? 0), 0))} owed
          </span>
        )}
      </div>
      {note && <p className="muted">{note}</p>}
      {!invoices.length && <p className="muted">{empty}</p>}
      <ul>
        {invoices.map((invoice) => {
          const { title: says, tone } = invoiceSays(invoice, today);
          return (
            <li key={invoice.id} className="load">
              <span>
                <Link to={`/billing/invoices/${invoice.id}`}>
                  <strong>{invoice.invoiceNumber}</strong>
                </Link>
                <span className="muted">{invoice.billTo.name}</span>
              </span>
              <span className={`say tone-${tone}`}>{says}</span>
              <span className="muted">{isOwed(invoice) && !invoice.lastSentAt && "Not sent"}</span>
              <span className="amount">
                {isOwed(invoice)
                  ? invoice.balance !== undefined && money(invoice.balance)
                  : invoice.total !== undefined && money(invoice.total)}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function PaymentRows(props: {
  title: string;
  payments: Payment[];
  today: string;
  /** Shows what is left on account of each, not the whole of it. */
  left?: boolean;
  empty?: string;
}) {
  const { title, payments, today, left = false, empty } = props;
  if (!payments.length && !empty) return null;
  const of = (payment: Payment) => (left ? payment.unapplied : payment.voided ? 0 : payment.amount);
  return (
    <section className="card list loads">
      <div className="split">
        <h2>
          {title}
          {payments.length > 0 && ` (${payments.length})`}
        </h2>
        {payments.length > 0 && (
          <span className="muted">{money(payments.reduce((sum, payment) => sum + of(payment), 0))}</span>
        )}
      </div>
      {!payments.length && <p className="muted">{empty}</p>}
      <ul>
        {payments.map((payment) => (
          <li key={payment.id} className="load">
            <span>
              <Link to={`/billing/payments/${payment.id}`}>
                <strong>{payment.customerName}</strong>
              </Link>
              <span className="muted">
                {METHODS[payment.method]}
                {payment.reference && ` ${payment.reference}`}
              </span>
            </span>
            <span className="muted">{dayFull(payment.receivedOn, today)}</span>
            <span className="muted">
              {payment.voided
                ? "Void"
                : !left && payment.unapplied > 0 && `${money(payment.unapplied)} on account`}
            </span>
            <span className="amount">{money(left ? payment.unapplied : payment.amount)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
