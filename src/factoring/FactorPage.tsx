import { type Body, OllieApiError } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { NotFound, useInstall, useTitle } from "../app.js";
import { money } from "../loads/model.js";
import { useHeld } from "../save.js";
import { dayFull, dayOf } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { DayBox } from "../ui/DayBox.js";
import { Glyph } from "../ui/Glyph.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { BY_HAND, type Entry, type Factor, KINDS, onIt, SENDS } from "./model.js";
import { useFactor, useFactoringSave, useSchedules } from "./queries.js";

export function FactorPage() {
  const { id = "" } = useParams();
  const query = useFactor(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/billing/factoring">Factoring</Link>
      </p>
      <Reading query={query} what="Factor">
        {query.data && <Detail key={id} factor={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ factor }: { factor: Factor }) {
  const { client } = useInstall().session;
  const may = useCan();
  const { remitTo: to } = factor;
  useTitle(factor.name);
  return (
    <>
      <header className="top">
        <h1>{factor.name}</h1>
        <div className="actions">
          {may("factors.addEntry") && (
            <Opens main sheet={(close) => <NewEntry factor={factor} close={close} />}>
              Enter from its report
            </Opens>
          )}
          {!factor.archivedAt && may("factors.update") && (
            <Link className="button quiet" to={`/billing/factoring/factors/${factor.id}/edit`}>
              <Glyph>Edit</Glyph>
            </Link>
          )}
          {!factor.archivedAt && may("factors.archive") && (
            <Opens
              sheet={(close) => (
                <Sure
                  title={`Archive ${factor.name}`}
                  submit="Archive it"
                  dismiss="Keep it"
                  words="It buys no more invoices. What it bought and its ledger stay, and this can't be undone here."
                  done={`${factor.name} is archived.`}
                  reads={["factoring"]}
                  change={(idempotencyKey) => client.factors.archive(factor.id, { idempotencyKey })}
                  close={close}
                />
              )}
            >
              Archive
            </Opens>
          )}
        </div>
      </header>
      {factor.archivedAt && <p className="old">This factor is archived, and buys no more invoices.</p>}
      <div className="trip">
        <div>
          <Ledger factor={factor} />
        </div>
        <div>
          <Costs factor={factor} />
          <section className="card">
            <h2>Terms</h2>
            <dl className="facts">
              <dt>Advances</dt>
              <dd>{factor.advanceRate}%</dd>
              <dt>Its fee</dt>
              <dd>{factor.feePercent}%</dd>
              <dt>Holds in reserve</dt>
              <dd>{factor.reservePercent}%</dd>
              <dt>Unpaid invoices</dt>
              <dd>
                {factor.recourseDays === null
                  ? "Never charged back"
                  : `Can be charged back after ${factor.recourseDays} days`}
              </dd>
              <dt>Invoices to customers</dt>
              <dd>{SENDS[factor.sends]}</dd>
              {factor.isDefault && (
                <>
                  <dt>Used for</dt>
                  <dd>Every customer that names no other</dd>
                </>
              )}
            </dl>
          </section>
          <section className="card">
            <h2>Where customers pay</h2>
            <p>
              {[to.name ?? factor.name, to.line1, to.line2, to.city, to.state, to.postalCode]
                .filter(Boolean)
                .join(", ")}
            </p>
            <dl className="facts">
              {factor.email && (
                <>
                  <dt>Schedules go to</dt>
                  <dd>{factor.email}</dd>
                </>
              )}
              {factor.phone && (
                <>
                  <dt>Phone</dt>
                  <dd>
                    <a href={`tel:${factor.phone.replace(/[^\d+]/g, "")}`}>{factor.phone}</a>
                  </dd>
                </>
              )}
              {factor.module && (
                <>
                  <dt>Connected by</dt>
                  <dd>{factor.module}</dd>
                </>
              )}
            </dl>
            {factor.portalUrl && /^https?:/i.test(factor.portalUrl) && (
              <p>
                <a href={factor.portalUrl} target="_blank" rel="noreferrer">
                  Open its site
                </a>
              </p>
            )}
            {factor.notes && <p className="notes">{factor.notes}</p>}
          </section>
        </div>
      </div>
    </>
  );
}

const percent = (value: number | null) => (value === null ? "" : `${value}%`);

/** What factoring really costs, all fees counted, and for which customers. */
function Costs({ factor }: { factor: Factor }) {
  const { client } = useInstall().session;
  const [range, setRange] = useState({ from: "", to: "" });
  const query = useQuery({
    queryKey: ["factoring", "summary", factor.id, range],
    enabled: useCan()("factors.summary"),
    placeholderData: (was) => was,
    queryFn: () =>
      client.factors.summary(factor.id, {
        ...(range.from ? { from: range.from } : {}),
        ...(range.to ? { to: range.to } : {}),
      }),
  });
  // What it holds is as of now, whatever days the costs are asked for.
  const now = useQuery({
    queryKey: ["factoring", "summary", factor.id, { from: "", to: "" }],
    enabled: useCan()("factors.summary"),
    queryFn: () => client.factors.summary(factor.id, {}),
  }).data;
  const sums = query.data;
  if (!query.isEnabled) return null;
  return (
    <section className="card">
      <h2>{now ? `${money(now.reserveHeld)} held in reserve` : "What it costs"}</h2>
      <div className="pair">
        <DayBox
          label="Costs from"
          value={range.from}
          max={range.to}
          onChange={(from) => setRange({ ...range, from })}
        />
        <DayBox label="To" value={range.to} min={range.from} onChange={(to) => setRange({ ...range, to })} />
      </div>
      <Reading query={query} what="Costs">
        {sums && (
          <>
            <dl className="facts">
              <dt>Bought</dt>
              <dd>{money(sums.factored)}</dd>
              <dt>Its fees</dt>
              <dd>{money(sums.fees)}</dd>
              {sums.chargebackFees + sums.otherFees > 0 && (
                <>
                  <dt>Other fees</dt>
                  <dd>{money(sums.chargebackFees + sums.otherFees)}</dd>
                </>
              )}
              <dt>Charged back</dt>
              <dd>{money(sums.chargebacks)}</dd>
              {sums.costPercent !== null && (
                <div className="total">
                  <dt>All it costs you</dt>
                  <dd>{percent(sums.costPercent)} of what it bought</dd>
                </div>
              )}
            </dl>
            {/* The server counts what each customer was bought for over all time, so a range has no percents. */}
            {sums.customers.length > 0 && !range.from && !range.to && (
              <table className="sums">
                <thead>
                  <tr>
                    <th scope="col">Customer</th>
                    <th scope="col">Bought</th>
                    <th scope="col">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {[...sums.customers]
                    .sort((a, b) => b.factored - a.factored)
                    .map((customer) => (
                      <tr key={customer.customerId}>
                        <th scope="row">
                          <Link to={`/customers/${customer.customerId}`}>{customer.customerName}</Link>
                          {customer.chargebacks > 0 && (
                            <span className="suggested">{money(customer.chargebacks)} charged back</span>
                          )}
                        </th>
                        <td>{money(customer.factored)}</td>
                        <td>{percent(customer.costPercent)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </Reading>
    </section>
  );
}

/** The numbers of the invoices a factor's schedules name, which its ledger holds by id. */
function useNumbers(factorId: string) {
  const schedules = useSchedules(factorId).data ?? [];
  return new Map(
    schedules.flatMap((schedule) =>
      schedule.invoices.map((entry) => [entry.invoiceId, entry.invoiceNumber] as const),
    ),
  );
}

const FEW = 50;
/** What the server gives of a ledger, the oldest first. */
const LEDGER_MOST = 5000;

function Ledger({ factor }: { factor: Factor }) {
  const { client } = useInstall().session;
  const may = useCan();
  const today = dayOf(Date.now());
  const numbers = useNumbers(factor.id);
  const [shown, setShown] = useState(FEW);
  const query = useQuery({
    queryKey: ["factoring", "ledger", factor.id],
    enabled: may("factors.ledger"),
    queryFn: async () => (await client.factors.ledger(factor.id)).items.reverse(),
  });
  if (!query.isEnabled) return null;
  const entries = query.data ?? [];
  const reversed = new Set(entries.map((entry) => entry.reversesId));
  return (
    <section className="card list">
      <h2>What moved</h2>
      <Reading query={query} what="Ledger">
        {!entries.length && (
          <p className="muted">Nothing yet. It fills as schedules are paid and you enter its report.</p>
        )}
        {entries.length >= LEDGER_MOST && (
          <p className="old">
            The ledger is longer than this page can show, and the newest entries are missing. The costs beside
            it count them all.
          </p>
        )}
        <ul>
          {entries.slice(0, shown).map((entry) => {
            const number = entry.invoiceId && (numbers.get(entry.invoiceId) ?? "an invoice");
            const about = `entry of ${money(entry.amount)}, ${KINDS[entry.kind].toLowerCase()}`;
            return (
              <li key={entry.id}>
                <div className="split">
                  <span>
                    <strong>
                      {KINDS[entry.kind]}
                      {entry.reversesId && ", undone"}
                    </strong>
                    {number && (
                      <>
                        {", "}
                        <Link to={`/billing/invoices/${entry.invoiceId}`}>{number}</Link>
                      </>
                    )}
                  </span>
                  <span>{money(entry.signedAmount)}</span>
                </div>
                <p className="muted">
                  {[
                    dayFull(entry.entryOn, today),
                    entry.reference,
                    entry.note,
                    !entry.createdBy && "Reported by its system",
                    reversed.has(entry.id) && "Undone since",
                  ]
                    .filter(Boolean)
                    .join(". ")}
                </p>
                {entry.kind in BY_HAND &&
                  !entry.scheduleId &&
                  !entry.reversesId &&
                  !reversed.has(entry.id) &&
                  may("factors.reverseEntry") && (
                    <Opens
                      about={`the ${about}`}
                      sheet={(close) => <Undo factor={factor} entry={entry} about={about} close={close} />}
                    >
                      Undo
                    </Opens>
                  )}
              </li>
            );
          })}
        </ul>
        {entries.length > shown && (
          <button type="button" className="button quiet" onClick={() => setShown(shown + FEW)}>
            Show more
          </button>
        )}
      </Reading>
    </section>
  );
}

function Undo(props: { factor: Factor; entry: Entry; about: string; close: () => void }) {
  const { factor, entry, about, close } = props;
  const { client } = useInstall().session;
  const today = dayOf(Date.now());
  const { typed, day, line } = useBoxes({ entryOn: today, note: "" });
  const save = useFactoringSave((body: Body<"factors.reverseEntry">, idempotencyKey) =>
    client.factors.reverseEntry(factor.id, entry.id, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Undo the ${about}`}
      submit="Undo it"
      dismiss="Keep it"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          { entryOn: typed("entryOn"), note: typed("note") || null },
          {
            onSuccess: () => {
              say("It is undone.");
              close();
            },
          },
        )
      }
    >
      <p className="muted">
        For one entered by mistake. Both stay in the ledger, and together they come to nothing.
        {(entry.kind === "chargeback" || entry.kind === "repurchase") &&
          " If the factor still holds the invoice, give it back on the invoice's own page."}
      </p>
      {day("entryOn", "As of", { required: true, max: today })}
      {line("note", "Why", { most: 500 })}
    </Sheet>
  );
}

function NewEntry({ factor, close }: { factor: Factor; close: () => void }) {
  const { client } = useInstall().session;
  const today = dayOf(Date.now());
  const schedules = useSchedules(factor.id).data ?? [];
  const [invoice, setInvoice] = useState<Choice>();
  const { typed, choice, day, dollars, line } = useBoxes({
    kind: "reserve_release",
    amount: "",
    entryOn: today,
    note: "",
  });
  const kind = typed("kind") as keyof typeof BY_HAND;
  const needed = kind === "chargeback" || kind === "repurchase";
  const save = useFactoringSave((body: Body<"factors.addEntry">, idempotencyKey) =>
    client.factors.addEntry(factor.id, body, { idempotencyKey }),
  );
  // Only what it bought can come back from it.
  const bought = [
    ...new Map(
      schedules
        .filter((schedule) => schedule.status === "funded")
        .flatMap(onIt)
        .map((entry) => [entry.invoiceId, entry] as const),
    ).values(),
  ];
  const { held, problem, send } = useHeld(save);
  return (
    <Sheet
      title={`From ${factor.name}'s report`}
      submit="Enter it"
      busy={save.isPending}
      problem={problem}
      close={close}
      onSubmit={() =>
        send(
          {
            kind,
            amount: Number(typed("amount")),
            entryOn: typed("entryOn"),
            invoiceId: invoice?.id ?? null,
            note: typed("note") || null,
          },
          () => {
            say("It is entered.");
            close();
          },
        )
      }
    >
      <fieldset className="held" disabled={held}>
        {choice("kind", "What happened", BY_HAND)}
        <Pick
          key={schedules.length}
          label={needed ? "Invoice" : "Invoice, if it names one"}
          of={`bought-${factor.id}`}
          optional={!needed}
          value={invoice}
          onChange={setInvoice}
          find={async (q) =>
            bought
              .filter((entry) =>
                `${entry.invoiceNumber} ${entry.customerName}`.toLowerCase().includes(q.toLowerCase()),
              )
              .slice(0, 20)
              .map((entry) => ({
                id: entry.invoiceId,
                label: entry.invoiceNumber,
                more: `${entry.customerName}, ${money(entry.amount)}`,
              }))
          }
        />
        <div className="pair">
          {dollars("amount", "Amount, $", { required: true })}
          {day("entryOn", "Day on its report", { required: true, max: today })}
        </div>
        {needed && (
          <p className="muted">
            The invoice is yours to collect again. Its customer is to pay you, so send it the invoice once
            more.
          </p>
        )}
        {line("note", "Note", { most: 500 })}
      </fieldset>
    </Sheet>
  );
}
