import { OllieApiError } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router";
import { NotFound, useInstall, useTitle } from "../app.js";
import { fleetPath } from "../fleet/model.js";
import { money } from "../loads/model.js";
import { dayFull, dayOf, when } from "../time.js";
import { useCan, useNow } from "../trips/queries.js";
import { NamedDocuments } from "../ui/Documents.js";
import { Reading } from "../ui/Reading.js";
import { ExpenseActions, useNear } from "./Actions.js";
import {
  CARRIES,
  CATEGORIES,
  type Expense,
  expenseSays,
  FUELS,
  nameSays,
  PAID,
  payChange,
  payWords,
  UNITS,
} from "./model.js";
import { useExpense, useNames, useOwnOnly } from "./queries.js";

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
  const today = dayOf(useNow());
  const names = useNames();
  const near = useNear(expense);
  const says = expenseSays(expense);
  const { status, review, voided, documentsWaived, driverId } = expense;
  useTitle(nameSays(expense));
  const driver = driverId ? (own ? "You" : (names.get(driverId) ?? "The driver")) : undefined;
  const decided = status === "approved" || status === "rejected";
  const change = decided ? payChange(expense, expense.approvedAmount) : 0;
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
                {expense.incurredAt &&
                  `, ${new Date(expense.incurredAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`}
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
                {expense.unitPrice !== null && `$${expense.unitPrice.toFixed(3)}`}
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
              <p>
                {own
                  ? change > 0
                    ? `You are paid back ${money(change)} on your next statement, unless one counts it already.`
                    : change < 0
                      ? `${money(-change)} is taken off your next statement, unless one counts it already.`
                      : "Your pay doesn't change."
                  : payWords(change, driver)}
              </p>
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
  const { client } = useInstall().session;
  const may = useCan();
  const { driverId, truckId, trailerId, tripId, loadId, maintenanceId } = expense;
  const trip = useQuery({
    queryKey: ["trips", "one", tripId ?? ""],
    enabled: !!tripId && may("trips.get"),
    queryFn: () => client.trips.get(tripId ?? ""),
  });
  const load = useQuery({
    queryKey: ["loads", "one", loadId ?? ""],
    enabled: !!loadId && may("loads.get"),
    queryFn: () => client.loads.get(loadId ?? ""),
  });
  const unit = (kind: "truck" | "trailer" | "driver", id: string | null) => {
    if (!id) return null;
    const name = names.get(id);
    if (!name) return null;
    return may(`${kind}s.get`) && !own ? <Link to={fleetPath(kind, id)}>{name}</Link> : name;
  };
  const any = (!own && driverId) || truckId || trailerId || tripId || loadId || maintenanceId;
  if (!any) return null;
  return (
    <section className="card">
      <h2>What it belongs to</h2>
      <dl className="facts">
        <Row name="Driver">{!own && unit("driver", driverId)}</Row>
        <Row name="Truck">{unit("truck", truckId)}</Row>
        <Row name="Trailer">{unit("trailer", trailerId)}</Row>
        <Row name="Trip">{trip.data && <Link to={`/trips/${tripId}`}>{trip.data.tripNumber}</Link>}</Row>
        <Row name="Load">
          {load.data && (
            <>
              <Link to={`/loads/${loadId}`}>{load.data.loadNumber}</Link>
              {expense.billable && ", to be billed to its customer"}
            </>
          )}
        </Row>
        <Row name="Job">
          {maintenanceId && may("maintenance.get") && (
            <Link to={`/maintenance/jobs/${maintenanceId}`}>The work it pays for</Link>
          )}
        </Row>
      </dl>
    </section>
  );
}
