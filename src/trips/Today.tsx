import { useQueries } from "@tanstack/react-query";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { stillTrue, tripSays, tripWords, useAttention, useTripItems } from "../attention/attention.js";
import { clock, HOUR, MINUTE, when } from "../time.js";
import { Icon } from "../ui/Icon.js";
import { Reading } from "../ui/Reading.js";
import { TripActions } from "./Actions.js";
import {
  appointment,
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
  const attention = useAttention("trips");
  const from = Math.floor((now - BEFORE) / HOUR) * HOUR;
  const to = from + LENGTH;
  const closed = useTripsBetween(from, to, ["completed"]);
  const today = [...trips.filter((trip) => runsIn(trip, from, to, now)), ...(closed.data?.trips ?? [])];
  const byId = new Map(trips.map((trip) => [trip.id, trip]));
  const items = (attention.data ?? []).filter((item) => {
    const trip = byId.get(item.subject.id);
    return !trip || stillTrue(item, trip);
  });
  const listed = new Set(items.map((item) => item.subject.id));
  const dueOut = may("trips.dispatch")
    ? trips.filter((trip) => isDueOut(trip, now) && !listed.has(trip.id))
    : [];
  const others = trips.filter(
    (trip) => !listed.has(trip.id) && needsSomeone(trip, now) && !dueOut.includes(trip),
  );
  const start = (trip: Trip) => span(trip, now)?.from ?? 0;
  return (
    <>
      {more && <p className="old">There are more open trips than this page can show.</p>}
      <div className="today">
        <section className="card list" aria-labelledby="needs">
          <h2 id="needs">
            {!attention.data || items.length
              ? `${attention.data ? `${items.length} need${items.length === 1 ? "s" : ""}` : "What needs"} you`
              : "Nothing needs you"}
          </h2>
          <Reading query={attention} what="What needs you">
            <ul>
              {items.map((item) => {
                const trip = byId.get(item.subject.id);
                const { title, tone, more: why } = tripWords(item, trip, now);
                return (
                  <Need
                    key={item.key}
                    id={item.subject.id}
                    title={title}
                    tone={tone}
                    now={now}
                    trip={trip}
                    why={why}
                  >
                    {trip ? undefined : item.subject.label}
                  </Need>
                );
              })}
            </ul>
            {!items.length && (
              <p className="muted">
                {others.length || dueOut.length
                  ? "The trips below may still be worth knowing about."
                  : "No trip is late, held up or waiting to leave."}
              </p>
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
              <h2 className="next">To keep an eye on</h2>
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
            <Axis from={from} to={to} now={now} />
            <ul className="lanes">
              {lanes(today, now).map((lane) => (
                <LaneRow key={lane.id} lane={lane} from={from} to={to} now={now} />
              ))}
            </ul>
            {!today.length && <p className="muted">No trip runs in these hours.</p>}
          </section>
          <NothingNext trips={trips} />
        </div>
      </div>
    </>
  );
}

function Need(props: {
  id: string;
  title: string;
  tone: Tone;
  why?: string;
  trip?: Trip;
  now: number;
  children?: string;
}) {
  const { id, title, tone, why, trip, now, children } = props;
  const stop = trip && currentStop(trip);
  const facts = trip
    ? [
        `${trip.tripNumber}, ${crew(trip.drivers)}${trip.truck ? ` in truck ${trip.truck.unitNumber}` : ""}.`,
        stop?.actualArrival
          ? `There since ${when(stop.actualArrival, stop.timezone, now)}.`
          : stop?.eta && `ETA ${when(stop.eta, stop.timezone, now)}.`,
        stop && appointment(stop, now) && `${appointment(stop, now)}.`,
        why,
      ]
    : [`${children}.`, why];
  return (
    <li className={`need tone-${tone}`}>
      <span className="mark">
        <Icon name={tone === "bad" ? "warn" : "clock"} />
      </span>
      <div>
        <h3>
          <Link to={`/trips/${id}`}>{title}</Link>
        </h3>
        <p className="muted">{facts.filter(Boolean).join(" ")}</p>
        {trip && <TripActions trip={trip} />}
      </div>
    </li>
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
    <li>
      <i className="due" /> Appointment
    </li>
  </ul>
);

const at = (time: number, from: number, to: number) => `${((time - from) / (to - from)) * 100}%`;

function Axis({ from, to, now }: { from: number; to: number; now: number }) {
  const hours = [];
  for (let hour = from; hour < to; hour += 2 * HOUR) hours.push(hour);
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

function LaneRow({ lane, from, to, now }: { lane: Lane; from: number; to: number; now: number }) {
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
  return (
    <li ref={ref} className="lane">
      <Link to={`/trips/${trip.id}`}>
        <strong>{crew(trip.drivers)}</strong>
        <span className="muted">
          {lane.truck?.unitNumber ?? "No truck"}
          {left && `, ${left}`}
        </span>
        <span className={`say tone-${tone}`}>{title}</span>
      </Link>
      <div className="track" aria-hidden="true">
        <i className="now" style={{ left: at(now, from, to) }} />
        {lane.trips.map((t, i) => (
          <Bars key={t.id} trip={t} plan={plans[i]?.data} from={from} to={to} now={now} />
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
  now: number;
}) {
  const { trip, plan, from, to, now } = props;
  const { tone } = tripSays(trip, useTripItems().get(trip.id), now, plan);
  const within = (time: number) => time >= from && time <= to;
  return (
    <div className={`bars tone-${tone}`}>
      {segments(trip, plan, now)
        .filter((s) => s.to > from && s.from < to)
        .map((s, i, all) => {
          const start = Math.max(s.from, from);
          const end = Math.min(s.to, to);
          const style: CSSProperties = { left: at(start, from, to), width: at(from + end - start, from, to) };
          return (
            <span
              key={`${s.kind}${s.from}`}
              className={`seg ${s.kind}${s.estimated ? " estimated" : ""}`}
              style={style}
              title={`${s.label}, ${clock(s.from)} to ${clock(s.to)}${s.estimated ? ", estimated" : ""}`}
            >
              {end - start > 60 * MINUTE && all[i - 1]?.label !== s.label && s.label}
            </span>
          );
        })}
      {(trip.stops ?? []).map((stop) => {
        const due = stop.appointmentStart ? Date.parse(stop.appointmentStart) : Number.NaN;
        return (
          !stop.skipped &&
          within(due) && (
            <i
              key={stop.id}
              className="due"
              style={{ left: at(due, from, to) }}
              title={`${place(stop)}, ${appointment(stop, now)}`}
            />
          )
        );
      })}
    </div>
  );
}

/** Trucks that could take work: on no open trip, or finishing one with nothing after it. */
function NothingNext({ trips }: { trips: Trip[] }) {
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
        const free = isAt(last) ? `In ${place(last)} now` : `${place(last)}, ${when(end, undefined, now)}`;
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
