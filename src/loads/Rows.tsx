import { Link } from "react-router";
import type { Item } from "../attention/attention.js";
import { useCan } from "../trips/queries.js";
import { type Load, loadRoute, loadSays, loadStill, money, paper, tripsOf } from "./model.js";

/** What a list says of a load: what it lacks where the server says so, else its time. */
function sayOf(load: Load, item: Item | undefined, now: number) {
  // Somebody shown only their own trips' loads is told the number and the instructions.
  if (!load.status) return { title: load.specialInstructions ?? "", tone: "quiet" };
  if (item && loadStill(item, load)) {
    if (item.kind === "load_papers_missing")
      return { title: `Needs ${(item.facts.missingDocuments ?? []).map(paper).join(", ")}`, tone: "watch" };
    if (item.kind === "load_rate_missing") return { title: "Nothing to bill", tone: "watch" };
  }
  return loadSays(load, now);
}

/** A group of loads under one heading, with what they come to. */
export function LoadRows(props: {
  title: string;
  loads: Load[];
  now: number;
  items?: Map<string, Item>;
  note?: string;
  empty?: string;
  customer?: boolean;
}) {
  const { title, loads, now, items, note, empty, customer = true } = props;
  const maySeeTrips = useCan()("trips.list");
  if (!loads.length && !empty) return null;
  const priced = loads.some((load) => load.rateTotal !== undefined);
  return (
    <section className="card list loads">
      <div className="split">
        <h2>
          {title}
          {loads.length > 0 && `, ${loads.length}`}
        </h2>
        {priced && (
          <span className="muted">{money(loads.reduce((sum, load) => sum + (load.rateTotal ?? 0), 0))}</span>
        )}
      </div>
      {note && <p className="muted">{note}</p>}
      {!loads.length && <p className="muted">{empty}</p>}
      <ul>
        {loads.map((load) => {
          const { title: says, tone } = sayOf(load, items?.get(load.id), now);
          return (
            <li key={load.id} className="load">
              <span>
                <Link to={`/loads/${load.id}`}>
                  <strong>{loadRoute(load)}</strong>
                </Link>
                <span className="muted">
                  {load.stops && load.loadNumber}
                  {customer && load.customer && `, ${load.customer.name}`}
                </span>
              </span>
              <span className={`say tone-${tone}`}>{says}</span>
              <span className="muted">
                {tripsOf(load).map((trip) =>
                  maySeeTrips ? (
                    <Link key={trip.id} to={`/trips/${trip.id}`}>
                      {trip.tripNumber}
                    </Link>
                  ) : (
                    <span key={trip.id}>{trip.tripNumber}</span>
                  ),
                )}
              </span>
              <span className="amount">{load.rateTotal !== undefined && money(load.rateTotal)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
