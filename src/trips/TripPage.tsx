import { OllieApiError, reach } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { useInstall, useMe, useTitle } from "../app.js";
import { tripSays, useTripItems } from "../attention/attention.js";
import { FleetLink } from "../fleet/pages.js";
import { useOwnOnly } from "../loads/queries.js";
import { MapFrame } from "../map/MapFrame.js";
import type { Scene } from "../map/provider.js";
import {
  boundsKey,
  endsOf,
  linesOf,
  OLD,
  type Route,
  routeNotes,
  startOf,
  trailsOf,
  useRoute,
  wantsTrail,
} from "../map/route.js";
import { openedOn } from "../save.js";
import { ago, DAY, duration, MINUTE, when } from "../time.js";
import { Notes } from "../ui/Notes.js";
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
  emptyLegs,
  type HoursPlan,
  headline,
  ISSUES,
  instructedAt,
  isOpen,
  leftToDrive,
  likelyBefore,
  loadsOf,
  maySkip,
  type Origin,
  place,
  routeName,
  SERVICE,
  STATUS,
  type Stop,
  stopTitle,
  type Trip,
} from "./model.js";
import {
  useCan,
  useHolds,
  useHours,
  useNow,
  useOpenTrips,
  useOrigin,
  useOwnTrips,
  usePlanQuery,
  usePositions,
  useTrip,
  useTruckTrips,
} from "./queries.js";
import { Site } from "./Site.js";

