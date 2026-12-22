import { Link, useSearchParams } from "react-router";
import { tripSays, useTripItems } from "../attention/attention.js";
import { addDays, dayName, dayOf } from "../time.js";
import { Reading } from "../ui/Reading.js";
import { crew, lanes, routeName, type Status, span, type Trip } from "./model.js";
import { useNow, useOpenTrips, useSeesStops, useTripsBetween } from "./queries.js";

// Far-off years are typing mistakes, and the calendar ends somewhere.
const DAY_FORMAT = /^20\d{2}-\d{2}-\d{2}$/;

const SHOWN: Status[] = ["planned", "assigned", "dispatched", "in_transit", "delivered", "completed"];
const midnight = (day: string) => new Date(`${day}T00:00`).getTime();

/** Every truck by day, on the reader's calendar: this week, the ones to come and the ones behind. */
export function Week() {
  const now = useNow();
  const seesStops = useSeesStops();
  const [params] = useSearchParams();
  const items = useTripItems();
  const open = useOpenTrips();
  const today = dayOf(now);
  const asked = params.get("from") ?? "";
  const first = DAY_FORMAT.test(asked) && !Number.isNaN(Date.parse(asked)) ? asked : today;
  const days = Array.from({ length: 7 }, (_, i) => addDays(first, i));
  const step = (count: number) => `/trips/week?from=${addDays(first, count)}`;
  const last = days[6] as string;
  const week = useTripsBetween(midnight(first), midnight(addDays(first, 7)), SHOWN);

  const placed = (week.data?.trips ?? []).flatMap((trip) => {
    const runs = span(trip, now);
    if (!runs) return [];
    const [start, end] = [dayOf(runs.from), dayOf(runs.to)];
    return end >= first && start <= last ? [{ trip, start, end }] : [];
  });
  const byTrip = new Map(placed.map((p) => [p.trip.id, p]));
  const undated = (open.data?.trips ?? []).filter((trip) => !span(trip, now));
  const on = (trip: Trip, day: string) => {
    const p = byTrip.get(trip.id);
    return !!p && p.start <= day && p.end >= day;
  };
  const chip = (trip: Trip, day: string) => {
    const p = byTrip.get(trip.id);
    const goesOn = !!p && p.start < day && day !== first;
    const { title, tone } = tripSays(trip, items.get(trip.id), now);
    return (
      <Link key={trip.id} to={`/trips/${trip.id}`} className={`chip tone-${tone}`}>
        <strong>{goesOn ? "Continues" : routeName(trip)}</strong>
        <span>{trip.tripNumber}</span>
        {(tone === "bad" || tone === "watch") && <span>{title}</span>}
      </Link>
    );
  };

  if (!seesStops)
    return <p className="card">A week needs the trips' stops, which your access doesn't include.</p>;
  return (
    <>
      <nav className="actions" aria-label="Which week">
        <Link className="button quiet" to={step(-7)}>
          Earlier
        </Link>
        {first !== today && (
          <Link className="button quiet" to="/trips/week">
            Today
          </Link>
        )}
        <Link className="button quiet" to={step(7)}>
          Later
        </Link>
      </nav>
      <Reading query={week} what="Trips">
        {week.data?.more && <p className="old">There are more trips in this week than this page can show.</p>}
        <div className="card scroll week">
          <table>
            <caption className="hidden">Trips by truck and day</caption>
            <thead>
              <tr>
                <th scope="col">Truck</th>
                {days.map((day) => (
                  <th key={day} scope="col" aria-current={day === today ? "date" : undefined}>
                    {day === today ? "Today" : dayName(day)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lanes(
                placed.map((p) => p.trip),
                now,
              ).map((lane) => (
                <tr key={lane.id}>
                  <th scope="row">
                    {lane.truck?.unitNumber ?? "No truck yet"}
                    <span className="muted">{crew(lane.drivers)}</span>
                  </th>
                  {days.map((day) => (
                    <td key={day}>
                      {lane.trips.filter((trip) => on(trip, day)).map((trip) => chip(trip, day))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {!placed.length && <p className="muted">No trip runs in these days.</p>}
        </div>
        {undated.length > 0 && (
          <section className="card list">
            <h2>No dates yet</h2>
            <ul>
              {undated.map((trip) => (
                <li key={trip.id}>
                  <Link to={`/trips/${trip.id}`}>{trip.tripNumber}</Link> {routeName(trip)}
                </li>
              ))}
            </ul>
          </section>
        )}
      </Reading>
    </>
  );
}
