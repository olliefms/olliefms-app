import type { Body } from "@olliefms/sdk";
import { Link } from "react-router";
import { useInstall } from "../app.js";
import { type Invoice, isOwed } from "../billing/model.js";
import { dayFull } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import type { Factor } from "./model.js";
import { useFactoringSave, useFactors, useInvoiceFactoring } from "./queries.js";

/** Who bought an invoice or is to, and how far that is. */
export function InvoiceFactoring({ invoice, today }: { invoice: Invoice; today: string }) {
  const { client } = useInstall().session;
  const may = useCan();
  const factors = useFactors().data ?? [];
  const query = useInvoiceFactoring(invoice.id, !!invoice.factorId);
  if (!invoice.factorId) {
    if (!factors.length || !isOwed(invoice) || !may("invoices.setFactoring")) return null;
    return (
      <section className="card">
        <h2>Factoring</h2>
        <p className="muted">Its customer pays you.</p>
        <Opens sheet={(close) => <Sell invoice={invoice} factors={factors} close={close} />}>
          Sell it to a factor
        </Opens>
      </section>
    );
  }
  if (!query.isEnabled) return null;
  const { factor, schedule, fundedOn, recourseOn, noticeAcknowledged } = query.data ?? {};
  return (
    <section className="card">
      <h2>Factoring</h2>
      <Reading query={query} what="Factoring">
        <dl className="facts">
          {factor && (
            <>
              <dt>{fundedOn ? "Bought by" : "To be sold to"}</dt>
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
            {invoice.billTo.name} hasn't accepted the notice to pay {factor.name}, and may still pay you.
          </p>
        )}
        {factor && !schedule && may("invoices.setFactoring") && (
          <Opens
            sheet={(close) => (
              <Sure
                title={`Don't sell ${invoice.invoiceNumber}`}
                submit="Collect it ourselves"
                dismiss="Still sell it"
                words="Its customer is to pay you. The invoice is made again with your address, so send it to them."
                done={`${invoice.invoiceNumber} is yours to collect.`}
                reads={["invoices", "factoring"]}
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
