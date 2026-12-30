import { useQueries } from "@tanstack/react-query";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  BESIDE,
  type Item,
  stillTrue,
  tabletStill,
  tabletWords,
  tripSays,
  tripWords,
  useAttention,
  useTripItems,
} from "../attention/attention.js";
import { clock, HOUR, when } from "../time.js";
import { NeedRow } from "../ui/NeedRow.js";
import { Reading } from "../ui/Reading.js";
import { TripActions } from "./Actions.js";
import { ConfirmActions, useToConfirm } from "./Changes.js";
import {
  appointment,
  type Block,
  blocks,
  crew,
  currentStop,
  headline,
  isAt,
  isDueOut,
  isOpen,
  type Lane,
  lanes,
  leftToDrive,
  needsSomeone,
  place,
  routeName,
  runsIn,
  segments,
  span,
  standing,
  type Tone,
  type Trip,
} from "./model.js";
import {
  useCan,
  useHours,
  useNow,
  useOpenTrips,
  usePlanQuery,
  useTripsBetween,
  useTrucks,
} from "./queries.js";

const BEFORE = 6 * HOUR;
const LENGTH = 16 * HOUR;
/** Trips missing their miles that are shown before the rest are asked for. */
const FEW = 10;

export function Today() {
  const open = useOpenTrips();
  return (
    <Reading query={open} what="Trips">
      {open.data && <Board trips={open.data.trips} more={open.data.more} />}
    </Reading>
  );
}

function Board({ trips, more }: { trips: Trip[]; more: boolean }) {
  const now = useNow();
  const may = useCan();
  const [allMiles, setAllMiles] = useState(false);
  const attention = useAttention("trips");
  const mine = new Set((useToConfirm().data ?? []).map((one) => `${one.tripId} ${one.driver.id}`));
  const earliest = Math.floor((now - BEFORE) / HOUR) * HOUR;
  const to = earliest + LENGTH;
  const closed = useTripsBetween(earliest, to, ["completed"]);
  const today = [...trips.filter((trip) => runsIn(trip, earliest, to, now)), ...(closed.data?.trips ?? [])];
  // The line starts where the first truck does, so that a quiet morning takes no room from the rest.
  // A late truck's missed appointment comes before its arrival, and has to show. Until the trips that are
  // over are read it starts as early as it can, so that the rows don't move twice.
  const first = Math.min(
    now - HOUR,
    ...today.flatMap((trip) => [
      span(trip, now)?.from ?? now,
      ...(trip.stops ?? []).flatMap(({ skipped, appointmentStart }) =>
        skipped || !appointmentStart ? [] : [Date.parse(appointmentStart)],
      ),
    ]),
  );
  const from = closed.isPending ? earliest : Math.max(earliest, Math.floor(first / HOUR) * HOUR);
  const byId = new Map(trips.map((trip) => [trip.id, trip]));
  const items = (attention.data ?? []).filter((item) => {
    if (item.kind === "tablet_silent")
      return tabletStill(item, byId.get(tabletWords(item, now).trip?.id ?? ""));
    const trip = byId.get(item.subject.id);
    return !trip || stillTrue(item, trip);
  });
  // A company that never entered miles can have hundreds of these, all less urgent than the rest.
  const lacking = items.filter(({ kind }) => kind === "trip_miles_missing");
  const hidden = new Set(allMiles || lacking.length <= FEW + 1 ? [] : lacking.slice(FEW));
  // A trip whose driver has yet to confirm a change can need dispatching, or be at risk, all the same.
  const listed = new Set(items.filter(({ kind }) => !BESIDE.has(kind)).map((item) => item.subject.id));
  const dueOut = may("trips.dispatch")
    ? trips.filter((trip) => isDueOut(trip, now) && !listed.has(trip.id))
    : [];
  const others = trips.filter(
    (trip) => !listed.has(trip.id) && needsSomeone(trip, now) && !dueOut.includes(trip),
  );
  // Said only once the list is read: until then "At risk" says what the trips under it are.
  const onlyRisk = !!attention.data && !items.length && !dueOut.length && others.length > 0;
  const start = (trip: Trip) => span(trip, now)?.from ?? 0;
  return (
    <>
      {more && <p className="old">Not all open trips are shown.</p>}
      <div className="today">
        <section className="card list" aria-labelledby="needs">
          <h2 id="needs">
            {items.length
              ? `${items.length} need${items.length === 1 ? "s" : ""} attention`
              : !attention.data
                ? "Needs attention"
                : // Trips are late for somebody who can't put them right, too.
                  onlyRisk
                  ? `${others.length} at risk`
                  : "Nothing needs attention"}
          </h2>
          <Reading query={attention} what="Needs attention">
            <ul>
              {items.map((item) => {
                if (hidden.has(item)) return null;
                if (item.kind === "tablet_silent")
                  return <QuietTablet key={item.key} item={item} trips={byId} now={now} />;
                const trip = byId.get(item.subject.id);
                // Its row says already where it is due, and when.
                const {
                  title,
                  tone,
                  more: why,
                } = trip && item.kind === "trip_dispatch_due"
                  ? { ...headline(trip, now), more: "" }
                  : tripWords(item, trip, now);
                const driver = item.kind === "trip_unconfirmed" ? item.related[0] : undefined;
                // Whoever drives it says so themselves, on the card at the top.
                const own = driver && mine.has(`${item.subject.id} ${driver.id}`);
                return (
                  <Need
                    key={item.key}
                    id={item.subject.id}
                    title={own ? title.replace(`${driver.label} hasn't`, "You haven't") : title}
                    tone={tone}
                    now={now}
                    trip={trip}
                    why={why}
                    unconfirmed={own ? undefined : driver}
                  >
                    {trip ? undefined : item.subject.label}
                  </Need>
                );
              })}
            </ul>
            {hidden.size > 0 && (
              <button type="button" className="button quiet" onClick={() => setAllMiles(true)}>
                Show {hidden.size} more missing miles
              </button>
            )}
            {!items.length && !others.length && !dueOut.length && (
              <p className="muted">No late, delayed or waiting trips.</p>
            )}
          </Reading>
          {dueOut.length > 0 && (
            <>
              <h2 className="next">Dispatch soon</h2>
              <ul>
                {dueOut
                  .sort((a, b) => start(a) - start(b))
                  .map((trip) => (
                    <Need key={trip.id} id={trip.id} {...headline(trip, now)} now={now} trip={trip} />
                  ))}
              </ul>
            </>
          )}
          {others.length > 0 && (
            <>
              {!onlyRisk && <h2 className="next">At risk</h2>}
              <ul>
                {others.map((trip) => (
                  <Need key={trip.id} id={trip.id} {...headline(trip, now)} now={now} trip={trip} />
                ))}
              </ul>
            </>
          )}
        </section>
        <div>
          <section className="card list" aria-labelledby="trucks-today">
            <div className="split">
              <h2 id="trucks-today">Trucks today</h2>
              <Legend />
            </div>
            <Lanes rows={lanes(today, now)} from={from} to={to} now={now} />
            {!today.length && <p className="muted">No trips.</p>}
          </section>
          <NothingNext trips={trips} />
        </div>
      </div>
    </>
  );
}

