import type { Body } from "@olliefms/sdk";
import { Link } from "react-router";
import { useInstall } from "../app.js";
import { type Invoice, isOwed } from "../billing/model.js";
import { BILLING_READS } from "../billing/queries.js";
import { dayFull } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import type { Factor } from "./model.js";
import { useCameBack, useFactoringSave, useFactors, useInvoiceFactoring, useSchedule } from "./queries.js";

/** Who bought an invoice or is to, and how far that is. */
export function InvoiceFactoring({ invoice, today }: { invoice: Invoice; today: string }) {
  const { client } = useInstall().session;
  const may = useCan();
  const factors = useFactors().data ?? [];
  const query = useInvoiceFactoring(
    invoice.id,
    !!invoice.factorId || (factors.length > 0 && isOwed(invoice)),
  );
  if (!invoice.factorId) {
    if (!query.data || !factors.length || !isOwed(invoice) || !may("invoices.setFactoring")) return null;
    const { schedule: old, fundedOn: soldOn } = query.data;
    return (
      <section className="card">
        <h2>Factoring</h2>
        <p className="muted">
          Its customer pays you.
          {old && soldOn && " The factor bought it, and it came back to you."}
        </p>
        {!old && (
          <Opens sheet={(close) => <Sell invoice={invoice} factors={factors} close={close} />}>
            Sell it to a factor
          </Opens>
        )}
        {old && soldOn && <CameBack invoice={invoice} factors={factors} scheduleId={old.id} />}
      </section>
    );
  }
  if (!query.isEnabled) return null;
  const { factor, schedule, fundedOn, recourseOn, notice, noticeAcknowledged } = query.data ?? {};
  return (
    <section className="card">
      <h2>Factoring</h2>
      <Reading query={query} what="Factoring">
        <dl className="facts">
          {factor && (
            <>
              <dt>{fundedOn ? "Bought by" : isOwed(invoice) ? "To be sold to" : "Assigned to"}</dt>
              <dd>
                <Link to={`/billing/factoring/factors/${factor.id}`}>{factor.name}</Link>
              </dd>
            </>
          )}
          <dt>Schedule</dt>
          <dd>
            {schedule ? (
              <Link to={`/billing/factoring/${schedule.id}`}>{schedule.number}</Link>
            ) : (
              <Link to="/billing/factoring">Not on one yet</Link>
            )}
          </dd>
          {fundedOn && (
            <>
              <dt>Paid us</dt>
              <dd>{dayFull(fundedOn, today)}</dd>
            </>
          )}
          {recourseOn && isOwed(invoice) && (
            <>
              <dt>Can be charged back from</dt>
              <dd className={recourseOn <= today ? "late" : ""}>{dayFull(recourseOn, today)}</dd>
            </>
          )}
        </dl>
        {factor && !noticeAcknowledged && isOwed(invoice) && (
          <p className="late">
            {notice?.releasedOn
              ? `${factor.name} released ${invoice.billTo.name}, so it may pay you and not ${factor.name}.`
              : `${invoice.billTo.name} hasn't accepted the notice to pay ${factor.name}, and may still pay you.`}
          </p>
        )}
        {factor && !schedule && isOwed(invoice) && may("invoices.setFactoring") && (
          <Opens
            sheet={(close) => (
              <Sure
                title={`Don't sell ${invoice.invoiceNumber}`}
                submit="Collect it ourselves"
                dismiss="Still sell it"
                words="Its customer is to pay you. The invoice is made again with your address, so send it to them."
                done={`${invoice.invoiceNumber} is yours to collect.`}
                reads={BILLING_READS}
                change={(idempotencyKey) =>
                  client.invoices.setFactoring(invoice.id, { factorId: null }, { idempotencyKey })
                }
                close={close}
              />
            )}
          >
            Don't sell it
          </Opens>
        )}
      </Reading>
    </section>
  );
}

/** One that came back goes only to the factor that bought it, and only once what sent it back is undone. */
function CameBack(props: { invoice: Invoice; factors: Factor[]; scheduleId: string }) {
  const { invoice, factors, scheduleId } = props;
  const { client } = useInstall().session;
  const buyer = useSchedule(scheduleId).data;
  const back = useCameBack(buyer?.factorId, invoice.id).data;
  if (!buyer || back === undefined) return null;
  const { factorId, factorName } = buyer;
  if (back)
    return (
      <p className="muted">
        If that was entered by mistake, undo it first in{" "}
        <Link to={`/billing/factoring/factors/${factorId}`}>{factorName}'s ledger</Link>.
      </p>
    );
  if (!factors.some(({ id }) => id === factorId))
    return <p className="muted">{factorName} is no longer in use, so it can't be given back.</p>;
  return (
    <Opens
      sheet={(close) => (
        <Sure
          title={`Give ${invoice.invoiceNumber} back to ${factorName}`}
          submit="Give it back"
          dismiss="Keep it"
          words={`${factorName} bought the invoice and still holds it. The invoice is made again with ${factorName}'s address, so send it to its customer.`}
          done={`${factorName} holds ${invoice.invoiceNumber} again.`}
          reads={BILLING_READS}
          change={(idempotencyKey) =>
            client.invoices.setFactoring(invoice.id, { factorId }, { idempotencyKey })
          }
          close={close}
        />
      )}
    >
      Give it back to {factorName}
    </Opens>
  );
}

function Sell(props: { invoice: Invoice; factors: Factor[]; close: () => void }) {
  const { invoice, factors, close } = props;
  const { client } = useInstall().session;
  const { typed, choice } = useBoxes({
    factorId: (factors.find((factor) => factor.isDefault) ?? factors[0])?.id ?? "",
  });
  const save = useFactoringSave((body: Body<"invoices.setFactoring">, idempotencyKey) =>
    client.invoices.setFactoring(invoice.id, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Sell ${invoice.invoiceNumber} to a factor`}
      submit="Sell it"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          { factorId: typed("factorId") },
          {
            onSuccess: () => {
              say(`${invoice.invoiceNumber} waits for the factor's next schedule.`);
              close();
            },
          },
        )
      }
    >
      {choice("factorId", "To", Object.fromEntries(factors.map((factor) => [factor.id, factor.name])))}
      <p className="muted">
        The invoice is made again with the factor's address on it. If you sent it already, its customer has
        the old one.
      </p>
    </Sheet>
  );
}