export function TripPage({ id, back }: { id: string; back: () => void }) {
  const query = useTrip(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data)
    return (
      <>
        <h1>Trip not found</h1>
        <p className="lead">It may have been deleted.</p>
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
          <TripNotes trip={trip} />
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
  | { kind: "from"; origin: Origin }
  | { kind: "empty"; stop: Stop; miles: number | null }
  | { kind: "stop"; stop: Stop; planned?: HoursPlan["stops"][number] }
  | { kind: "rest"; event: HoursPlan["events"][number] }
  | { kind: "now" };
const RESTS: Partial<Record<HoursPlan["events"][number]["type"], string>> = {
  break: "Break",
  rest: "Rest",
  split_rest: "Split sleeper rest",
  recap: "Recap wait",
  restart: "34-hour restart",
};

/** Where the trip starts from and its stops in order, with the empty miles, breaks and the truck between them. */
function rowsOf(
  trip: Trip,
  plan: HoursPlan | undefined,
  origin: Origin | null | undefined,
  empty: Map<string, number | null>,
): Row[] {
  const rests = (plan?.events ?? []).filter((event) => RESTS[event.type]);
  const current = currentStop(trip);
  const rows: Row[] = origin && trip.stops?.length ? [{ kind: "from", origin }] : [];
  let next = 0;
  for (const stop of trip.stops ?? []) {
    const planned = plan?.stops.find((s) => s.tripStopId === stop.id);
    const miles = empty.get(stop.id);
    if (miles !== undefined) rows.push({ kind: "empty", stop, miles });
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

const running = ({ status }: Trip) => status === "in_transit" || status === "dispatched";

export function Progress({ trip, plan, now }: { trip: Trip; plan: HoursPlan | undefined; now: number }) {
  const positions = usePositions();
  const seen = positions.data?.find((p) => p.truck.id === trip.truck?.id)?.position;
  const maySee = useMaySeeTruck(trip);
  const origin = useOrigin(trip);
  const route = useRoute("trip", trip.id, running(trip)).data;
  const rows = rowsOf(trip, plan, origin, emptyLegs(trip, route?.legs ?? [], origin));
  if (!rows.length)
    return <section className="card">{trip.stops ? "No stops." : "You don't have access to stops."}</section>;
  return (
    <section className="card list" aria-labelledby="progress">
      <h2 id="progress">Stops</h2>
      <ol className="steps">
        {rows.map((row) => {
          if (row.kind === "from") return <From key="from" origin={row.origin} now={now} />;
          if (row.kind === "empty")
            return (
              <li key={`to ${row.stop.id}`} className="step empty">
                <div className="muted">
                  Empty{row.miles !== null && `, ${Math.round(row.miles).toLocaleString("en-US")} miles`}
                </div>
              </li>
            );
          if (row.kind === "now")
            return (
              <li key="now" className="step here" aria-current="step">
                <span className="time">Now</span>
                <i />
                <div>
                  <strong>En route</strong>
                  {maySee && (
                    <p className="muted">
                      {seen
                        ? `Truck seen ${ago(seen.recordedAt, now)}${seen.speedMph === null ? "" : `, ${Math.round(seen.speedMph)} mph`}`
                        : "No position reported"}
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
                  <p className="muted">Estimated</p>
                </div>
              </li>
            );
          return <StopStep key={row.stop.id} trip={trip} stop={row.stop} planned={row.planned} now={now} />;
        })}
      </ol>
      {plan && (
        <details>
          <summary>About the estimates</summary>
          <p className="muted">
            For planning, not a record of duty status. US property-carrier rules. Adverse driving conditions
            and short-haul exceptions aren't included. A split rest counts only with its long part in a
            sleeper berth.
          </p>
        </details>
      )}
    </section>
  );
}

/** Where the trip before ended. It is that trip's stop, so there is nothing to do about it here. */
function From({ origin, now }: { origin: Origin; now: number }) {
  const { tripId, tripNumber, name, city, at, source, timezone, left } = origin;
  return (
    <li className="step from">
      <span className="time">
        {source && <small>{source} </small>}
        {at && when(at, timezone ?? undefined, now)}
      </span>
      <i />
      <div>
        <strong>From {name}</strong>
        <p className="muted">
          {city && `${city} · `}
          {left ? "End of " : "After "}
          {tripId ? <Link to={`/trips/${tripId}`}>{tripNumber}</Link> : "the previous trip"}
        </p>
      </div>
    </li>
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
    stop.reference && `number ${stop.reference}`,
    stop.serviceType && SERVICE[stop.serviceType],
    stop.skipped && "Skipped",
    stop.actualDeparture && `Left ${when(stop.actualDeparture, zone, now)}`,
    stop.lateMinutes ? `Arrived ${duration(stop.lateMinutes)} late` : "",
    !stop.actualDeparture && !stop.skipped && appointment(stop, now),
    !stop.actualDeparture && stop.appointmentKind === "fcfs" && "first come, first served",
    !stop.actualArrival && planned && planned.miles > 0 && `${Math.round(planned.miles)} miles`,
    !stop.actualArrival && left && `${left} on arrival`,
  ];
  const late = !stop.actualArrival && !!stop.runningLateMinutes;
  const off = trip.status === "cancelled";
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
        {planLate > 0 && <p className="late">About {duration(planLate)} late at current hours</p>}
        {!off && stop.etaOpensAt && (
          <p className="late">Closed at ETA, opens {when(stop.etaOpensAt, zone, now)}</p>
        )}
        {!off &&
          !stop.actualArrival &&
          stop.facilityIssues.map((issue) => (
            <p key={issue} className="late">
              {ISSUES[issue]}
            </p>
          ))}
        {doubt && <p className="late">Projected {when(planned.arriveAt, zone, now)}</p>}
        {!off && <Site stop={stop} />}
        {stop.load?.hazmat && !stop.actualDeparture && !stop.skipped && (
          <p>
            <strong>Hazmat, placarded</strong>
          </p>
        )}
        {stop.load?.specialInstructions && instructedAt(trip, stop.load.id) === stop.id && (
          <p className="notes">{stop.load.specialInstructions}</p>
        )}
        {stop.notes && <p className="notes">{stop.notes}</p>}
        {stop.loadStop?.notes && <p className="notes muted">Internal: {stop.loadStop.notes}</p>}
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
    ? `Restores the stop.${trip.status === "delivered" ? " The trip returns to in transit. A dispatched next trip stays dispatched." : ""}`
    : [
        "The stop is skipped. Entered miles don't change.",
        stop.load && `Load ${stop.load.loadNumber} still needs this stop: add it to another trip.`,
        last &&
          "This is the last stop: the trip is marked delivered and the next planned trip is dispatched.",
      ]
        .filter(Boolean)
        .join(" ");
  return (
    <Opens
      about={at}
      sheet={(close) => (
        <Sure
          title={skipped ? `Restore stop ${at}?` : `Skip ${at}?`}
          submit={skipped ? "Restore" : "Skip"}
          dismiss="Cancel"
          words={words}
          done={skipped ? `${at} restored.` : `${at} is skipped.`}
          change={(idempotencyKey) =>
            client.trips.updateStop(trip.id, stop.id, { skipped: !skipped }, { idempotencyKey })
          }
          reads={["trips", "plans", "routes", "loads", "attention"]}
          close={close}
        />
      )}
    >
      {skipped ? "Restore" : "Skip"}
    </Opens>
  );
}

export function Hours({ trip, plan }: { trip: Trip; plan: HoursPlan | undefined }) {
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
                <dt>Drive time left</dt>
                <dd>{duration(beforeRest(left))}</dd>
                <dt>Until break</dt>
                <dd>{duration(left.breakMinutes)}</dd>
                <dt>Shift window left</dt>
                <dd>{left.windowMinutes > 0 ? `${duration(left.windowMinutes)}` : "None"}</dd>
                <dt>Cycle left</dt>
                <dd>{duration(left.cycleMinutes)}</dd>
              </dl>
            ) : (
              <p className="muted">
                {hours.data ? "No hours entered." : hours.error ? "Hours unavailable." : "Loading hours…"}
              </p>
            )}
          </div>
        );
      })}
      {plan?.splitSuggestion?.verdict === "on_time" && (
        <p>
          <strong>A split sleeper rest would keep it on time:</strong>{" "}
          {plan.splitSuggestion.rests
            .map(
              (rest) =>
                `${duration((Date.parse(rest.to) - Date.parse(rest.from)) / MINUTE)}${rest.sleeper ? " in the sleeper" : " off duty"} from ${when(rest.from, plan.timezone)}`,
            )
            .join(", then ")}
          .
          {plan.splitSuggestion.owes.map(
            (owed) =>
              ` ${plan.drivers[owed.driver]?.name ?? "Driver"} then owes ${duration(owed.minutes)}${owed.sleeper ? " in the sleeper" : ""}.`,
          )}
        </p>
      )}
      {plan?.warnings.map((warning) => (
        <p key={warning.code + warning.message} className="muted">
          {warning.message}
        </p>
      ))}
    </section>
  );
}