/** Calling the driver comes first. With no trip under way, the tablet itself is what is left to see to. */
function QuietTablet({ item, trips, now }: { item: Item; trips: Map<string, Trip>; now: number }) {
  const { title, facts, trip } = tabletWords(item, now);
  const known = trip && trips.get(trip.id);
  return (
    <NeedRow
      to={trip ? `/trips/${trip.id}` : "/settings/tablets"}
      title={title}
      tone={trip ? "watch" : "quiet"}
      facts={facts}
    >
      {known && <TripActions trip={known} />}
    </NeedRow>
  );
}

function Need(props: {
  id: string;
  title: string;
  tone: Tone;
  why?: string;
  trip?: Trip;
  now: number;
  /** The driver who hasn't confirmed, where that is what it is about. */
  unconfirmed?: { id: string; label: string } | undefined;
  children?: string;
}) {
  const { id, title, tone, why, trip, now, unconfirmed, children } = props;
  const stop = trip && currentStop(trip);
  const facts = trip
    ? [
        `${trip.tripNumber}, ${crew(trip.drivers)}${trip.truck ? ` in truck ${trip.truck.unitNumber}` : ""}.`,
        stop?.actualArrival
          ? `Arrived ${when(stop.actualArrival, stop.timezone, now)}.`
          : stop?.eta && `ETA ${when(stop.eta, stop.timezone, now)}.`,
        stop &&
          appointment(stop, now, stop.actualArrival ?? stop.eta) &&
          `${appointment(stop, now, stop.actualArrival ?? stop.eta)}.`,
        why,
      ]
    : [`${children}.`, why];
  return (
    <NeedRow to={`/trips/${id}`} title={title} tone={tone} facts={facts}>
      {unconfirmed ? (
        <ConfirmActions tripId={id} driver={{ id: unconfirmed.id, name: unconfirmed.label }} />
      ) : (
        trip && <TripActions trip={trip} />
      )}
    </NeedRow>
  );
}

