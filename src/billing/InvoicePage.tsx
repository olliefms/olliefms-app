import { OllieApiError } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { NotFound, useInstall, useTitle } from "../app.js";
import { useAttention } from "../attention/attention.js";
import { InvoiceFactoring } from "../factoring/InvoiceFactoring.js";
import { useFactorName } from "../factoring/queries.js";
import { money, RATES } from "../loads/model.js";
import { dayFull, dayOf, when } from "../time.js";
import { useCan, useNow } from "../trips/queries.js";
import { Reading } from "../ui/Reading.js";
import { Opens } from "../ui/Sheets.js";
import { InvoiceActions, Void } from "./Actions.js";
import { billingWords, type Invoice, invoiceSays, isOwed, LOWERINGS, METHODS, REASONS } from "./model.js";
import { useInvoice } from "./queries.js";

export function InvoicePage() {
  const { id = "" } = useParams();
  const query = useInvoice(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/billing">Billing</Link>
      </p>
      <Reading query={query} what="Invoice">
        {query.data && <Detail key={id} invoice={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ invoice }: { invoice: Invoice }) {
  const now = useNow();
  const today = dayOf(now);
  const may = useCan();
  // What was paid or written off is on the invoice, also once receivables are off, and holds up voiding it.
  const past = useCan(true);
  const lowered = invoice.status === "partial" || invoice.status === "paid";
  const { title, tone } = invoiceSays(invoice, today);
  const item = (useAttention("billing").data ?? []).find(({ subject }) => subject.id === invoice.id);
  const factor = useFactorName(invoice.factorId);
  const { address } = invoice.billTo;
  const owed = isOwed(invoice) ? invoice.balance : undefined;
  useTitle(invoice.invoiceNumber);
  return (
    <>
      <header className="top">
        <div>
          <p className="muted">
            <span className="record">{invoice.invoiceNumber}, </span>
            {invoice.billTo.name}
          </p>
          <h1 className={owed === undefined ? "record" : undefined}>
            {owed === undefined ? invoice.invoiceNumber : `${money(owed)} owed`}
          </h1>
          <p className={`say tone-${tone}`}>{title}</p>
        </div>
        <InvoiceActions invoice={invoice} />
      </header>
      {invoice.voided && (
        <p className="old">
          Voided {when(invoice.voided.voidedAt)}. {invoice.voided.reason}
        </p>
      )}
      {item && item.kind !== "invoice_unsent" && isOwed(invoice) && billingWords(item, today, now).more && (
        <p className="old">{billingWords(item, today, now).more}</p>
      )}
      <div className="trip">
        <div>
          <section className="card">
            <h2>Charges</h2>
            {invoice.lines ? (
              <dl className="facts">
                {invoice.lines.map((line) => (
                  <div key={line.id}>
                    <dt>
                      {RATES[line.type]}
                      {line.description && `, ${line.description}`}
                      {invoice.loads.length > 1 &&
                        `, ${invoice.loads.find((load) => load.id === line.loadId)?.loadNumber}`}
                    </dt>
                    <dd>{money(line.amount)}</dd>
                  </div>
                ))}
                <div className="total">
                  <dt>Total</dt>
                  <dd>{money(invoice.total ?? 0)}</dd>
                </div>
              </dl>
            ) : (
              <p className="muted">Amounts are hidden.</p>
            )}
            {invoice.documentsWaived && (
              <p className="muted">
                Created without all required documents. {invoice.documentsWaived.reason}
              </p>
            )}
            {invoice.notes && <p className="notes">{invoice.notes}</p>}
          </section>
          {(may("invoices.payments") || (lowered && past("invoices.payments"))) && (
            <Paid invoice={invoice} today={today} />
          )}
          {may("invoices.collectionNotes") && <Calls id={invoice.id} today={today} />}
        </div>
        <div>
          <section className="card">
            <h2>Details</h2>
            <dl className="facts">
              <dt>Billed to</dt>
              <dd>
                {may("customers.get") ? (
                  <Link to={`/customers/${invoice.customerId}`}>{invoice.billTo.name}</Link>
                ) : (
                  invoice.billTo.name
                )}
                {address &&
                  `, ${[address.line1, address.line2, address.city, address.state, address.postalCode].filter(Boolean).join(", ")}`}
              </dd>
              <dt>Dated</dt>
              <dd>{dayFull(invoice.invoicedOn, today)}</dd>
              <dt>Due</dt>
              <dd>{dayFull(invoice.dueOn, today)}</dd>
              {invoice.factorId && (
                <>
                  <dt>Remit to</dt>
                  <dd>{factor ?? "Factor"}</dd>
                </>
              )}
              <dt>{invoice.loads.length === 1 ? "Load" : "Loads"}</dt>
              <dd>
                {invoice.loads.map((load, i) => (
                  <span key={load.id}>
                    {i > 0 && ", "}
                    <Link to={`/loads/${load.id}`}>{load.loadNumber}</Link>
                  </span>
                ))}
              </dd>
              {invoice.supplements && (
                <>
                  <dt>Supplements</dt>
                  <dd>
                    <Link to={`/billing/invoices/${invoice.supplements.id}`}>
                      {invoice.supplements.invoiceNumber}
                    </Link>
                  </dd>
                </>
              )}
            </dl>
          </section>
          <InvoiceFactoring invoice={invoice} today={today} />
          <Sent invoice={invoice} now={now} today={today} />
        </div>
      </div>
    </>
  );
}

function Paid({ invoice, today }: { invoice: Invoice; today: string }) {
  const { client } = useInstall().session;
  const may = useCan(true);
  const query = useQuery({
    queryKey: ["invoices", "payments", invoice.id],
    queryFn: () => client.invoices.payments(invoice.id),
  });
  const applications = query.data?.applications.filter((entry) => !entry.reversed) ?? [];
  const adjustments = query.data?.adjustments.filter((entry) => !entry.reversed) ?? [];
  return (
    <section className="card">
      <h2>Payments</h2>
      <Reading query={query} what="Payments">
        {applications.length + adjustments.length === 0 ? (
          <p className="muted">None yet.</p>
        ) : (
          <dl className="facts">
            {applications.map((entry) => (
              <div key={entry.id}>
                <dt>
                  <Link to={`/billing/payments/${entry.paymentId}`}>
                    {METHODS[entry.method]}
                    {entry.reference && ` ${entry.reference}`}
                  </Link>
                  , {dayFull(entry.receivedOn, today)}
                </dt>
                <dd>{money(entry.amount)}</dd>
              </div>
            ))}
            {adjustments.map((entry) => (
              <div key={entry.id}>
                <dt>
                  {LOWERINGS[entry.kind]}, {REASONS[entry.reason].toLowerCase()}
                  {entry.note && `. ${entry.note}`}
                </dt>
                <dd>
                  {money(entry.amount)}
                  {invoice.status !== "void" && may("invoices.reverseAdjustment") && (
                    <Opens
                      about={`the ${LOWERINGS[entry.kind].toLowerCase()} of ${money(entry.amount)}`}
                      sheet={(close) => (
                        <Void
                          title={`Reverse ${money(entry.amount)} on ${invoice.invoiceNumber}`}
                          submit="Reverse"
                          more="The amount is owed again."
                          change={(reason, idempotencyKey) =>
                            client.invoices.reverseAdjustment(
                              invoice.id,
                              entry.id,
                              { reason },
                              { idempotencyKey },
                            )
                          }
                          close={close}
                        />
                      )}
                    >
                      Reverse
                    </Opens>
                  )}
                </dd>
              </div>
            ))}
            {invoice.balance !== undefined && (
              <div className="total">
                <dt>Balance</dt>
                <dd>{money(invoice.balance)}</dd>
              </div>
            )}
          </dl>
        )}
      </Reading>
    </section>
  );
}

function Calls({ id, today }: { id: string; today: string }) {
  const { client } = useInstall().session;
  const query = useQuery({
    queryKey: ["invoices", "calls", id],
    queryFn: () => client.invoices.collectionNotes(id),
  });
  if (!query.data?.items.length) return null;
  return (
    <section className="card list">
      <h2>Contact log</h2>
      <ul>
        {query.data.items.map((call) => (
          <li key={call.id}>
            <p className="notes">{call.note}</p>
            <p className="muted">
              {[
                when(call.createdAt),
                call.contact && `with ${call.contact}`,
                call.promisedOn && `promised for ${dayFull(call.promisedOn, today)}`,
                call.followUpOn && `ask again ${dayFull(call.followUpOn, today)}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

const WAY = {
  email: "Email",
  portal: "Customer portal",
  mail: "Mail",
  none: "Not sent",
  factoring: "Via factor",
  edi: "EDI",
};

function Sent({ invoice, now, today }: { invoice: Invoice; now: number; today: string }) {
  const { client } = useInstall().session;
  const query = useQuery({
    queryKey: ["invoices", "sent", invoice.id],
    // An email is sent a little after it was asked for.
    refetchInterval: ({ state }) => (state.data?.items.some((d) => d.status === "queued") ? 3_000 : false),
    queryFn: () => client.invoices.deliveries(invoice.id),
  });
  return (
    <section className="card list">
      <h2>Sent</h2>
      <Reading query={query} what="Delivery">
        {!query.data?.items.length && <p className="muted">Not sent.</p>}
        <ul>
          {query.data?.items.map((delivery) => (
            <li key={delivery.id}>
              <div className="split">
                <strong>{WAY[delivery.method]}</strong>
                <span className={delivery.status === "failed" ? "late" : "muted"}>
                  {delivery.status === "queued"
                    ? "Sending"
                    : delivery.status === "failed"
                      ? "Failed"
                      : delivery.sentOn
                        ? dayFull(delivery.sentOn, today)
                        : when(delivery.createdAt, undefined, now)}
                </span>
              </div>
              <p className="muted">
                {[delivery.recipients.join(", "), delivery.reference, delivery.note]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {delivery.failure && <p className="late">{delivery.failure}</p>}
            </li>
          ))}
        </ul>
      </Reading>
    </section>
  );
}
