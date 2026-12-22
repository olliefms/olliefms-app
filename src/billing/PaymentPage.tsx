import { OllieApiError } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { NotFound, useInstall, useOnline, useTitle } from "../app.js";
import { money } from "../loads/model.js";
import { dayFull, dayOf, when } from "../time.js";
import { useCan } from "../trips/queries.js";
import { Reading } from "../ui/Reading.js";
import { useSheets } from "../ui/Sheets.js";
import { Void } from "./Actions.js";
import { LOWERINGS, METHODS, type Payment, REASONS } from "./model.js";
import { PaymentForm } from "./PaymentForm.js";

function usePayment(id: string, fresh = false) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["payments", "one", id],
    refetchOnMount: fresh ? "always" : true,
    queryFn: () => client.payments.get(id),
  });
}

export function PaymentPage() {
  const { id = "" } = useParams();
  const query = usePayment(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/billing/payments">Payments</Link>
      </p>
      <Reading query={query} what="Payment">
        {query.data && <Detail payment={query.data} />}
      </Reading>
    </>
  );
}

/** What is left on account of a payment, to be put against more invoices. */
export function UseCredit() {
  const { id = "" } = useParams();
  const query = usePayment(id, true);
  return (
    <Reading query={query} what="Payment">
      {query.data && query.isFetchedAfterMount && <PaymentForm key={id} payment={query.data} />}
    </Reading>
  );
}

function Detail({ payment }: { payment: Payment }) {
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const show = useSheets();
  const today = dayOf(Date.now());
  const applications = payment.applications.filter((entry) => !entry.reversed);
  const adjustments = payment.adjustments.filter((entry) => !entry.reversed);
  const refunds = payment.refunds.filter((entry) => !entry.reversed);
  const title = `${money(payment.amount)} from ${payment.customerName}`;
  useTitle(title);
  return (
    <>
      <header className="top">
        <div>
          <p className="muted">
            {METHODS[payment.method]}
            {payment.reference && ` ${payment.reference}`}, {dayFull(payment.receivedOn, today)}
          </p>
          <h1>{title}</h1>
        </div>
        <div className="actions">
          {payment.unapplied > 0 && may("payments.apply") && (
            <Link className="button" to={`/billing/payments/${payment.id}/use`}>
              Use what is left
            </Link>
          )}
          {!payment.voided && may("payments.void") && (
            <button
              type="button"
              className="button quiet"
              disabled={!online}
              onClick={() =>
                show((close) => (
                  <Void
                    what={`the payment of ${money(payment.amount)}`}
                    more="For a check that bounced or a payment entered twice. What it paid is owed again."
                    change={(reason, idempotencyKey) =>
                      client.payments.void(payment.id, { reason }, { idempotencyKey })
                    }
                    close={close}
                  />
                ))
              }
            >
              Void
            </button>
          )}
        </div>
      </header>
      {payment.voided && (
        <p className="old">
          Voided {when(payment.voided.at)}. {payment.voided.reason}
        </p>
      )}
      <section className="card">
        <h2>What it paid</h2>
        <dl className="facts">
          {applications.map((entry) => (
            <div key={entry.id}>
              <dt>
                <Link to={`/billing/invoices/${entry.invoiceId}`}>{entry.invoiceNumber}</Link>
              </dt>
              <dd>{money(entry.amount)}</dd>
            </div>
          ))}
          {refunds.map((entry) => (
            <div key={entry.id}>
              <dt>Paid back {dayFull(entry.refundedOn, today)}</dt>
              <dd>{money(entry.amount)}</dd>
            </div>
          ))}
          {!payment.voided && (
            <div className="total">
              <dt>Left on account</dt>
              <dd>{money(payment.unapplied)}</dd>
            </div>
          )}
        </dl>
        {adjustments.map((entry) => (
          <p key={entry.id} className="muted">
            {money(entry.amount)} of {entry.invoiceNumber} won't be paid. {LOWERINGS[entry.kind]},{" "}
            {REASONS[entry.reason].toLowerCase()}. {entry.note}
          </p>
        ))}
        {payment.notes && <p className="notes">{payment.notes}</p>}
      </section>
    </>
  );
}
