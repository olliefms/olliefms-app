import { reach } from "@olliefms/sdk";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { useMe, useOnline, useTitle } from "../app.js";
import {
  type Item,
  stillTrue,
  tabletStill,
  tabletWords,
  useAttention,
  useCountedSections,
} from "../attention/attention.js";
import { Aging } from "../billing/BillingSection.js";
import { money } from "../loads/model.js";
import { sectionsFor } from "../sections.js";
import { dayOf } from "../time.js";
import type { Trip } from "../trips/model.js";
import { useCan, useNow, useOpenTrips, useOwnTrips, useSeesStops, useTrucks } from "../trips/queries.js";
import { Icon } from "../ui/Icon.js";
import { Reading } from "../ui/Reading.js";
import { labelOf, lineOf, sorted, togetherSays, trucksNow } from "./model.js";
import { Performance } from "./Performance.js";

/** Everything that needs somebody, whatever section it is in, and how the company is doing. */
export function HomePage() {
  useTitle("Home");
  // Opened with no connection, only what the browser keeps can be here. What was read before it went stays.
  const online = useOnline();
  const [asks, setAsks] = useState(online);
  useEffect(() => {
    if (online) setAsks(true);
  }, [online]);
  const open = useOpenTrips(useCan()("trips.list"));
  const trips = useMemo(() => new Map(open.data?.trips.map((trip) => [trip.id, trip])), [open.data]);
  const all = useAll(trips);
  // Unknown until every list is read.
  const listed = all.lists.every(({ query }) => query.data)
    ? new Set(all.items.map(({ kind }) => kind))
    : undefined;
  return (
    <>
      <h1>Home</h1>
      <div className="today home-now">
        <Needs {...all} trips={trips} />
        <div>
          {asks && <TrucksNow />}
          {asks && <Aging />}
        </div>
      </div>
      {asks && <Performance listed={listed} />}
    </>
  );
}

/** The sections whose lists come together here, in the order they are read. */
const LISTS = ["trips", "loads", "maintenance", "compliance", "billing", "expenses"] as const;

/**
 * Each section's own list, for those this person has. What one shows, its section shows too. A person's own trips
 * are no fleet's, and fuel tax returns are among compliance, also for somebody who sees nothing else of it.
 */
function useAll(trips: Map<string, Trip>) {
  const me = useMe();
  const now = useNow();
  const counted = useCountedSections();
  const has = useMemo(() => {
    const ids = new Set(sectionsFor(me).map(({ id }) => id));
    if (reach(me, "trips.list") === "own") ids.delete("trips");
    if (ids.has("fuel-tax")) ids.add("compliance");
    // Not for whoever only reads them, and a server from before it had this list would refuse to be asked.
    if (!counted?.has("expenses")) ids.delete("expenses");
    return ids;
  }, [me, counted]);
  // Always the same ones, so always as many hooks.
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
  return { lists, items, now, counted: !!counted };
}

const LABELS = {
  trips: "Trips",
  loads: "Loads",
  maintenance: "Maintenance",
  compliance: "Compliance",
  billing: "Billing",
  expenses: "Expenses",
};
const ICONS = {
  trips: "truck",
  loads: "box",
  maintenance: "wrench",
  compliance: "shield",
  billing: "bill",
  expenses: "card",
} as const;

function Needs(props: ReturnType<typeof useAll> & { trips: Map<string, Trip> }) {
  const { lists, items, now, trips, counted } = props;
  const today = dayOf(now);
  if (!lists.length) return null;
  const read = lists.filter(({ query }) => query.data);
  const failed = lists.filter(({ query }) => query.error);
  const unread = lists.filter(({ query }) => !query.data && !query.error);
  const { now: urgent, rest } = sorted(items);
  const lines = urgent.map((item) => ({ item, ...lineOf(item, trips, today, now) }));
  // What is late already comes before what is about to be.
  lines.sort((a, b) => Number(b.tone === "bad") - Number(a.tone === "bad"));
  return (
    <section className="card list home-needs" aria-labelledby="needs">
      <h2 id="needs">
        {items.length
          ? `${items.length} need${items.length === 1 ? "s" : ""} attention`
          : read.length < lists.length || !counted
            ? "Needs attention"
            : "Nothing needs attention"}
      </h2>
      {/* What can't be read is said once, beside what can. */}
      {failed.length > 0 ? (
        <Reading
          query={{
            data: failed.every(({ query }) => query.data) || undefined,
            error: failed[0]?.query.error ?? null,
            dataUpdatedAt: Math.min(...failed.map(({ query }) => query.dataUpdatedAt)),
            refetch: () => failed.map(({ query }) => query.refetch()),
          }}
          what={failed
            .map(({ section }, i) => (i ? LABELS[section].toLowerCase() : LABELS[section]))
            .join(", ")}
        >
          {null}
        </Reading>
      ) : (
        unread.length > 0 && (
          <p className="muted" role="status">
            Reading what needs attention…
          </p>
        )
      )}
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
              <Link
                to={
                  some.only
                    ? lineOf(some.only, trips, today, now).to
                    : some.kind === "ifta_return_due"
                      ? "/fuel-tax"
                      : `/${some.section}`
                }
              >
                {togetherSays(some)}
              </Link>{" "}
              <span className="muted">
                {[some.only && labelOf(some.only), some.amount ? money(some.amount) : ""]
                  .filter(Boolean)
                  .join(", ")}
              </span>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TrucksNow() {
  const may = useCan();
  // With only their own trips read, the other trucks would all seem to stand idle.
  const own = useOwnTrips();
  const stops = useSeesStops();
  const allowed = may("trucks.list") && may("trips.list") && !own;
  const trucks = useTrucks(allowed);
  const open = useOpenTrips(allowed);
  // Of a fleet with more trips than are read at once, nobody can tell here which trucks are free.
  if (!allowed || open.data?.more) return null;
  const counts = trucks.data && open.data && trucksNow(trucks.data, open.data.trips);
  const maps = may("positions.latest");
  const shops = may("maintenance.list");
  const rows: [string, number, string | false][] = counts
    ? [
        [stops ? "On the road" : "On a trip", counts.moving, maps && "/map"],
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