/** The trip before this one, or the one it most likely is, for whoever may say so. */
function Before({ trip }: { trip: Trip }) {
  const { client } = useInstall().session;
  const [unchanged] = useState(() => openedOn("trip"));
  const origin = useOrigin(trip);
  const id = trip.previousTripId;
  const may = useCan()("trips.update") && isOpen(trip) && !id;
  const recent = useTruckTrips(trip.truck?.id ?? "", may);
  const likely = may && recent.data ? likelyBefore(trip, recent.data.items) : undefined;
  // Whoever can't open the trip before gets no link that ends nowhere.
  if (id ? !origin && origin !== null : !likely) return null;
  if (origin && !origin.tripId) return null;
  return (
    <>
      <dt>Previous trip</dt>
      <dd>
        {id && <Link to={`/trips/${id}`}>{origin?.tripNumber ?? "Open"}</Link>}
        {likely && (
          <>
            <span className="suggested">
              Suggested: {likely.tripNumber}, {routeName(likely)}
            </span>
            <Opens
              sheet={(close) => (
                <Sure
                  title={`Link ${likely.tripNumber} as the previous trip?`}
                  submit="Link"
                  dismiss="Cancel"
                  words={`${trip.tripNumber} then starts where ${likely.tripNumber} ends.${trip.status === "assigned" && isOpen(likely) ? ` ${trip.tripNumber} is dispatched automatically when ${likely.tripNumber} is delivered.` : ""}`}
                  done={`${likely.tripNumber} linked.`}
                  change={async (idempotencyKey) => {
                    await unchanged(
                      idempotencyKey,
                      async () => (await client.trips.get(trip.id)).previousTripId !== null,
                    );
                    return client.trips.update(trip.id, { previousTripId: likely.id }, { idempotencyKey });
                  }}
                  reads={["trips", "plans", "routes", "attention"]}
                  close={close}
                />
              )}
            >
              Link {likely.tripNumber}
            </Opens>
          </>
        )}
      </dd>
    </>
  );
}

function Running({ trip }: { trip: Trip }) {
  const open = useOpenTrips(isOpen(trip));
  const next = open.data?.trips.find((t) => t.previousTripId === trip.id);
  return (
    <section className="card">
      <h2>Assignment</h2>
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
        <Before trip={trip} />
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
    </section>
  );
}

/** What is said to the driver, and what only the office reads. */
function TripNotes({ trip }: { trip: Trip }) {
  const office = trip.internalNotes !== undefined;
  if (!office && !trip.notes) return null;
  return (
    <section className="card">
      <h2>Notes</h2>
      <div className="pair">
        <Notes title="Driver notes" words={trip.notes} />
        {office && <Notes title="Internal notes" words={trip.internalNotes} />}
      </div>
    </section>
  );
}

function OnBoard({ trip }: { trip: Trip }) {
  // A driver is told of each load at its stops, and has no page of it to open.
  const own = useOwnOnly();
  const may = useCan()("loads.get");
  const loads = loadsOf(trip);
  if (own) return null;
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
        <p className="muted">No loads.</p>
      )}
    </section>
  );
}

