import { reach } from "@olliefms/sdk";
import { Fragment, useEffect, useMemo, useRef } from "react";
import { Link, Route, Routes, useSearchParams } from "react-router";
import { NotFound, useMe, useTitle } from "../app.js";
import { tripSays, useTripItems } from "../attention/attention.js";
import { ago } from "../time.js";
import { TripActions } from "../trips/Actions.js";
import {
  appointment,
  crew,
  currentStop,
  headline,
  isAt,
  isOpen,
  needsSomeone,
  place,
  routeName,
  type Stop,
  stopTitle,
  type Tone,
  type Trip,
  task,
} from "../trips/model.js";
import { useNow, useOpenTrips, useOwnTrips, usePositions } from "../trips/queries.js";
import { Site } from "../trips/Site.js";
import { StopNumber } from "../trips/StopStep.js";
import { stopsAt, useTripScene } from "../trips/TripPage.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { MapFrame } from "./MapFrame.js";
import type { Point, Scene } from "./provider.js";
import {
  boundsKey,
  creditOf,
  laterLines,
  linesOf,
  OLD,
  placesOf,
  routeNotes,
  startOf,
  type Route as TripRoute,
  trailsOf,
  useLaterRoutes,
  useRoute,
} from "./route.js";
import { Toward } from "./Toward.js";

type Position = NonNullable<ReturnType<typeof usePositions>["data"]>[number];
interface Row extends Position {
  trip?: Trip;
  title: string;
  tone: Tone;
  group: "Needs attention" | "Late or delayed" | "On time" | "Not rolling" | "Trucks";
}
const GROUPS: Row["group"][] = ["Needs attention", "Late or delayed", "On time", "Not rolling", "Trucks"];

/** How many trips after the present one are drawn. */
const LATER = 5;
const NONE: string[] = [];

const ACTIVE = ["in_transit", "dispatched", "assigned", "planned"];

export const MapPage = () => (
  <Routes>
    <Route index element={<Index />} />
    <Route path="*" element={<NotFound />} />
  </Routes>
);

const Index = () => (reach(useMe(), "positions.latest") === "own" ? <Mine /> : <Trucks />);

/** The map of somebody who sees only the truck on their own trip. */
function Mine() {
  useTitle("Map");
  const now = useNow();
  const open = useOpenTrips();
  const own = useOwnTrips();
  const seen = new Set(usePositions().data?.map(({ truck }) => truck.id));
  const rolling = ["in_transit", "dispatched"].flatMap(
    (status) => open.data?.trips.filter((one) => one.status === status) ?? [],
  );
  // Somebody may see every trip and still only their own truck: only the truck says which trip is theirs.
  const trip = rolling.find(({ truck }) => truck && seen.has(truck.id)) ?? (own ? rolling[0] : undefined);
  if (trip) return <Live trip={trip} now={now} />;
  return (
    <>
      <h1>Map</h1>
      <Reading query={open} what="Trips">
        <p className="card">{own ? "No trip under way." : "No position for a trip of yours."}</p>
      </Reading>
    </>
  );
}

/** What a headline says of the stop ahead: one that gives the trip's route says nothing of it. */
const about = (title: string, trip: Trip) => (title.includes(routeName(trip)) ? "" : title);
/** A stop as said under a headline, without a name the headline already has. */
const under = (title: string, stop: Stop, trip: Trip) =>
  about(title, trip).includes(stop.label ?? stop.name) ? task(stop) : stopTitle(stop);

function Live({ trip, now }: { trip: Trip; now: number }) {
  const { scene, fit, notes, route, latest } = useTripScene(trip, now);
  const stop = currentStop(trip);
  const { title, tone } = headline(trip, now);
  return (
    <div className="map-page">
      <div className="map-list">
        <h1>Map</h1>
        <h2 className={`say tone-${tone}`}>{title}</h2>
        <p className="muted">
          {latest ? `Truck seen ${ago(latest.recordedAt, now)}` : "No position reported"}
          {notes.map((note) => ` · ${note}`)}
        </p>
        {stop && (
          <div className="next-stop">
            {!isAt(stop) && <Toward trip={trip} route={route} now={now} above={about(title, trip)} />}
            {under(title, stop, trip) && <strong>{under(title, stop, trip)}</strong>}
            <p className="muted">{appointment(stop, now)}</p>
            <p>
              <StopNumber stop={stop} />
            </p>
            <Site stop={stop} />
          </div>
        )}
        <p>
          <Link to={`/trips/${trip.id}`}>Open trip {trip.tripNumber}</Link>
        </p>
      </div>
      <div className="map-side">
        <MapFrame label="Map of your trip" scene={scene} fit={fit} fitKey={boundsKey(fit)} about={trip.id} />
      </div>
    </div>
  );
}