const Legend = () => (
  <ul className="legend" aria-hidden="true">
    {["loaded", "empty", "stop", "rest"].map((kind) => (
      <li key={kind}>
        <i className={`seg ${kind}`} />
        {{ loaded: "Loaded", empty: "Empty", stop: "At a stop", rest: "Break or rest, estimated" }[kind]}
      </li>
    ))}
    <li className="several">
      <i className="seg stop">3</i> Several stops
    </li>
    <li>
      <i className="due" /> Appointment
    </li>
  </ul>
);

const at = (time: number, from: number, to: number) => `${((time - from) / (to - from)) * 100}%`;

function Axis(props: { from: number; to: number; width: number; now: number }) {
  const { from, to, width, now } = props;
  const hours = [];
  for (let hour = from; hour < to; hour += 2 * HOUR)
    // The time now takes the place of an hour it would cover.
    if (((hour - now) / (to - from)) * width < -68 || ((hour - now) / (to - from)) * width > 36)
      hours.push(hour);
  return (
    <div className="lane axis" aria-hidden="true">
      <span />
      <div className="track">
        {hours.map((hour) => (
          <span key={hour} style={{ left: at(hour, from, to) }}>
            {clock(hour).replace(":00", "")}
          </span>
        ))}
        <b style={{ left: at(now, from, to) }}>{clock(now)}</b>
      </div>
    </div>
  );
}

/** Every truck's line. On its own, so that measuring it draws nothing else on the page again. */
function Lanes({ rows, from, to, now }: { rows: Lane[]; from: number; to: number; now: number }) {
  const list = useRef<HTMLUListElement>(null);
  // How wide the lines are decides what can be told apart on them. The first row alone is
  // enough to know, so a big fleet's are drawn once.
  const [width, setWidth] = useState(0);
  const any = rows.length > 0;
  useLayoutEffect(() => {
    if (!list.current || !any) return;
    const measure = () => setWidth(list.current?.querySelector(".track")?.clientWidth || 1);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(list.current);
    return () => watch.disconnect();
  }, [any]);
  return (
    <>
      <Axis from={from} to={to} width={width} now={now} />
      <ul className="lanes" ref={list}>
        {(width ? rows : rows.slice(0, 1)).map((lane) => (
          <LaneRow key={lane.id} lane={lane} from={from} to={to} width={width} now={now} />
        ))}
      </ul>
    </>
  );
}

/** Whether a row has come into view, so that a big fleet's plans are only asked for as they are read. */
function useSeen() {
  const ref = useRef<HTMLLIElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!ref.current || seen) return;
    const watch = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setSeen(true),
      {
        rootMargin: "200px",
      },
    );
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, [seen]);
  return { ref, seen };
}

function LaneRow(props: { lane: Lane; from: number; to: number; width: number; now: number }) {
  const { lane, from, to, width, now } = props;
  const { ref, seen } = useSeen();
  const planOf = usePlanQuery();
  const hours = useHours();
  const items = useTripItems();
  const plans = useQueries({ queries: lane.trips.map((trip) => planOf(trip, seen)) });
  const trip =
    lane.trips.find((t) => t.status === "in_transit") ?? lane.trips.find(isOpen) ?? lane.trips.at(-1);
  if (!trip) return null;
  const plan = plans[lane.trips.indexOf(trip)]?.data;
  const { title, tone } = tripSays(trip, items.get(trip.id), now, plan);
  const left = leftToDrive(trip.drivers.map(({ id }) => hours.data?.get(id)?.now));
  const guessed = trip.drivers.some(({ id }) => hours.data?.get(id)?.estimate);
  return (
    <li ref={ref} className="lane">
      <Link to={`/trips/${trip.id}`}>
        <strong>{crew(trip.drivers)}</strong>
        <span className="muted">
          {lane.truck?.unitNumber ?? "No truck"}
          {left && `, ${left}${guessed ? " (estimated)" : ""}`}
        </span>
        <span className={`say tone-${tone}`}>{title}</span>
      </Link>
      <div className="track" aria-hidden="true">
        <i className="now" style={{ left: at(now, from, to) }} />
        {lane.trips.map((t, i) => (
          <Bars key={t.id} trip={t} plan={plans[i]?.data} from={from} to={to} width={width} now={now} />
        ))}
      </div>
    </li>
  );
}

