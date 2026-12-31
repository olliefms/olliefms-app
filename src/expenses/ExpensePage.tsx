import { OllieApiError } from "@olliefms/sdk";
import { Link, useParams } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { fleetPath } from "../fleet/model.js";
import { money } from "../loads/model.js";
import { Paid, UndoOutside } from "../pay/PaidOutside.js";
import { clock, dayFull } from "../time.js";
import { TollsOf } from "../tolls/Under.js";
import { useCan, useHolds, useOn } from "../trips/queries.js";
import { NamedDocuments } from "../ui/Documents.js";
import { Fact, FactGroup, FactGroups } from "../ui/Facts.js";
import { Reading } from "../ui/Reading.js";
import { Clocks, Recorded } from "../ui/Recorded.js";
import { ExpenseActions, Resent, useNear } from "./Actions.js";
import {
  CARRIES,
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
            <FactGroups>
              <FactGroup title="Purchase">
                <Fact name="Day">
                  {dayFull(expense.incurredOn, today)}
                  {expense.incurredAt && `, ${clock(expense.incurredAt, zone)}`}
                </Fact>
                <Fact name="Merchant">{expense.vendor}</Fact>
                <Fact name="State or province">{expense.jurisdiction}</Fact>
                <Fact name="Fuel">{expense.fuelType && FUELS[expense.fuelType]}</Fact>
                <Fact name="Quantity">
                  {expense.quantity !== null &&
                    expense.unit &&
                    `${expense.quantity.toLocaleString("en-US")} ${UNITS[expense.unit].toLowerCase()}`}
                </Fact>
                <Fact name="Unit price">
                  {expense.unitPrice !== null &&
                    `$${expense.unitPrice.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`}
                </Fact>
                <Fact name="Odometer">
                  {expense.odometer !== null && `${expense.odometer.toLocaleString("en-US")} mi`}
                </Fact>
              </FactGroup>
              <FactGroup title="Payment">
                <Fact name="Paid by">
                  {own && expense.paidBy === "driver" ? "You" : PAID[expense.paidBy]}
                </Fact>
                <Fact name="Reference">{expense.paymentRef}</Fact>
                <Fact name="Charge to">{expense.chargeTo && CARRIES[expense.chargeTo]}</Fact>
              </FactGroup>
              <Links expense={expense} names={names} own={own} />
            </FactGroups>
            {expense.notes && <p className="notes">{expense.notes}</p>}
          </section>
          <TollsOf expense={expense} />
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
              {expense.reimbursement ? (
                <>
                  <p>
                    {money(expense.reimbursement.amount)} paid back{" "}
                    {own ? "to you " : driver ? `to ${driver} ` : ""}on{" "}
                    {dayFull(expense.reimbursement.paidOn, today)}, outside a statement (
                    <Paid payment={expense.reimbursement} />
                    ).
                  </p>
                  <UndoOutside id={expense.reimbursement.id} />
                </>
              ) : (
                seesPay &&
                on("driver_pay") && (
                  <p>
                    {own
                      ? change > 0
                        ? `Reimbursement of ${money(change)} on your next statement, unless already included.`
                        : change < 0
                          ? `${money(-change)} deducted on your next statement, unless already included.`
                          : "Your pay doesn't change."
                      : payWords(change, driver)}
                  </p>
                )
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
  const unit = (kind: "truck" | "trailer" | "driver", id?: string | null) => {
    const name = id && names.get(id);
    if (!name) return null;
    return may(`${kind}s.get`) && !own ? <Link to={fleetPath(kind, id)}>{name}</Link> : name;
  };
  return (
    <FactGroup title="Assigned to">
      <Fact name="Driver">{!own && unit("driver", driverId)}</Fact>
      <Fact name="Truck">{unit("truck", truckId)}</Fact>
      <Fact name="Trailer">{unit("trailer", trailerId)}</Fact>
      <Fact name="Trip">{trip && <Link to={`/trips/${tripId}`}>{trip.tripNumber}</Link>}</Fact>
      <Fact name="Load">
        {load && (
          <>
            <Link to={`/loads/${loadId}`}>{load.loadNumber}</Link>
            {expense.billable && ", billable to customer"}
          </>
        )}
      </Fact>
      <Fact name="Job">
        {maintenanceId && may("maintenance.get") && (
          <Link to={`/maintenance/jobs/${maintenanceId}`}>View job</Link>
        )}
      </Fact>
    </FactGroup>
  );
}