function Trucks() {
  useTitle("Map");
  const now = useNow();
  const positions = usePositions();
  const open = useOpenTrips();
  const items = useTripItems();
  const [params, setParams] = useSearchParams();
  const chosenId = params.get("truck");
  const choose = (id: string) => setParams(id === chosenId ? {} : { truck: id }, { replace: true });
  const list = useRef<HTMLDivElement>(null);
  const close = () => {
    // The button pressed goes away with the pane, so the list takes over from where it was.
    list.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
    setParams({}, { replace: true });
  };

  // On a phone the map is above the list, so a truck picked far down would change nothing in sight.
  const side = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (chosenId) side.current?.scrollIntoView({ block: "nearest" });
  }, [chosenId]);

  const rows = useMemo(() => {
    const byTruck = new Map<string, Trip>();
    const rank = (trip: Trip) => ACTIVE.indexOf(trip.status);
    const start = (trip: Trip) => Date.parse(currentStop(trip)?.appointmentStart ?? "") || Number.MAX_VALUE;
    for (const trip of open.data?.trips ?? []) {
      if (!trip.truck || !isOpen(trip)) continue;
      const was = byTruck.get(trip.truck.id);
      if (!was || rank(trip) < rank(was) || (rank(trip) === rank(was) && start(trip) < start(was)))
        byTruck.set(trip.truck.id, trip);
    }
    return (positions.data ?? [])
      .map((at): Row => {
        // Without the trips, all there is to say is where a truck is.
        if (!open.data) return { ...at, title: "", tone: "quiet", group: "Trucks" };
        const trip = byTruck.get(at.truck.id);
        if (!trip) return { ...at, title: "No trip", tone: "quiet", group: "Not rolling" };
        const item = items.get(trip.id);
        const { title, tone } = tripSays(trip, item, now);
        const rolling = trip.status === "in_transit" || trip.status === "dispatched";
        return {
          ...at,
          trip,
          title,
          tone,
          group: item
            ? "Needs attention"
            : needsSomeone(trip, now)
              ? "Late or delayed"
              : rolling
                ? "On time"
                : "Not rolling",
        };
      })
      .sort(
        (a, b) =>
          Number(b.tone === "bad") - Number(a.tone === "bad") ||
          a.truck.unitNumber.localeCompare(b.truck.unitNumber, "en", { numeric: true }),
      );
  }, [positions.data, open.data, items, now]);

  const chosen = rows.find((row) => row.truck.id === chosenId);
  // What the truck is planned to do after this trip, soonest first.
  const later = useMemo(() => {
    const starts = (trip: Trip) =>
      Date.parse(trip.stops?.find(({ skipped }) => !skipped)?.appointmentStart ?? "") || Number.MAX_VALUE;
    return (open.data?.trips ?? [])
      .filter((trip) => isOpen(trip) && trip.truck?.id === chosenId && trip.id !== chosen?.trip?.id)
      .sort((a, b) => starts(a) - starts(b))
      .slice(0, LATER);
  }, [open.data, chosenId, chosen?.trip?.id]);
  const laterRoutes = useLaterRoutes(chosen ? later.map(({ id }) => id) : NONE);
  const route = useRoute("trip", chosen?.trip?.id, true).data;
  const at = useMemo(() => stopsAt(chosen?.trip, route), [chosen?.trip, route]);
  const { lat, lng } = chosen?.position ?? {};
  const recorded = chosen?.position.recordedAt;
  const lines = useMemo(() => {
    if (lat === undefined || lng === undefined || !recorded) return [];
    return [
      ...laterLines(laterRoutes),
      ...linesOf(route, {
        truck: { lat, lng, at: Date.parse(recorded) },
        stops: at,
        trails: trailsOf(chosen?.trip?.stops ?? [], [], chosen?.trip?.dispatch?.dispatchedAt),
      }),
    ];
  }, [route, laterRoutes, lat, lng, recorded, at, chosen?.trip]);
  const scene = useMemo((): Scene => {
    const named = (trip: Trip | undefined, where: ReadonlyMap<string, Point>) =>
      (trip?.stops ?? []).flatMap((stop) => {
        const point = where.get(stop.id);
        return point ? [{ ...point, name: place(stop, trip) }] : [];
      });
    const start = startOf(route);
    const from = chosen?.trip?.origin?.facility;
    const starts = chosen?.trip?.stops?.find(({ skipped }) => !skipped)?.facility?.id;
    const places = chosen
      ? placesOf([
          // Where an empty run to the first stop begins.
          ...(start && from && (!from.id || from.id !== starts) ? [{ ...start, name: from.city }] : []),
          ...named(chosen.trip, at),
          ...later.flatMap((trip, i) => named(trip, stopsAt(trip, laterRoutes[i]))),
        ])
      : [];
    return {
      // With one truck picked, the others would only be in its way.
      trucks: (chosen ? [chosen] : rows).map((row) => ({
        id: row.truck.id,
        label: row.truck.unitNumber,
        description: `Truck ${row.truck.unitNumber}${row.title && `, ${row.title}`}`,
        lat: row.position.lat,
        lng: row.position.lng,
        tone: row.tone,
        old: now - Date.parse(row.position.recordedAt) > OLD,
        chosen: row.truck.id === chosenId,
      })),
      places,
      lines,
      credit: creditOf([route, ...laterRoutes]),
    };
  }, [rows, chosen, later, laterRoutes, at, lines, route, chosenId, now]);
  const fit = chosen
    ? [chosen.position, ...scene.places, ...lines.flatMap(({ points }) => points)]
    : rows.map(({ position: { lat, lng } }) => ({ lat, lng }));

  return (
    <div className="map-page">
      <div className="map-list" ref={list}>
        <h1>Map</h1>
        <Reading query={positions} what="Positions">
          {rows.length === 0 && <p className="lead">No truck positions yet.</p>}
          {open.error && !open.data && (
            <p className="old" role="status">
              Trips unavailable: showing positions only.
            </p>
          )}
          {GROUPS.map((group) => {
            const inGroup = rows.filter((row) => row.group === group);
            return (
              inGroup.length > 0 && (
                <section key={group} aria-label={group}>
                  <h2>{group}</h2>
                  <ul>
                    {inGroup.map((row) => (
                      <li key={row.truck.id}>
                        <button
                          type="button"
                          className="truck"
                          aria-pressed={row.truck.id === chosenId}
                          onClick={() => choose(row.truck.id)}
                        >
                          <span className={`pin tone-${row.tone}`}>{row.truck.unitNumber}</span>
                          <span>
                            <strong>
                              {row.trip ? crew(row.trip.drivers) : open.data ? "No driver" : "Truck"}
                            </strong>
                            <span className="muted">{row.title}</span>
                            {now - Date.parse(row.position.recordedAt) > OLD && (
                              <span className="muted">Last seen {ago(row.position.recordedAt, now)}</span>
                            )}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )
            );
          })}
        </Reading>
      </div>
      <div className="map-side" ref={side}>
        <MapFrame
          label="Map of trucks"
          scene={scene}
          fit={fit}
          fitKey={chosen ? boundsKey(fit) : rows.length ? "all" : ""}
          about={chosen?.truck.id ?? "all"}
          wide={!chosen}
          onTruck={choose}
        />
        {chosen && (
          <Chosen
            row={chosen}
            route={route}
            later={later}
            now={now}
            notes={routeNotes(route, lines, {
              now,
              waiting: laterRoutes.some((one) => one?.status === "pending"),
            })}
            close={close}
          />
        )}
        {chosenId && !chosen && positions.data && open.data && (
          <Unseen trip={open.data.trips.find(({ truck }) => truck?.id === chosenId)} close={close} />
        )}
      </div>
    </div>
  );
}

/** A truck somebody asked for that has never said where it is. */
function Unseen({ trip, close }: { trip: Trip | undefined; close: () => void }) {
  return (
    <section className="card chosen-truck" aria-label="Truck without a position">
      <h2>{trip?.truck ? `${trip.truck.unitNumber}: no position reported` : "No position reported"}</h2>
      <button type="button" className="button quiet close" onClick={close}>
        <Glyph>Show all trucks</Glyph>
      </button>
      {trip && <Link to={`/trips/${trip.id}`}>Open trip {trip.tripNumber}</Link>}
    </section>
  );
}

function Chosen(props: {
  row: Row;
  route: TripRoute | undefined;
  later: Trip[];
  now: number;
  notes: string[];
  close: () => void;
}) {
  const { row, route, later, now, notes, close } = props;
  const { trip, position } = row;
  const stop = trip && currentStop(trip);
  const here = isAt(stop);
  const planned = stop && appointment(stop, now);
  const ahead = stop && [under(row.title, stop, trip), planned].filter(Boolean).join(" · ");
  // Said unless the line above does: a truck can be long gone from a stop nobody saw it leave.
  const near =
    row.near && !(here && row.near === `${stop?.facility?.city}, ${stop?.facility?.state}`) && row.near;
  return (
    <section
      className="card chosen-truck"
      onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && close()}
      aria-label={`Truck ${row.truck.unitNumber}`}
    >
      <h2>
        {row.truck.unitNumber}
        {trip && `, ${crew(trip.drivers)}`}
      </h2>
      <button type="button" className="button quiet close" onClick={close}>
        <Glyph>Show all trucks</Glyph>
      </button>
      {row.title && <p className={`say tone-${row.tone}`}>{row.title}</p>}
      {trip && !here && <Toward trip={trip} route={route} now={now} above={about(row.title, trip)} />}
      {ahead && <p>{ahead}</p>}
      <p className="muted">
        {near && `Near ${near}. `}Seen {ago(position.recordedAt, now)}
        {position.speedMph !== null &&
          `, ${position.speedMph < 3 ? "standing" : `at ${Math.round(position.speedMph)} mph`}`}
        {notes.map((note) => ` · ${note}`)}
      </p>
      {trip && (
        <div className="next-steps">
          <TripActions trip={trip} />
          <span>
            <Link to={`/trips/${trip.id}`}>Open trip {trip.tripNumber}</Link>
            {later.map(({ id, tripNumber }, i) => (
              <Fragment key={id}>
                {i ? ", " : " · Then "}
                <Link to={`/trips/${id}`}>{tripNumber}</Link>
              </Fragment>
            ))}
          </span>
        </div>
      )}
    </section>
  );
}