function Bars(props: {
  trip: Trip;
  plan: Parameters<typeof segments>[1];
  from: number;
  to: number;
  width: number;
  now: number;
}) {
  const { trip, plan, from, to, width, now } = props;
  const { tone } = tripSays(trip, useTripItems().get(trip.id), now, plan);
  const pixels = (time: number) => (time / (to - from)) * width;
  const drawn = blocks(segments(trip, plan, now), from, to, width);
  // Appointments too close to tell apart are one mark, which says them all.
  const dues = (trip.stops ?? [])
    .flatMap((stop) =>
      stop.skipped || !stop.appointmentStart ? [] : [{ stop, due: Date.parse(stop.appointmentStart) }],
    )
    .filter(({ due }) => due >= from && due <= to)
    .sort((a, b) => a.due - b.due)
    .reduce<{ due: number; says: string[] }[]>((lines, { stop, due }) => {
      const says = `${place(stop, trip)}, ${appointment(stop, now)}`;
      const last = lines.at(-1);
      if (last && pixels(due - last.due) < 6) last.says.push(says);
      else lines.push({ due, says: [says] });
      return lines;
    }, []);
  /** What the last label said: a drive that goes on past now isn't named twice. */
  let said: Block | undefined;
  return (
    <div className={`bars tone-${tone}${trip.status === "completed" ? " over" : ""}`}>
      {drawn.map((block, i) => {
        const room = pixels(block.to - block.from);
        const style: CSSProperties = {
          left: at(block.from, from, to),
          width: at(from + block.to - block.from, from, to),
        };
        const label = block.stops
          ? room >= 56
            ? block.label
            : room >= 10 && block.stops
          : room >= 48 && !(said?.label === block.label && drawn[i - 1] === said) && block.label;
        if (label) said = block;
        return (
          <span
            key={`${block.kind}${block.from}`}
            className={`seg ${block.kind}${block.stops ? ` several${room < 18 ? " tight" : ""}` : ""}${block.estimated ? " estimated" : ""}`}
            style={style}
            title={block.parts
              .map((s) => `${s.label}, ${clock(s.from)} to ${clock(s.to)}${s.estimated ? ", estimated" : ""}`)
              .join("\n")}
          >
            {label && <span>{label}</span>}
          </span>
        );
      })}
      {dues.map(({ due, says }) => (
        <i key={due} className="due" style={{ left: at(due, from, to) }} title={says.join("\n")} />
      ))}
    </div>
  );
}

/** Trucks that could take work: on no open trip, or finishing one with nothing after it. */
export function NothingNext({ trips }: { trips: Trip[] }) {
  const trucks = useTrucks();
  if (!trucks.data) return null;
  const now = Date.now();
  const rows: { truck: (typeof trucks.data)[number]; free: string; route?: string; order: number }[] =
    trucks.data
      .filter((truck) => !truck.outOfService)
      .flatMap((truck) => {
        const open = trips.filter((trip) => trip.truck?.id === truck.id && isOpen(trip));
        if (open.length > 1) return [];
        const trip = open[0];
        if (!trip) return [{ truck, free: "Free now", order: 0 }];
        const last = trip.stops?.filter((stop) => !stop.skipped).at(-1);
        const end = span(trip, now)?.to;
        if (!last || !end || trip.status === "planned") return [];
        const free = isAt(last)
          ? `${standing(last, trip)} now`
          : `${place(last, trip)}, ${when(end, last.timezone, now)}`;
        return [{ truck, free, route: routeName(trip), order: end }];
      })
      .sort((a, b) => a.order - b.order);
  if (!rows.length) return null;
  return (
    <details className="card list">
      <summary>
        <h2>
          {rows.length} truck{rows.length === 1 ? "" : "s"} with nothing next
        </h2>
      </summary>
      <ul>
        {rows.map(({ truck, free, route }) => (
          <li key={truck.id} className="split">
            <span>
              <strong>{truck.unitNumber}</strong> {route && <span className="muted">{route}</span>}
            </span>
            <span className="muted">{free}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
