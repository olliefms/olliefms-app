import { OllieApiError } from "@olliefms/sdk";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { fleetPath } from "../fleet/model.js";
import { money } from "../loads/model.js";
import { clock, dayFull } from "../time.js";
import { useCan, useHolds, useOn } from "../trips/queries.js";
import { NamedDocuments } from "../ui/Documents.js";
import { Reading } from "../ui/Reading.js";
import { Clocks, Recorded } from "../ui/Recorded.js";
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
  const on = useOn();
  const own = useOwnOnly();
  const { zone, today } = useFleetClock();
  // The server tells what a decision does to pay only to whoever keeps the pay, and to the driver.
  const seesPay = useHolds()("pay:read") || own;
  const names = useNames();
  const near = useNear(expense);
  const says = expenseSays(expense);
  const { status, review, voided, documentsWaived, driverId } = expense;
  useTitle(nameSays(expense));
  const driver = driverId ? (own ? "You" : (names.get(driverId) ?? "Driver")) : undefined;
  const change = payNow(expense);
  return (
    <Clocks zones={expense.incurredAt ? [zone] : []}>
      <header className="top">
        <div>
          <h1 className="record">{nameSays(expense)}</h1>
          <p className={`say tone-${says.tone}`}>{says.title}</p>
        </div>
        <ExpenseActions expense={expense} />
      </header>
      {voided && (
        <p className="old">
          Voided <Recorded at={voided.voidedAt} />. {voided.reason}
        </p>
      )}
      <Resent expense={expense} />
      {near.length > 0 && (
        <p className="old">
          Possible duplicate of{" "}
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
            <h2>Details</h2>
            <dl className="facts">
              <Row name="Category">{CATEGORIES[expense.category]}</Row>
              <Row name="Amount">{money(expense.amount)}</Row>
              <Row name="Day">
                {dayFull(expense.incurredOn, today)}
                {expense.incurredAt && `, ${clock(expense.incurredAt, zone)}`}
              </Row>
              <Row name="Merchant">{expense.vendor}</Row>
              <Row name="Paid by">{own && expense.paidBy === "driver" ? "You" : PAID[expense.paidBy]}</Row>
              <Row name="Reference">{expense.paymentRef}</Row>
              <Row name="Charge to">{CARRIES[expense.chargeTo]}</Row>
              <Row name="Fuel">{expense.fuelType && FUELS[expense.fuelType]}</Row>
              <Row name="Quantity">
                {expense.quantity !== null &&
                  expense.unit &&
                  `${expense.quantity.toLocaleString("en-US")} ${UNITS[expense.unit].toLowerCase()}`}
              </Row>
              <Row name="Unit price">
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
              <h2>Review</h2>
              <p>
                {status === "rejected"
                  ? "Rejected"
                  : expense.disposition === "partial"
                    ? `${money(expense.approvedAmount ?? 0)} of it approved`
                    : "Approved"}{" "}
                <Recorded at={review.reviewedAt} />.
              </p>
              {review.note && <p className="notes">{review.note}</p>}
              {seesPay && on("driver_pay") && (
                <p>
                  {own
                    ? change > 0
                      ? `Reimbursement of ${money(change)} on your next statement, unless already included.`
                      : change < 0
                        ? `${money(-change)} deducted on your next statement, unless already included.`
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
    </Clocks>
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
          {expense.billable && ", billable to customer"}
        </>
      ),
    ],
    [
      "Job",
      maintenanceId && may("maintenance.get") && (
        <Link to={`/maintenance/jobs/${maintenanceId}`}>View job</Link>
      ),
    ],
  ];
  // Somebody who isn't told what a truck is called is shown no card with nothing on it.
  if (!rows.some(([, value]) => value)) return null;
  return (
    <section className="card">
      <h2>Assigned to</h2>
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
