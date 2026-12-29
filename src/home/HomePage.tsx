import { useMemo } from "react";
import { Link } from "react-router";
import { useMe, useTitle } from "../app.js";
import { type Item, stillTrue, tabletStill, tabletWords, useAttention } from "../attention/attention.js";
import { Aging } from "../billing/BillingSection.js";
import { money } from "../loads/model.js";
import { sectionsFor } from "../sections.js";
import { dayOf } from "../time.js";
import type { Trip } from "../trips/model.js";
import { useCan, useNow, useOpenTrips, useTrucks } from "../trips/queries.js";
import { Icon } from "../ui/Icon.js";
import { Reading } from "../ui/Reading.js";
import { lineOf, sorted, togetherSays, trucksNow } from "./model.js";
import { Performance } from "./Performance.js";

/** Everything that needs somebody, whatever section it is in, and how the company is doing. */
export function HomePage() {
  useTitle("Home");
  return (
    <>
      <h1>Home</h1>
      <div className="today home-now">
        <Needs />
        <div>
          <TrucksNow />
          <Aging />
        </div>
      </div>
      <Performance />
    </>
  );
}

/** The sections whose lists come together here, in the order they are read. */
const LISTS = ["trips", "loads", "maintenance", "compliance", "billing"] as const;

/** Each section's own list, for those this person has. What one shows, its section shows too. */
function useAll(trips: Map<string, Trip>) {
  const me = useMe();
  const now = useNow();
  const has = useMemo(() => new Set(sectionsFor(me).map(({ id }) => id)), [me]);
  // Always the same five, so always as many hooks.
  const lists = LISTS.map((section) => ({
    section,
    asked: has.has(section),
    // biome-ignore lint/correctness/useHookAtTopLevel: LISTS never changes
    query: useAttention(section, has.has(section)),
  })).filter(({ asked }) => asked);
  const items = lists
    .flatMap(({ query }): Item[] => query.data ?? [])
    .filter((item) => {
      if (item.section !== "trips") return true;
      if (item.kind === "tablet_silent")
        return tabletStill(item, trips.get(tabletWords(item, now).trip?.id ?? ""));
      const trip = trips.get(item.subject.id);
      return !trip || stillTrue(item, trip);
    });
  return { lists, items, now };
}

const LABELS = {
  trips: "Trips",
  loads: "Loads",
  maintenance: "Maintenance",
  compliance: "Compliance",
  billing: "Billing",
};
const ICONS = {
  trips: "truck",
  loads: "box",
  maintenance: "wrench",
  compliance: "shield",
  billing: "bill",
} as const;

function Needs() {
  const open = useOpenTrips(useCan()("trips.list"));
  const trips = useMemo(() => new Map(open.data?.trips.map((trip) => [trip.id, trip])), [open.data]);
  const { lists, items, now } = useAll(trips);
  const today = dayOf(now);
  if (!lists.length) return null;
  const read = lists.filter(({ query }) => query.data);
  const { now: urgent, rest } = sorted(items);
  const lines = urgent.map((item) => ({ item, ...lineOf(item, trips, today, now) }));
  // What is late already comes before what is about to be.
  lines.sort((a, b) => Number(b.tone === "bad") - Number(a.tone === "bad"));
  return (
    <section className="card list home-needs" aria-labelledby="needs">
      <h2 id="needs">
        {items.length
          ? `${items.length} need${items.length === 1 ? "s" : ""} attention`
          : read.length < lists.length
            ? "Needs attention"
            : "Nothing needs attention"}
      </h2>
      {/* One that can't be read says so, beside those that can. */}
      {lists
        .filter(({ query }) => !query.data || query.error)
        .map(({ section, query }) => (
          <Reading key={section} query={query} what={LABELS[section]}>
            {null}
          </Reading>
        ))}
      <ul>
        {lines.map(({ item, to, title, tone, facts }) => {
          return (
            <li key={item.key} className={`home-need tone-${tone}`}>
              <Icon name={tone === "bad" ? "warn" : "clock"} />
              <p>
                <Link to={to}>{title}</Link> <span className="muted">{facts.filter(Boolean).join(" ")}</span>
              </p>
            </li>
          );
        })}
        {rest.map((some) => (
          <li key={some.kind} className="home-need home-rest">
            <Icon name={ICONS[some.section as keyof typeof ICONS]} />
            <p>
              <Link to={`/${some.section}`}>{togetherSays(some)}</Link>{" "}
              {some.amount ? <span className="muted">{money(some.amount)}</span> : null}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TrucksNow() {
  const may = useCan();
  const allowed = may("trucks.list") && may("trips.list");
  const trucks = useTrucks(allowed);
  const open = useOpenTrips(allowed);
  if (!allowed) return null;
  const counts = trucks.data && open.data && trucksNow(trucks.data, open.data.trips);
  const maps = may("positions.latest");
  const shops = may("maintenance.list");
  const rows: [string, number, string | false][] = counts
    ? [
        ["On the road", counts.moving, maps && "/map"],
        ["At a stop", counts.stopped, maps && "/map"],
        ["Trip planned", counts.planned, "/trips/week"],
        ["No trip", counts.free, "/trips/week"],
        ["Out of service", counts.out, shops && "/maintenance"],
      ]
    : [];
  return (
    <Reading query={trucks.data ? open : trucks} what="Trucks">
      {counts && !!trucks.data?.length && (
        <section className="card" aria-labelledby="home-now">
          <h2 id="home-now">{trucks.data.length === 1 ? "1 truck" : `${trucks.data.length} trucks`}</h2>
          <dl className="facts sums">
            {rows.map(
              ([name, value, to]) =>
                value > 0 && (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{to ? <Link to={to}>{value}</Link> : value}</dd>
                  </div>
                ),
            )}
          </dl>
        </section>
      )}
    </Reading>
  );
}
