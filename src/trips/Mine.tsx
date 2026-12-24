import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { tripSays, useTripItems } from "../attention/attention.js";
import { when, zonesOf } from "../time.js";
import { Reading } from "../ui/Reading.js";
import { Clocks } from "../ui/Recorded.js";
import { TripActions } from "./Actions.js";
import { OwnHours } from "./Hours.js";
import { arrival, currentStop, routeName, STATUS, span, type Trip } from "./model.js";
import { useNow, useOpenTrips, usePlanQuery } from "./queries.js";
import { Hours, Progress, TripMap } from "./TripPage.js";

const done = ({ status }: Trip) => status === "delivered";
const UNDER_WAY = ["in_transit", "dispatched"];

/** What a driver opens on: the trip they are running, stop by stop, and what comes after it. */
export function Mine() {
  const open = useOpenTrips();
  const now = useNow();
  const start = (trip: Trip) => span(trip, now)?.from ?? Number.POSITIVE_INFINITY;
  const trips = [...(open.data?.trips ?? [])].sort(
    (a, b) =>
      // One that is delivered only waits for the office to close it.
      Number(done(a)) - Number(done(b)) ||
      Number(UNDER_WAY.includes(b.status)) - Number(UNDER_WAY.includes(a.status)) ||
      start(a) - start(b),
  );
  const [first, ...later] = trips;
  return (
    <Reading query={open} what="Trips">
      {first ? (
        <Current trip={first} later={later} now={now} />
      ) : (
        <>
          <p className="card">No trips assigned.</p>
          <OwnHours />
        </>
      )}
    </Reading>
  );
}

function Current({ trip, later, now }: { trip: Trip; later: Trip[]; now: number }) {
  const planOf = usePlanQuery();
  const plan = useQuery(planOf(trip, true, true)).data;
  const { title, tone } = tripSays(trip, useTripItems().get(trip.id), now, plan);
  return (
    <Clocks zones={zonesOf([trip.origin, ...[trip, ...later].flatMap(({ stops }) => stops ?? [])])}>
      <div className="trip">
        <div>
          <section className="card" aria-labelledby="current">
            <div className="split">
              <div>
                <h2 id="current" className={`say tone-${tone}`}>
                  {title}
                </h2>
                <p className="muted">
                  <Link to={`/trips/${trip.id}`}>{trip.tripNumber}</Link>
                  {trip.truck && `, truck ${trip.truck.unitNumber}`}
                  {trip.trailers.length > 0 &&
                    `, trailer ${trip.trailers.map(({ unitNumber }) => unitNumber).join(", ")}`}
                </p>
              </div>
              <TripActions trip={trip} />
            </div>
            {trip.notes && <p className="notes">{trip.notes}</p>}
          </section>
          <Progress trip={trip} plan={plan} now={now} />
        </div>
        <div>
          {done(trip) ? <OwnHours /> : <Hours trip={trip} plan={plan} />}
          <TripMap trip={trip} now={now} />
          {[
            { id: "next", title: "Next", trips: later.filter((one) => !done(one)) },
            { id: "done", title: "Delivered", trips: later.filter(done) },
          ].map(
            ({ id, title, trips }) =>
              trips.length > 0 && (
                <section key={id} className="card list" aria-labelledby={id}>
                  <h2 id={id}>{title}</h2>
                  <ul>
                    {trips.map((one) => {
                      const stop = currentStop(one);
                      const at = stop && arrival(stop);
                      return (
                        <li key={one.id} className="split">
                          <span>
                            <Link to={`/trips/${one.id}`}>{routeName(one)}</Link>{" "}
                            <span className="muted">{one.tripNumber}</span>
                          </span>
                          <span className="muted">
                            {at ? when(at, stop.timezone, now) : STATUS[one.status]}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ),
          )}
        </div>
      </div>
    </Clocks>
  );
}
