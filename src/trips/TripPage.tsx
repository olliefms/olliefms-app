import { OllieApiError } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Link } from "react-router";
import { useInstall, useTitle } from "../app.js";
import { tripSays, useTripItems } from "../attention/attention.js";
import { FleetLink } from "../fleet/pages.js";
import { MapFrame } from "../map/MapFrame.js";
import { OLD } from "../map/MapPage.js";
import type { Scene } from "../map/provider.js";
import { ago, DAY, duration, MINUTE, when } from "../time.js";
import { Reading } from "../ui/Reading.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { TripActions } from "./Actions.js";
import { Miles, TripMiles } from "./Miles.js";
import {
  appointment,
  beforeRest,
  crew,
  currentStop,
  type HoursPlan,
  headline,
  isOpen,
  leftToDrive,
  loadsOf,
  maySkip,
  place,
  routeName,
  STATUS,
  type Stop,
  stopTitle,
  type Trip,
} from "./model.js";
import {
  useCan,
  useFacilities,
  useHolds,
  useHours,
  useNow,
  useOpenTrips,
  usePlanQuery,
  usePositions,
  useTrip,
} from "./queries.js";

export function TripPage({ id, back }: { id: string; back: () => void }) {
  const query = useTrip(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data)
    return (
      <>
        <h1>There's no such trip</h1>
        <p className="lead">It may have been deleted, or the address is wrong.</p>
        <button type="button" className="button" onClick={back}>
          Go to Trips
        </button>
      </>
    );
  return (
    <>
      <p>
        <Link to="/trips">Trips</Link>
      </p>
      <Reading query={query} what="Trip">
        {query.data && <Detail trip={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ trip }: { trip: Trip }) {
  const now = useNow();
  const planOf = usePlanQuery();
  const plan = useQuery(planOf(trip)).data;
  const { title, tone } = tripSays(trip, useTripItems().get(trip.id), now, plan);
  useTitle(`${trip.tripNumber}, ${title}`);
  return (
    <>
      <header className="top">
        <div>
          <p className="muted">
            {trip.tripNumber}, {crew(trip.drivers)}
            {trip.truck && ` in truck ${trip.truck.unitNumber}`}. {STATUS[trip.status]}.
          </p>
          <h1 className={`say tone-${tone}`}>{title}</h1>
        </div>
        <div>
          <TripActions trip={trip} full />
        </div>
      </header>
      <div className="trip">
        <div>
          <Progress trip={trip} plan={plan} now={now} />
          <OnBoard trip={trip} />
          <CheckCalls trip={trip} now={now} />
        </div>
        <div>
          <TripMap trip={trip} now={now} />
          <Hours trip={trip} plan={plan} />
          <Running trip={trip} />
        </div>
      </div>
    </>
  );
}

type Row =
  | { kind: "stop"; stop: Stop; planned?: HoursPlan["stops"][number] }
  | { kind: "rest"; event: HoursPlan["events"][number] }
  | { kind: "now" };
const RESTS: Partial<Record<HoursPlan["events"][number]["type"], string>> = {
  break: "Break",
  rest: "Rest",
  split_rest: "Split rest in the sleeper",
  recap: "Wait for hours",
  restart: "34-hour restart",
};

/** The stops in order, with the breaks the drivers will need and where the truck is now between them. */
function rowsOf(trip: Trip, plan: HoursPlan | undefined): Row[] {
  const rests = (plan?.events ?? []).filter((event) => RESTS[event.type]);
  const current = currentStop(trip);
  const rows: Row[] = [];
  let next = 0;
  for (const stop of trip.stops ?? []) {
    const planned = plan?.stops.find((s) => s.tripStopId === stop.id);
    if (stop === current && trip.status === "in_transit" && !stop.actualArrival) rows.push({ kind: "now" });
    if (planned)
      for (
        let event = rests[next];
        event && Date.parse(event.from) < Date.parse(planned.arriveAt);
        event = rests[++next]
      )
        rows.push({ kind: "rest", event });
    rows.push({ kind: "stop", stop, ...(planned ? { planned } : {}) });
  }
  for (const event of rests.slice(next)) rows.push({ kind: "rest", event });
  return rows;
}

function Progress({ trip, plan, now }: { trip: Trip; plan: HoursPlan | undefined; now: number }) {
  const positions = usePositions();
  const maySee = useCan()("positions.latest");
  const seen = positions.data?.find((p) => p.truck.id === trip.truck?.id)?.position;
  const rows = rowsOf(trip, plan);
  if (!rows.length)
    return (
      <section className="card">
        {trip.stops ? "This trip has no stops yet." : "Your access doesn't include a trip's stops."}
      </section>
    );
  return (
    <section className="card list" aria-labelledby="progress">
      <h2 id="progress">Plan and progress</h2>
      <ol className="steps">
        {rows.map((row) => {
          if (row.kind === "now")
            return (
              <li key="now" className="step here" aria-current="step">
                <span className="time">Now</span>
                <i />
                <div>
                  <strong>On the way</strong>
                  {maySee && (
                    <p className="muted">
                      {seen
                        ? `Truck seen ${ago(seen.recordedAt, now)}${seen.speedMph === null ? "" : `, ${Math.round(seen.speedMph)} mph`}`
                        : "The truck has not reported where it is"}
                    </p>
                  )}
                </div>
              </li>
            );
          if (row.kind === "rest")
            return (
              <li key={row.event.from} className="step rest">
                <span className="time">{when(row.event.from, undefined, now)}</span>
                <i />
                <div>
                  <strong>
                    {RESTS[row.event.type]},{" "}
                    {duration((Date.parse(row.event.to) - Date.parse(row.event.from)) / MINUTE)}
                  </strong>
                  <p className="muted">Estimated from the hours left</p>
                </div>
              </li>
            );
          return <StopStep key={row.stop.id} trip={trip} stop={row.stop} planned={row.planned} now={now} />;
        })}
      </ol>
      {plan && <p className="muted">{plan.notice}</p>}
    </section>
  );
}

function StopStep(props: { trip: Trip; stop: Stop; planned?: HoursPlan["stops"][number]; now: number }) {
  const { trip, stop, planned, now } = props;
  const zone = stop.timezone;
  const time = stop.actualArrival ?? stop.eta ?? planned?.arriveAt ?? stop.appointmentStart;
  const source = stop.actualArrival ? "" : stop.eta ? "ETA" : planned ? "Estimated" : time ? "Due" : "";
  const left = planned && leftToDrive(planned.hoursOnArrival);
  // The people on the road said one time and their hours say a later one: worth a call.
  const doubt =
    stop.eta &&
    planned &&
    !stop.actualArrival &&
    Date.parse(planned.arriveAt) - Date.parse(stop.eta) > 15 * MINUTE;
  const facts = [
    stop.skipped && "Skipped",
    stop.actualDeparture && `Left ${when(stop.actualDeparture, zone, now)}`,
    stop.lateMinutes ? `Arrived ${duration(stop.lateMinutes)} late` : "",
    !stop.actualDeparture && !stop.skipped && appointment(stop, now),
    !stop.actualArrival && planned && planned.miles > 0 && `${Math.round(planned.miles)} miles`,
    !stop.actualArrival && left && `${left} on arrival`,
  ];
  const late = !stop.actualArrival && !!stop.runningLateMinutes;
  const planLate = !stop.actualArrival && !doubt && !late && planned ? planned.lateMinutes : 0;
  return (
    <li
      className={`step${stop.actualDeparture ? " done" : ""}${stop.actualArrival && !stop.actualDeparture ? " here" : ""}`}
    >
      <span className={`time${late ? " late" : ""}`}>
        {source && <small>{source} </small>}
        {time ? when(time, zone, now) : "No time"}
      </span>
      <i />
      <div>
        <strong>{stopTitle(stop)}</strong>
        <p className="muted">
          {[stop.load?.loadNumber, stop.facility && `${stop.facility.city}, ${stop.facility.state}`, ...facts]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {late && <p className="late">{duration(stop.runningLateMinutes ?? 0)} late</p>}
        {planLate > 0 && <p className="late">About {duration(planLate)} late with the hours left</p>}
        {doubt && <p className="late">With the hours left, about {when(planned.arriveAt, zone, now)}</p>}
        {stop.load?.specialInstructions && !stop.actualDeparture && <p>{stop.load.specialInstructions}</p>}
        <Skip trip={trip} stop={stop} />
      </div>
    </li>
  );
}

/** Passes a stop by, or takes that back: until the truck has reached it, or one after it. */
function Skip({ trip, stop }: { trip: Trip; stop: Stop }) {
  const { client } = useInstall().session;
  if (!useHolds()("stops:write") || !maySkip(trip, stop)) return null;
  const at = place(stop);
  const { skipped } = stop;
  const others = trip.stops?.filter((s) => s.id !== stop.id && !s.skipped) ?? [];
  // A trip ends with its last stop, unless that is only a point on the way.
  const last =
    others.length > 0 && others.every((s) => s.actualDeparture) && others.at(-1)?.type !== "waypoint";
  const words = skipped
    ? `The truck is to go there after all.${trip.status === "delivered" ? " The trip is under way again. A next trip that was sent out stays sent out." : ""}`
    : [
        "The truck drives past it. Miles that were entered, which pay goes by, stay as they are.",
        stop.load &&
          `Load ${stop.load.loadNumber} still needs it, unless the load is off: put the stop on another trip.`,
        last &&
          "It is the last one left, so the trip then counts as delivered, and the next one planned for the truck or driver is sent out.",
      ]
        .filter(Boolean)
        .join(" ");
  return (
    <Opens
      about={at}
      sheet={(close) => (
        <Sure
          title={skipped ? `Go to ${at} after all?` : `Skip ${at}?`}
          submit={skipped ? "Put it back" : "Skip it"}
          dismiss="Cancel"
          words={words}
          done={skipped ? `${at} is back on the trip.` : `${at} is skipped.`}
          change={(idempotencyKey) =>
            client.trips.updateStop(trip.id, stop.id, { skipped: !skipped }, { idempotencyKey })
          }
          reads={["trips", "plans", "loads", "attention"]}
          close={close}
        />
      )}
    >
      {skipped ? "Don't skip" : "Skip"}
    </Opens>
  );
}

function Hours({ trip, plan }: { trip: Trip; plan: HoursPlan | undefined }) {
  const hours = useHours();
  const may = useCan();
  if (!isOpen(trip) || !trip.drivers.length || !may("hos.available")) return null;
  return (
    <section className="card">
      <h2>Hours</h2>
      {trip.drivers.map((driver) => {
        const left = hours.data?.get(driver.id)?.now;
        return (
          <div key={driver.id}>
            {trip.drivers.length > 1 && <h3>{driver.name}</h3>}
            {left ? (
              <dl className="facts">
                <dt>Can still drive</dt>
                <dd>{duration(beforeRest(left))}</dd>
                <dt>Before a break</dt>
                <dd>{duration(left.breakMinutes)}</dd>
                <dt>Working window closes</dt>
                <dd>{left.windowMinutes > 0 ? `in ${duration(left.windowMinutes)}` : "Closed"}</dd>
                <dt>Left this week</dt>
                <dd>{duration(left.cycleMinutes)}</dd>
              </dl>
            ) : (
              <p className="muted">
                {hours.data
                  ? "No usable hours are entered."
                  : hours.error
                    ? "Hours can't be read right now."
                    : "Reading hours…"}
              </p>
            )}
          </div>
        );
      })}
      {plan?.splitSuggestion?.verdict === "on_time" && (
        <p>
          <strong>A split sleeper rest would make every appointment:</strong>{" "}
          {plan.splitSuggestion.rests
            .map(
              (rest) =>
                `${duration((Date.parse(rest.to) - Date.parse(rest.from)) / MINUTE)}${rest.sleeper ? " in the sleeper" : " off duty"} from ${when(rest.from, plan.timezone)}`,
            )
            .join(", then ")}
          .
          {plan.splitSuggestion.owes.map(
            (owed) =>
              ` ${plan.drivers[owed.driver]?.name ?? "The driver"} still owes ${duration(owed.minutes)}${owed.sleeper ? " in the sleeper" : ""} after it.`,
          )}
        </p>
      )}
      {plan?.warnings.map((warning) => (
        <p key={warning.code + warning.message} className="muted">
          {warning.message}
        </p>
      ))}
      <p className="muted">A planning estimate. The driver's log decides.</p>
    </section>
  );
}

function Running({ trip }: { trip: Trip }) {
  const open = useOpenTrips(isOpen(trip));
  const next = open.data?.trips.find((t) => t.previousTripId === trip.id);
  return (
    <section className="card">
      <h2>Running it</h2>
      <dl className="facts">
        <dt>{trip.drivers.length > 1 ? "Drivers" : "Driver"}</dt>
        <dd>
          {trip.drivers.length
            ? trip.drivers.map(({ id, name }, i) => (
                <span key={id}>
                  {i > 0 && " and "}
                  <FleetLink kind="driver" id={id} name={name} />
                </span>
              ))
            : crew([])}
        </dd>
        <dt>Truck</dt>
        <dd>
          {trip.truck ? <FleetLink kind="truck" id={trip.truck.id} name={trip.truck.unitNumber} /> : "None"}
        </dd>
        <dt>{trip.trailers.length > 1 ? "Trailers" : "Trailer"}</dt>
        <dd>
          {trip.trailers.length
            ? trip.trailers.map(({ id, unitNumber }, i) => (
                <span key={id}>
                  {i > 0 && ", "}
                  <FleetLink kind="trailer" id={id} name={unitNumber} />
                </span>
              ))
            : "None"}
        </dd>
        <dt>Loaded miles</dt>
        <dd>
          <Miles entered={trip.loadedMiles} suggested={trip.suggestedMiles?.loaded} />
        </dd>
        <dt>Empty miles</dt>
        <dd>
          <Miles entered={trip.deadheadMiles} suggested={trip.suggestedMiles?.deadhead} />
        </dd>
        {trip.previousTripId && (
          <>
            <dt>Trip before</dt>
            <dd>
              <Link to={`/trips/${trip.previousTripId}`}>Open it</Link>
            </dd>
          </>
        )}
        {next && (
          <>
            <dt>Next trip</dt>
            <dd>
              <Link to={`/trips/${next.id}`}>
                {next.tripNumber}, {routeName(next)}
              </Link>
            </dd>
          </>
        )}
      </dl>
      <TripMiles trip={trip} />
      {trip.notes && (
        <>
          <h3>For the driver</h3>
          <p className="notes">{trip.notes}</p>
        </>
      )}
      {trip.internalNotes && (
        <>
          <h3>For the office</h3>
          <p className="notes">{trip.internalNotes}</p>
        </>
      )}
    </section>
  );
}

function OnBoard({ trip }: { trip: Trip }) {
  const may = useCan()("loads.get");
  const loads = loadsOf(trip);
  return (
    <section className="card">
      <h2>Loads</h2>
      {loads.length ? (
        <ul className="plain">
          {loads.map((load) => (
            <li key={load.id}>
              {may ? <Link to={`/loads/${load.id}`}>{load.loadNumber}</Link> : load.loadNumber}
              {load.hazmat && <strong> Hazardous material</strong>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">This trip carries no load.</p>
      )}
    </section>
  );
}

const CALL = {
  en_route: "On the way",
  at_stop: "At the stop",
  delayed: "Delayed",
  issue: "Has a problem",
  other: "Check call",
};

function CheckCalls({ trip, now }: { trip: Trip; now: number }) {
  const { client } = useInstall().session;
  const may = useCan();
  const calls = useQuery({
    queryKey: ["check-calls", trip.id],
    enabled: may("checkCalls.list"),
    queryFn: async ({ signal }) => {
      const all = [];
      for await (const call of client.checkCalls.listAll({ tripId: trip.id, limit: 200 }, { signal }))
        all.push(call);
      return all.reverse(); // the server gives the oldest first
    },
  });
  if (!may("checkCalls.list")) return null;
  return (
    <section className="card">
      <h2>Check calls{calls.data?.length ? `, ${calls.data.length}` : ""}</h2>
      <Reading query={calls} what="Check calls">
        {calls.data?.length ? (
          <ul className="plain calls">
            {calls.data.map((call) => (
              <li key={call.id}>
                <strong>{CALL[call.status]}</strong>{" "}
                <span className="muted">
                  {when(call.recordedAt, undefined, now)}
                  {call.delayReason && `, ${call.delayReason.replaceAll("_", " ")}`}
                  {call.location && `, ${call.location}`}
                </span>
                {call.notes && <p className="notes">{call.notes}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">None yet.</p>
        )}
      </Reading>
    </section>
  );
}

function TripMap({ trip, now }: { trip: Trip; now: number }) {
  const { client } = useInstall().session;
  const may = useCan();
  const places = useFacilities(trip);
  const latest = usePositions().data?.find((p) => p.truck.id === trip.truck?.id)?.position;
  const running = trip.status === "in_transit" || trip.status === "dispatched";
  const stops = trip.stops ?? [];
  const from = stops.find((stop) => stop.actualArrival)?.actualArrival;
  const last = stops.findLast((stop) => stop.actualArrival);
  const until = isOpen(trip) ? undefined : (last?.actualDeparture ?? last?.actualArrival);
  const trail = useQuery({
    queryKey: ["trail", trip.id, trip.truck?.id, from, until],
    enabled: may("positions.list") && !!trip.truck && !!from,
    refetchInterval: running ? 2 * MINUTE : false,
    queryFn: async ({ signal }) => {
      const points = [];
      // The last day of it: a week's positions are thousands, and the older ones tell a dispatcher little.
      const day = (until ? Date.parse(until) : Date.now()) - DAY;
      const start = new Date(Math.max(day, Date.parse(from as string))).toISOString();
      const query = { truckId: (trip.truck as { id: string }).id, from: start, limit: 200 };
      for await (const p of client.positions.listAll(
        { ...query, ...(until ? { to: until } : {}) },
        { signal },
      )) {
        points.push({ lat: p.lat, lng: p.lng, at: Date.parse(p.recordedAt) });
        if (points.length === 5000) break;
      }
      return points.sort((a, b) => a.at - b.at);
    },
  });
  const scene = useMemo((): Scene => {
    const all = (trip.stops ?? []).flatMap((stop) => {
      const at = !stop.skipped && stop.facility && places.get(stop.facility.id);
      return at ? [{ ...at, name: place(stop), done: !!stop.actualArrival }] : [];
    });
    const driven = trail.data ?? [];
    const here = running && latest ? [latest] : driven.slice(-1);
    const ahead = isOpen(trip) ? [...(here.length ? here : []), ...all.filter((p) => !p.done)] : [];
    return {
      trucks:
        running && latest && trip.truck
          ? [
              {
                id: trip.truck.id,
                label: trip.truck.unitNumber,
                description: `Truck ${trip.truck.unitNumber}`,
                lat: latest.lat,
                lng: latest.lng,
                tone: headline(trip, now).tone,
                old: now - Date.parse(latest.recordedAt) > OLD,
                chosen: false,
              },
            ]
          : [],
      places: all,
      lines: [
        ...(driven.length > 1 ? [{ kind: "driven" as const, points: driven }] : []),
        ...(ahead.length > 1 ? [{ kind: "ahead" as const, points: ahead }] : []),
      ],
    };
  }, [trip, places, trail.data, latest, running, now]);
  const fit = [...scene.places, ...scene.trucks];
  if (!fit.length) return null;
  const longer = !!trail.data?.length && !!from && (until ? Date.parse(until) : now) - Date.parse(from) > DAY;
  return (
    <div className="card flush">
      <MapFrame
        still
        label={`Map of ${routeName(trip)}`}
        scene={scene}
        fit={fit}
        fitKey={`${scene.places.length}:${scene.trucks.length}`}
      />
      {longer && <p className="muted">The solid line is the last 24 hours.</p>}
      {may("positions.latest") && running && trip.truck && (
        <Link to={`/map?truck=${trip.truck.id}`}>Open the live map</Link>
      )}
    </div>
  );
}