const CALL = {
  en_route: "En route",
  at_stop: "At the stop",
  delayed: "Delayed",
  issue: "Issue",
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

/** Where a trip's stops are, by stop: from their facility, or from the lines. */
export function stopsAt(trip: Trip | undefined, route: Route | undefined) {
  const ends = endsOf(route);
  return new Map(
    (trip?.stops ?? []).flatMap(({ id, skipped, facility }) => {
      if (skipped) return [];
      const { lat, lng } = facility ?? {};
      const where = typeof lat === "number" && typeof lng === "number" ? { lat, lng } : ends.get(id);
      return where ? [[id, where] as const] : [];
    }),
  );
}

/** What a map of one trip shows. */
export function useTripScene(trip: Trip, now: number) {
  const { client } = useInstall().session;
  const may = useCan();
  const latest = usePositions().data?.find((p) => p.truck.id === trip.truck?.id)?.position;
  const moving = running(trip);
  const route = useRoute("trip", trip.id, moving).data;
  const origin = useOrigin(trip);
  const stops = trip.stops ?? [];
  const from = trip.dispatch?.dispatchedAt ?? stops.find((stop) => stop.actualArrival)?.actualArrival;
  const last = stops.findLast((stop) => stop.actualArrival);
  const until = isOpen(trip) ? undefined : (last?.actualDeparture ?? last?.actualArrival);
  const trail = useQuery({
    queryKey: ["trail", trip.id, trip.truck?.id, from, until],
    enabled: may("positions.list") && !!trip.truck && !!from && wantsTrail(route),
    refetchInterval: moving ? 2 * MINUTE : false,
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
  const over = !isOpen(trip);
  const at = useMemo(() => stopsAt(trip, route), [trip, route]);
  const lines = useMemo(
    () =>
      linesOf(route, {
        trails: trailsOf(trip.stops ?? [], trail.data ?? [], trip.dispatch?.dispatchedAt),
        truck: moving && latest ? { ...latest, at: Date.parse(latest.recordedAt) } : undefined,
        stops: at,
        over,
      }),
    [trip, route, trail.data, latest, moving, at, over],
  );
  const start = useMemo(() => startOf(route), [route]);
  const first = trip.stops?.find(({ skipped }) => !skipped);
  const scene = useMemo(
    (): Scene => ({
      trucks:
        moving && latest && trip.truck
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
      places: [
        ...(origin && start && !(first?.facility && first.facility.id === origin.facilityId)
          ? [{ ...start, name: origin.city?.split(",")[0] ?? "Start" }]
          : []),
        ...(trip.stops ?? []).flatMap((stop) => {
          const where = at.get(stop.id);
          return where ? [{ ...where, name: place(stop) }] : [];
        }),
      ],
      lines,
      credit: route?.attribution ?? null,
    }),
    [trip, at, lines, route, latest, moving, now, origin, start, first],
  );
  const fit = [...scene.places, ...scene.trucks, ...lines.flatMap(({ points }) => points)];
  const next = currentStop(trip);
  const longer =
    wantsTrail(route) &&
    !!trail.data?.length &&
    !!from &&
    (until ? Date.parse(until) : now) - Date.parse(from) > DAY;
  const notes = routeNotes(route, lines, { next: next && place(next), now, over });
  if (longer) notes.push("Driven line: last 24 hours");
  return { scene, fit, notes, latest: moving ? latest : undefined };
}

/** Whether where a trip's truck is, or that it isn't known, is for this person to be told. */
function useMaySeeTruck(trip: Trip): boolean {
  const reached = reach(useMe(), "positions.latest");
  const own = useOwnTrips();
  const seen = usePositions().data?.some((p) => p.truck.id === trip.truck?.id) ?? false;
  return reached === "all" || seen || (own && reached === "own");
}

export function TripMap({ trip, now }: { trip: Trip; now: number }) {
  const maySee = useMaySeeTruck(trip);
  const { scene, fit, notes } = useTripScene(trip, now);
  if (!fit.length) return null;
  return (
    <div className="card flush">
      <MapFrame still label={`Map of ${routeName(trip)}`} scene={scene} fit={fit} fitKey={boundsKey(fit)} />
      {notes.length > 0 && <p className="muted">{notes.join(" · ")}</p>}
      {maySee && running(trip) && trip.truck && <Link to={`/map?truck=${trip.truck.id}`}>Live map</Link>}
    </div>
  );
}
