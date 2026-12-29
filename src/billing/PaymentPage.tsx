import { type Body, OllieApiError } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { NotFound, useInstall, useOnline, useTitle } from "../app.js";
import { money } from "../loads/model.js";
import { useHeld } from "../save.js";
import { dayFull, dayOf, when } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Refusal, Sheet } from "../ui/Sheet.js";
import { Opens, useSheets } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { Void } from "./Actions.js";
import { LOWERINGS, METHODS, type Payment, REASONS } from "./model.js";
import { PaymentForm } from "./PaymentForm.js";
import { BILLING_READS, useBillingSave } from "./queries.js";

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
            {payment.carrierStatementId && (
              <>
                , <Link to={`/billing/carrier/${payment.carrierStatementId}`}>carrier statement</Link>
              </>
            )}
          </p>
          <h1 className="record">{title}</h1>
        </div>
        <div className="actions">
          {payment.unapplied > 0 && may("payments.apply") && (
            <Link className="button" to={`/billing/payments/${payment.id}/use`}>
              <Glyph>Apply payment</Glyph>
            </Link>
          )}
          {payment.unapplied > 0 && may("payments.refund") && (
            <Opens sheet={(close) => <PayBack payment={payment} close={close} />}>Refund</Opens>
          )}
          {!payment.voided && may("payments.void") && (
            <button
              type="button"
              className="button quiet"
              disabled={!online}
              onClick={() =>
                show((close) =>
                  payment.carrierStatementId ? (
                    <Refusal title="This payment is part of a carrier statement" close={close}>
                      <p>
                        <Link to={`/billing/carrier/${payment.carrierStatementId}`}>Void the statement</Link>{" "}
                        instead.
                      </p>
                    </Refusal>
                  ) : refunds.length ? (
                    <Refusal title="This payment can't be voided yet" close={close}>
                      <p>Part of it was refunded. Undo the refund first.</p>
                    </Refusal>
                  ) : (
                    <Void
                      what={`the payment of ${money(payment.amount)}`}
                      more="Its invoices become owed again."
                      change={(reason, idempotencyKey) =>
                        client.payments.void(payment.id, { reason }, { idempotencyKey })
                      }
                      close={close}
                    />
                  ),
                )
              }
            >
              <Glyph>Void</Glyph>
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
        <h2>Applied to</h2>
        <dl className="facts">
          {applications.map((entry) => (
            <div key={entry.id}>
              <dt>
                <Link to={`/billing/invoices/${entry.invoiceId}`}>{entry.invoiceNumber}</Link>
              </dt>
              <dd>
                {money(entry.amount)}
                {!payment.voided && may("payments.unapply") && (
                  <Opens
                    about={`from ${entry.invoiceNumber}`}
                    sheet={(close) => (
                      <Void
                        title={`Unapply ${money(entry.amount)} from ${entry.invoiceNumber}`}
                        submit="Unapply"
                        more="The amount becomes unapplied and the invoice is owed again."
                        change={(reason, idempotencyKey) =>
                          client.payments.unapply(payment.id, entry.id, { reason }, { idempotencyKey })
                        }
                        close={close}
                      />
                    )}
                  >
                    Unapply
                  </Opens>
                )}
              </dd>
            </div>
          ))}
          {refunds.map((entry) => (
            <div key={entry.id}>
              <dt>
                Refunded {dayFull(entry.refundedOn, today)}
                {entry.reference && `, ${entry.reference}`}
                {entry.note && `. ${entry.note}`}
              </dt>
              <dd>
                {money(entry.amount)}
                {may("payments.reverseRefund") && (
                  <Opens
                    about={`${money(entry.amount)} refund`}
                    sheet={(close) => (
                      <Sure
                        title={`Undo ${money(entry.amount)} refund`}
                        submit="Undo"
                        dismiss="Cancel"
                        words="The amount becomes unapplied again."
                        done="Refund undone."
                        reads={BILLING_READS}
                        change={(idempotencyKey) =>
                          client.payments.reverseRefund(payment.id, entry.id, { idempotencyKey })
                        }
                        close={close}
                      />
                    )}
                  >
                    Undo
                  </Opens>
                )}
              </dd>
            </div>
          ))}
          {!payment.voided && (
            <div className="total">
              <dt>Unapplied</dt>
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

/** Money on account that goes back to the customer. */
function PayBack({ payment, close }: { payment: Payment; close: () => void }) {
  const { client } = useInstall().session;
  const today = dayOf(Date.now());
  const boxes = useBoxes({
    amount: payment.unapplied.toFixed(2),
    refundedOn: today,
    reference: "",
    note: "",
  });
  const { typed, line, day, dollars } = boxes;
  const save = useBillingSave((body: Body<"payments.refund">, idempotencyKey) =>
    client.payments.refund(payment.id, body, { idempotencyKey }),
  );
  const { held, problem, send } = useHeld(save);
  return (
    <Sheet
      title={`Refund ${payment.customerName}`}
      submit="Record refund"
      busy={save.isPending}
      problem={problem}
      close={close}
      onSubmit={() =>
        send(
          {
            amount: Number(typed("amount")),
            refundedOn: typed("refundedOn"),
            reference: typed("reference") || null,
            note: typed("note") || null,
          },
          () => {
            say(`${money(Number(typed("amount")))} refund recorded.`);
            close();
          },
        )
      }
    >
      <fieldset className="held" disabled={held}>
        <p className="muted">Records the refund only. No money is sent.</p>
        <div className="pair">
          {dollars("amount", "Amount, $", { required: true, most: payment.unapplied })}
          {day("refundedOn", "Refund date", { required: true, min: payment.receivedOn, max: today })}
        </div>
        {line("reference", "Check number or reference", { most: 100 })}
        {line("note", "Reason", { most: 500 })}
      </fieldset>
    </Sheet>
  );
}
