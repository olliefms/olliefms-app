import { OllieApiError } from "@olliefms/sdk";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { fleetPath } from "../fleet/model.js";
import { money } from "../loads/model.js";
import { clock, dayFull, when } from "../time.js";
import { useCan, useHolds } from "../trips/queries.js";
import { NamedDocuments } from "../ui/Documents.js";
import { Reading } from "../ui/Reading.js";
import { ExpenseActions, Resent, useNear } from "./Actions.js";
import {
  CARRIES,
  CATEGORIES,
  type Expense,
  expenseSays,
  FUELS,
  nameSays,
  PAID,
  payNow,
  payWords,
  UNITS,
} from "./model.js";
import { useExpense, useFleetClock, useNamedWork, useNames, useOwnOnly } from "./queries.js";

const Row = ({ name, children }: { name: string; children: ReactNode }) =>
  children ? (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  ) : null;

export function ExpensePage() {
  const { id = "" } = useParams();
  const query = useExpense(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/expenses">Expenses</Link>
      </p>
      <Reading query={query} what="Expense">
        {query.data && <Detail key={id} expense={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ expense }: { expense: Expense }) {
  const own = useOwnOnly();
  const { zone, today } = useFleetClock();
  // The server tells what a decision does to pay only to whoever keeps the pay, and to the driver.
  const seesPay = useHolds()("pay:read") || own;
  const names = useNames();
  const near = useNear(expense);
  const says = expenseSays(expense);
  const { status, review, voided, documentsWaived, driverId } = expense;
  useTitle(nameSays(expense));
  const driver = driverId ? (own ? "You" : (names.get(driverId) ?? "The driver")) : undefined;
  const decided = status === "approved" || status === "rejected";
  const change = payNow(expense);
  return (
    <>
      <header className="top">
        <div>
          <h1>{nameSays(expense)}</h1>
          <p className={`say tone-${says.tone}`}>{says.title}</p>
        </div>
        <ExpenseActions expense={expense} />
      </header>
      {voided && (
        <p className="old">
          Voided {when(voided.voidedAt)}. {voided.reason}
        </p>
      )}
      <Resent expense={expense} />
      {near.length > 0 && (
        <p className="old">
          This may be entered twice. Compare it with{" "}
          {near.map((other, i) => (
            <span key={other.id}>
              {i > 0 && ", "}
              <Link to={`/expenses/${other.id}`}>
                {nameSays(other)}, {dayFull(other.incurredOn, today)}
              </Link>
            </span>
          ))}
          .
        </p>
      )}
      <div className="trip">
        <div>
          <section className="card">
            <h2>About it</h2>
            <dl className="facts">
              <Row name="What for">{CATEGORIES[expense.category]}</Row>
              <Row name="Amount">{money(expense.amount)}</Row>
              <Row name="Day">
                {dayFull(expense.incurredOn, today)}
                {expense.incurredAt && `, ${clock(expense.incurredAt, zone)}`}
              </Row>
              <Row name="Where it was paid">{expense.vendor}</Row>
              <Row name="Who paid">
                {own && expense.paidBy === "driver" ? "You, with your own money" : PAID[expense.paidBy]}
              </Row>
              <Row name="Card or check number">{expense.paymentRef}</Row>
              <Row name="Who carries the cost">{CARRIES[expense.chargeTo]}</Row>
              <Row name="Fuel">{expense.fuelType && FUELS[expense.fuelType]}</Row>
              <Row name="Quantity">
                {expense.quantity !== null &&
                  expense.unit &&
                  `${expense.quantity.toLocaleString("en-US")} ${UNITS[expense.unit].toLowerCase()}`}
              </Row>
              <Row name="Price for each">
                {expense.unitPrice !== null &&
                  `$${expense.unitPrice.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`}
              </Row>
              <Row name="State or province">{expense.jurisdiction}</Row>
              <Row name="Odometer">
                {expense.odometer !== null && `${expense.odometer.toLocaleString("en-US")} mi`}
              </Row>
            </dl>
            {expense.notes && <p className="notes">{expense.notes}</p>}
          </section>
          <Links expense={expense} names={names} own={own} />
        </div>
        <div>
          {review && (
            <section className="card">
              <h2>{decided ? "The decision" : "Review"}</h2>
              <p>
                {status === "rejected"
                  ? "Rejected"
                  : expense.disposition === "partial"
                    ? `${money(expense.approvedAmount ?? 0)} of it approved`
                    : "Approved"}{" "}
                {when(review.reviewedAt)}.
              </p>
              {review.note && <p className="notes">{review.note}</p>}
              {seesPay && (
                <p>
                  {own
                    ? change > 0
                      ? `You are paid back ${money(change)} on your next statement, unless one counts it already.`
                      : change < 0
                        ? `${money(-change)} is taken off your next statement, unless one counts it already.`
                        : "Your pay doesn't change."
                    : payWords(change, driver)}
                </p>
              )}
              {documentsWaived && (
                <p className="muted">Decided without a receipt: {documentsWaived.reason}</p>
              )}
            </section>
          )}
          <NamedDocuments ids={expense.documentIds} />
        </div>
      </div>
    </>
  );
}

/** What it belongs to. Each links only where this person has that page. */
function Links({ expense, names, own }: { expense: Expense; names: Map<string, string>; own: boolean }) {
  const may = useCan();
  const { driverId, truckId, trailerId, tripId, loadId, maintenanceId } = expense;
  const { trip, load } = useNamedWork(expense);
  const unit = (kind: "truck" | "trailer" | "driver", id: string | null) => {
    const name = id && names.get(id);
    if (!name) return null;
    return may(`${kind}s.get`) && !own ? <Link to={fleetPath(kind, id)}>{name}</Link> : name;
  };
  const rows: [string, ReactNode][] = [
    ["Driver", !own && unit("driver", driverId)],
    ["Truck", unit("truck", truckId)],
    ["Trailer", unit("trailer", trailerId)],
    ["Trip", trip && <Link to={`/trips/${tripId}`}>{trip.tripNumber}</Link>],
    [
      "Load",
      load && (
        <>
          <Link to={`/loads/${loadId}`}>{load.loadNumber}</Link>
          {expense.billable && ", to be billed to its customer"}
        </>
      ),
    ],
    [
      "Job",
      maintenanceId && may("maintenance.get") && (
        <Link to={`/maintenance/jobs/${maintenanceId}`}>The work it pays for</Link>
      ),
    ],
  ];
  // Somebody who isn't told what a truck is called is shown no card with nothing on it.
  if (!rows.some(([, value]) => value)) return null;
  return (
    <section className="card">
      <h2>What it belongs to</h2>
      <dl className="facts">
        {rows.map(([name, value]) => (
          <Row key={name} name={name}>
            {value}
          </Row>
        ))}
      </dl>
    </section>
  );
}
