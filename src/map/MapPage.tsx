import { reach } from "@olliefms/sdk";
import { useEffect, useMemo, useRef } from "react";
import { Link, Route, Routes, useSearchParams } from "react-router";
import { NotFound, useMe, useTitle } from "../app.js";
import { tripSays, useTripItems } from "../attention/attention.js";
import { ago, when } from "../time.js";
import { TripActions } from "../trips/Actions.js";
import {
  appointment,
  crew,
  currentStop,
  headline,
  isOpen,
  needsSomeone,
  stopTitle,
  type Tone,
  type Trip,
} from "../trips/model.js";
import { useNow, useOpenTrips, useOwnTrips, usePositions } from "../trips/queries.js";
import { Site } from "../trips/Site.js";
import { StopNumber } from "../trips/StopStep.js";
import { stopsAt, useTripScene } from "../trips/TripPage.js";
import { Reading } from "../ui/Reading.js";
import { MapFrame } from "./MapFrame.js";
import type { Scene } from "./provider.js";
import { linesOf, OLD, routeNotes, trailsOf, useRoute } from "./route.js";

type Position = NonNullable<ReturnType<typeof usePositions>["data"]>[number];
interface Row extends Position {
  trip?: Trip;
  title: string;
  tone: Tone;
  group: "Needs attention" | "Late or delayed" | "On time" | "Not rolling" | "Trucks";
}
const GROUPS: Row["group"][] = ["Needs attention", "Late or delayed", "On time", "Not rolling", "Trucks"];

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

function Live({ trip, now }: { trip: Trip; now: number }) {
  const { scene, fit, notes, latest } = useTripScene(trip, now);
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
            <strong>{stopTitle(stop)}</strong>
            <p className="muted">
              {[stop.eta && `ETA ${when(stop.eta, stop.timezone, now)}`, appointment(stop, now)]
                .filter(Boolean)
                .join(" · ")}
            </p>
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
        <MapFrame
          label="Map of your trip"
          scene={scene}
          fit={fit}
          fitKey={fit.length ? `${trip.id}:${scene.places.length}:${scene.lines.length}:${!!latest}` : ""}
        />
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
  const route = useRoute("trip", chosen?.trip?.id, true).data;
  const at = useMemo(() => stopsAt(chosen?.trip, route), [chosen?.trip, route]);
  const { lat, lng } = chosen?.position ?? {};
  const recorded = chosen?.position.recordedAt;
  const lines = useMemo(() => {
    if (lat === undefined || lng === undefined || !recorded) return [];
    return linesOf(route, {
      truck: { lat, lng, at: Date.parse(recorded) },
      stops: at,
      trails: trailsOf(chosen?.trip?.stops ?? [], [], chosen?.trip?.dispatch?.dispatchedAt),
    });
  }, [route, lat, lng, recorded, at, chosen?.trip]);
  const scene = useMemo((): Scene => {
    const ahead = (chosen?.trip?.stops ?? []).flatMap((stop) => {
      const where = !stop.actualDeparture && at.get(stop.id);
      return where ? [{ ...where, name: stop.facility?.city ?? stop.name }] : [];
    });
    return {
      trucks: rows.map((row) => ({
        id: row.truck.id,
        label: row.truck.unitNumber,
        description: `Truck ${row.truck.unitNumber}${row.title && `, ${row.title}`}`,
        lat: row.position.lat,
        lng: row.position.lng,
        tone: row.tone,
        old: now - Date.parse(row.position.recordedAt) > OLD,
        chosen: row.truck.id === chosenId,
      })),
      places: ahead,
      lines,
      credit: route?.attribution ?? null,
    };
  }, [rows, chosen, at, lines, route, chosenId, now]);
  const fit = chosen
    ? [
        chosen.position,
        ...scene.places,
        ...lines.flatMap(({ kind, points }) => (kind === "ahead" ? points : [])),
      ]
    : rows.map(({ position: { lat, lng } }) => ({ lat, lng }));

  const next = chosen?.trip && currentStop(chosen.trip);
  return (
    <div className="map-page">
      <div className="map-list">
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
          fitKey={rows.length ? `${chosen?.truck.id ?? "all"}:${scene.places.length}:${route?.status}` : ""}
          onTruck={choose}
        />
        {chosen && (
          <Chosen
            row={chosen}
            now={now}
            notes={routeNotes(route, lines, { next: next && (next.facility?.city ?? next.name), now })}
          />
        )}
      </div>
    </div>
  );
}

function Chosen({ row, now, notes }: { row: Row; now: number; notes: string[] }) {
  const { trip, position } = row;
  const stop = trip && currentStop(trip);
  return (
    <section className="card chosen-truck" aria-label={`Truck ${row.truck.unitNumber}`}>
      <h2>
        {row.truck.unitNumber}
        {row.title && `: ${row.title}`}
      </h2>
      {stop && (
        <p>
          {stopTitle(stop)}. {stop.eta && `ETA ${when(stop.eta, stop.timezone, now)}. `}
          {appointment(stop, now)}
        </p>
      )}
      <p className="muted">
        Seen {ago(position.recordedAt, now)}
        {position.speedMph !== null &&
          `, ${position.speedMph < 3 ? "standing" : `at ${Math.round(position.speedMph)} mph`}`}
        {notes.map((note) => ` · ${note}`)}
      </p>
      {trip && (
        <>
          <TripActions trip={trip} />
          <p>
            <Link to={`/trips/${trip.id}`}>Open trip {trip.tripNumber}</Link>
          </p>
        </>
      )}
    </section>
  );
}
