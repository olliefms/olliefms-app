import type { Body } from "@olliefms/sdk";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { type Truck, works } from "../fleet/model.js";
import { waiting } from "../loads/model.js";
import { plain } from "../problem.js";
import { openedOn } from "../save.js";
import { boxValue, dayOf, when } from "../time.js";
import { AddPlace, findPlaces, ZoneAsked } from "../ui/AddPlace.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { rowId, sameRows, useRows } from "../ui/rows.js";
import { useAllDrivers, useTrailers } from "../ui/units.js";
import { milesHint, saysCalculated } from "./Miles.js";
import { routeName, STATUS, type Stop, type Trip } from "./model.js";
import { useCan, useHolds, useTripSave, useTrucks, useTruckTrips } from "./queries.js";

type Created = Body<"trips.create">;
type Patch = Body<"trips.update">;
type StopEntry = NonNullable<Patch["stops"]>[number];
type OwnKind = NonNullable<StopEntry["kind"]>;

export interface TripStopDraft {
  key: string;
  id?: string;
  /** The planned stop of a load that this is. Its place and time are the load's, and change there. */
  load?: { stopId?: string; number: string; says: string };
  kind: OwnKind;
  place: Choice | undefined;
  start: string;
  end: string;
  label: string;
  notes: string;
  /** Said by hand, where the place has no time zone on file. */
  zone: string;
  /** Reached, or before one that was, so it is what happened and keeps its place. */
  past: boolean;
}

const KINDS: Record<OwnKind, string> = {
  fuel: "Fuel",
  maintenance: "Shop visit",
  empty_move: "Empty move",
  relay: "Relay",
  terminal: "Terminal",
  waypoint: "Pass through",
};

const freshStop = (): TripStopDraft => ({
  key: crypto.randomUUID(),
  kind: "fuel",
  place: undefined,
  start: "",
  end: "",
  label: "",
  notes: "",
  zone: "",
  past: false,
});

const box = (iso: string | null, zone: string) => (iso ? boxValue(Date.parse(iso), zone) : "");
const loadSays = (type: string, name: string, city: string, start: string | null, zone: string) =>
  `${type === "pickup" ? "Pick up" : "Deliver"}, ${name}${city && `, ${city}`}${start ? `, ${when(start, zone)}` : ""}`;

export function stopDrafts(trip: Pick<Trip, "stops">): TripStopDraft[] {
  const stops = trip.stops ?? [];
  const reached = stops.findLastIndex((stop) => stop.actualArrival);
  return stops.map((stop: Stop, i) => ({
    ...freshStop(),
    key: stop.id,
    id: stop.id,
    ...(stop.type === "pickup" || stop.type === "delivery"
      ? {
          load: {
            ...(stop.loadStop ? { stopId: stop.loadStop.id } : {}),
            number: stop.load?.loadNumber ?? "",
            says: loadSays(
              stop.type,
              stop.name,
              stop.facility?.city ?? "",
              stop.appointmentStart,
              stop.timezone,
            ),
          },
        }
      : {
          kind: stop.type,
          place: stop.facility
            ? {
                id: stop.facility.id,
                label: stop.facility.name,
                more: `${stop.facility.city}, ${stop.facility.state}`,
              }
            : undefined,
          start: box(stop.appointmentStart, stop.timezone),
          end: box(stop.appointmentEnd, stop.timezone),
        }),
    label: stop.label ?? "",
    notes: stop.notes ?? "",
    past: i <= reached,
  }));
}

/** What to send of the stops: nothing if they are as they were, and of each only what changed. */
export function tripStopEntries(now: TripStopDraft[], was: TripStopDraft[]): StopEntry[] | undefined {
  const entries = now.map((stop): StopEntry => {
    const old = was.find((s) => s.id && s.id === stop.id);
    const said = {
      ...(old?.id ? { id: old.id } : {}),
      ...(stop.label.trim() === (old?.label ?? "") ? {} : { label: stop.label.trim() || null }),
      ...(stop.notes.trim() === (old?.notes ?? "") ? {} : { notes: stop.notes.trim() || null }),
    };
    if (stop.load) return { ...said, ...(old ? {} : { loadStopId: stop.load.stopId as string }) };
    const moved = stop.place?.id !== old?.place?.id;
    // A time is on the clock of its place, so another place needs it said again.
    const zoned = stop.zone !== (old?.zone ?? "");
    const timed =
      moved || zoned ? !!(stop.start || old?.start) : stop.start !== old?.start || stop.end !== old.end;
    return {
      ...said,
      ...(stop.kind === old?.kind ? {} : { kind: stop.kind }),
      // The name for the spot goes with the place it was given for.
      ...(moved && stop.place ? { facilityId: stop.place.id, ...(old?.label ? { label: null } : {}) } : {}),
      ...(stop.zone && zoned ? { timezone: stop.zone } : {}),
      ...(timed
        ? {
            appointmentStart: stop.start || null,
            appointmentEnd: (stop.start && stop.end) || null,
          }
        : {}),
    };
  });
  return sameRows(now, was) && entries.every((entry) => Object.keys(entry).length === 1)
    ? undefined
    : entries;
}

export interface Crew {
  truckId: string;
  driverIds: string[];
  trailerIds: string[];
  /** Whether the trailers are whatever the truck pulls, until dispatch, or were picked for this trip. */
  follows: boolean;
}
const NOBODY: Crew = { truckId: "", driverIds: [], trailerIds: [], follows: false };
export const crewOf = (trip: Trip): Crew => ({
  truckId: trip.truck?.id ?? "",
  driverIds: trip.drivers.map(({ id }) => id),
  trailerIds: trip.trailers.map(({ id }) => id),
  follows: trip.trailersFollowTruck,
});
const same = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/** A truck without those who can't be put on a trip: a driver can be seated past their last day. */
export const present = (truck: Truck, away: { id: string }[]): Truck => ({
  ...truck,
  driverIds: truck.driverIds.filter((id) => !away.some((driver) => driver.id === id)),
});

/**
 * Another truck brings who sits in it and what it pulls, in place of what the one before it brought. Under way it takes
 * over the trailers of that one.
 */
export function withTruck(
  crew: Crew,
  next: Truck | undefined,
  before: Truck | undefined,
  left = false,
): Crew {
  const came = (now: string[], brought: string[] | undefined) => !now.length || same(now, brought ?? []);
  const follows = !crew.trailerIds.length || (!left && crew.follows);
  return {
    truckId: next?.id ?? "",
    driverIds: came(crew.driverIds, before?.driverIds) ? (next?.driverIds ?? []) : crew.driverIds,
    trailerIds: follows ? (next?.trailerIds ?? []) : crew.trailerIds,
    follows: follows && !!next,
  };
}

/**
 * What changed of the crew. With a truck newly named, all of it: left out, the server would fill it in. Trailers that
 * follow the truck aren't named: it may have changed them since.
 */
export function crewChanges(now: Crew, was: Crew): Patch {
  const truck = now.truckId !== was.truckId;
  return {
    ...(truck ? { truckId: now.truckId || null } : {}),
    ...(truck || !same(now.driverIds, was.driverIds)
      ? { driverId: now.driverIds[0] ?? null, coDriverId: now.driverIds[1] ?? null }
      : {}),
    ...(now.follows
      ? truck || !was.follows
        ? { trailersFollowTruck: true }
        : {}
      : truck || was.follows || !same(now.trailerIds, was.trailerIds)
        ? { trailerIds: now.trailerIds, trailersFollowTruck: false }
        : {}),
  };
}

const FIELDS = [
  "tripNumber",
  "previousTripId",
  "loadedMiles",
  "deadheadMiles",
  "notes",
  "internalNotes",
] as const;
type Fields = Record<(typeof FIELDS)[number], string>;
/** Calculated miles are left out of their box: sent back as they were, they would count as entered from then on. */
const fieldsOf = (trip: Trip | undefined): Fields => ({
  ...(Object.fromEntries(FIELDS.map((name) => [name, String(trip?.[name] ?? "")])) as Fields),
  ...(trip?.loadedMilesSource === "calculated" ? { loadedMiles: "" } : {}),
  ...(trip?.deadheadMilesSource === "calculated" ? { deadheadMiles: "" } : {}),
});
export const tripFields = (now: Fields, was: Fields): Patch =>
  Object.fromEntries(
    FIELDS.filter(
      (name) => now[name].trim() !== was[name].trim() && (name !== "tripNumber" || now[name].trim()),
    ).map((name) => {
      const typed = now[name].trim();
      return [name, !typed ? null : name.endsWith("Miles") ? Number(typed) : typed];
    }),
  );

/** Whether others have changed anything since that this would write over. The stops are replaced whole. */
export function tripClashes(body: Patch, now: Trip, was: Trip): boolean {
  const theirs = {
    ...tripFields(fieldsOf(now), fieldsOf(was)),
    ...crewChanges(crewOf(now), crewOf(was)),
  };
  // Those of a trip that follows its truck change with it, which is no change to name, but not to be undone either.
  const [pulls, pulled] = [crewOf(now).trailerIds, crewOf(was).trailerIds];
  return (
    Object.keys(theirs).some((name) => name in body) ||
    (!!body.trailerIds && !same(pulls, pulled) && !same(pulls, body.trailerIds)) ||
    (!!body.stops && !!tripStopEntries(stopDrafts(now), stopDrafts(was)))
  );
}

/** A new trip, or a change to one: only what is changed here is sent. */
export function TripForm({ trip: given }: { trip?: Trip }) {
  // As it was when opened: what others change meanwhile must not be written over.
  const [trip] = useState(given);
  const [params] = useSearchParams();
  const { client } = useInstall().session;
  const go = useNavigate();
  const online = useOnline();
  const may = useCan();
  const holds = useHolds();
  const trucks = useTrucks();
  const trailers = useTrailers();
  const drivers = useAllDrivers();
  // Closed and cancelled, only its number and notes can change.
  const closed = trip?.status === "completed" || trip?.status === "cancelled";
  // Once it has left, it keeps a truck and a driver, and its trailers are those that really went.
  const left = !!trip && !closed && trip.status !== "planned" && trip.status !== "assigned";
  const title = trip ? `Edit ${trip.tripNumber}` : "New trip";
  useTitle(title);

  const [was] = useState(() => ({
    fields: fieldsOf(trip),
    crew: trip ? crewOf(trip) : NOBODY,
    stops: trip ? stopDrafts(trip) : [],
  }));
  const [fields, setFields] = useState(was.fields);
  const [crew, setCrew] = useState(was.crew);
  const stopRows = useRows<TripStopDraft>(was.stops, "trip-stops");
  const [adding, setAdding] = useState<string>();
  const stops = stopRows.rows;
  // Hidden by the server from who sees only their own trips, so there is nothing to change.
  const office = !trip || "internalNotes" in trip;
  const mayStops = holds("stops:write") && (!trip || !!trip.stops);

  // Opened from a truck's page, it starts with that truck, as if it was chosen here.
  const [asked, setAsked] = useState(trip ? null : params.get("truck"));
  const list = trucks.data;
  const sees = may("trucks.list") && may("drivers.list");
  const away = (drivers.data ?? []).filter((driver) => !works(driver, dayOf(Date.now())));
  const settled =
    !sees || !!trucks.error || (!!list && (!!drivers.data || !!drivers.error) && !trailers.isLoading);
  useEffect(() => {
    if (!asked || !settled) return;
    setAsked(null);
    // What nobody is shown is not filled in for them.
    const truck = sees ? list?.find(({ id }) => id === asked) : undefined;
    if (truck) setCrew((now) => (now.truckId ? now : withTruck(now, present(truck, away), undefined)));
  });

  const [guard] = useState(() => openedOn("trip"));
  const save = useTripSave(async (body: Patch, idempotencyKey) => {
    if (!trip) return client.trips.create(body as Created, { idempotencyKey });
    await guard(idempotencyKey, async () => tripClashes(body, await client.trips.get(trip.id), trip));
    return client.trips.update(trip.id, body, { idempotencyKey });
  });
  const send = (e: FormEvent) => {
    e.preventDefault();
    const entries = mayStops && !closed ? tripStopEntries(stops, was.stops) : undefined;
    const body: Patch = {
      ...tripFields(fields, was.fields),
      ...(closed ? {} : crewChanges(crew, was.crew)),
      ...(entries ? { stops: entries } : {}),
    };
    if (trip && !Object.keys(body).length) return go(`/trips/${trip.id}`);
    save.mutate(body, {
      onSuccess: (saved) => {
        saysCalculated(body.loadedMiles, saved.loadedMilesSource);
        saysCalculated(body.deadheadMiles, saved.deadheadMilesSource);
        go(`/trips/${saved.id}`);
      },
    });
  };
  const set = (name: keyof Fields) => (e: { target: { value: string } }) =>
    setFields({ ...fields, [name]: e.target.value });

  return (
    <>
      <h1>{title}</h1>
      {closed && (
        <p className="old">
          {trip.status === "completed" ? "Closed" : "Canceled"}: only its number and notes can change.
        </p>
      )}
      <form className="form" onSubmit={send}>
        {!closed && (
          <>
            {sees && (
              <CrewBoxes
                crew={crew}
                set={(next) => {
                  // Put back as it was, nothing was picked.
                  const back =
                    left && next.truckId === was.crew.truckId && same(next.trailerIds, was.crew.trailerIds);
                  setCrew(back ? { ...next, follows: was.crew.follows } : next);
                  // The trip before was the other truck's. Back on its first truck, it follows what it did.
                  if (next.truckId !== crew.truckId)
                    setFields((all) => ({
                      ...all,
                      previousTripId: next.truckId === was.crew.truckId ? was.fields.previousTripId : "",
                    }));
                }}
                was={trip}
                left={left}
                lists={{
                  // A truck brings its crew, so none is offered before it is known who can drive.
                  trucks: settled ? trucks.data : undefined,
                  trailers: trailers.data,
                  drivers: drivers.data,
                }}
                error={trucks.error ?? drivers.error ?? trailers.error}
              />
            )}
            {mayStops && (
              <fieldset className="card" id="trip-stops" tabIndex={-1}>
                <legend>Stops</legend>
                {!stops.length && <p className="muted">Add a load's stops, or stops such as fuel or shop.</p>}
                {stops.map((stop, i) => (
                  <StopBoxes
                    key={stop.key}
                    stop={stop}
                    number={i + 1}
                    set={(change) => stopRows.set(stop.key, change)}
                    addPlace={may("facilities.create") ? () => setAdding(stop.key) : undefined}
                    up={i > 0 && !stops[i - 1]?.past ? () => stopRows.move(i, -1) : undefined}
                    remove={() => stopRows.remove(stop.key)}
                  />
                ))}
                {may("loads.get") && may("loads.list") && (
                  <AddLoad taken={stops} was={was.stops} add={(more) => stopRows.add(...more)} />
                )}
                <div className="actions">
                  <button type="button" className="button quiet" onClick={() => stopRows.add(freshStop())}>
                    Add stop
                  </button>
                </div>
              </fieldset>
            )}
          </>
        )}
        <fieldset className="card">
          <legend>Details</legend>
          <div className="pair">
            <label className="field">
              Trip number
              <input
                maxLength={64}
                required={!!trip}
                placeholder={trip ? undefined : "Assigned automatically"}
                value={fields.tripNumber}
                onChange={set("tripNumber")}
              />
            </label>
            {!closed && (
              <>
                <TripBefore
                  value={fields.previousTripId}
                  truckId={crew.truckId}
                  self={trip?.id}
                  set={(previousTripId) => setFields({ ...fields, previousTripId })}
                />
                <label className="field">
                  Loaded miles
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    placeholder={milesHint(trip?.loadedMiles, trip?.loadedMilesSource)}
                    value={fields.loadedMiles}
                    onChange={set("loadedMiles")}
                  />
                </label>
                <label className="field">
                  Empty miles
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    placeholder={milesHint(trip?.deadheadMiles, trip?.deadheadMilesSource)}
                    value={fields.deadheadMiles}
                    onChange={set("deadheadMiles")}
                  />
                </label>
              </>
            )}
          </div>
          <div className="pair">
            <label className="field">
              Driver notes
              <textarea rows={3} maxLength={10_000} value={fields.notes} onChange={set("notes")} />
            </label>
            {office && (
              <label className="field">
                Internal notes
                <textarea
                  rows={3}
                  maxLength={10_000}
                  value={fields.internalNotes}
                  onChange={set("internalNotes")}
                />
              </label>
            )}
          </div>
        </fieldset>
        {save.error && (
          <p className="problem" role="alert">
            {save.error.message}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button" disabled={save.isPending || !online || !!asked}>
            {save.isPending ? "Saving…" : trip ? "Save changes" : "Create trip"}
          </button>
          <button
            type="button"
            className="button quiet"
            onClick={() => go(trip ? `/trips/${trip.id}` : "/trips")}
          >
            Cancel
          </button>
        </div>
      </form>
      {adding && (
        <AddPlace
          close={() => setAdding(undefined)}
          done={(place) => {
            stopRows.set(adding, { place, zone: "" });
            setAdding(undefined);
          }}
        />
      )}
    </>
  );
}

const DRIVERS = ["Driver", "Second driver"];
const TRAILERS = ["Trailer", "Second trailer", "Third trailer"];

function CrewBoxes(props: {
  crew: Crew;
  set: (crew: Crew) => void;
  /** The trip as it was: who is on it is named even if they have left since. */
  was: Trip | undefined;
  left: boolean;
  lists: {
    trucks: Truck[] | undefined;
    trailers: { id: string; unitNumber: string; outOfService: boolean }[] | undefined;
    drivers: Parameters<typeof works>[0][] | undefined;
  };
  error: Error | null;
}) {
  const { set, was, left, lists, error } = props;
  const today = dayOf(Date.now());
  const named = (name: string, off: boolean) => `${name}${off ? ", out of service" : ""}`;
  const with_ = <T extends { id: string; name: string }>(all: T[], more: { id: string; name: string }[]) => [
    ...all,
    ...more.filter(({ id }) => !all.some((one) => one.id === id)),
  ];
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, "en", { numeric: true });
  const seated = (t: Truck) =>
    t.driverIds.map((id) => lists.drivers?.find((d) => d.id === id)?.name ?? "a driver").join(" and ") ||
    "no driver seated";
  const trucks = with_(
    (lists.trucks ?? []).map((t) => ({
      id: t.id,
      name: named(lists.drivers ? `${t.unitNumber}, ${seated(t)}` : t.unitNumber, t.outOfService),
    })),
    was?.truck ? [{ id: was.truck.id, name: was.truck.unitNumber }] : [],
  ).sort(byName);
  const drivers = with_(
    (lists.drivers ?? []).filter((d) => works(d, today)).map(({ id, name }) => ({ id, name })),
    was?.drivers ?? [],
  ).sort(byName);
  const trailers = with_(
    (lists.trailers ?? []).map((t) => ({ id: t.id, name: named(t.unitNumber, t.outOfService) })),
    (was?.trailers ?? []).map((t) => ({ id: t.id, name: t.unitNumber })),
  ).sort(byName);
  const away = (lists.drivers ?? []).filter((d) => !works(d, today));
  const truckOf = (id: string) => {
    const truck = lists.trucks?.find((t) => t.id === id);
    return truck && present(truck, away);
  };
  // What the truck pulls can change while the form is open.
  const pulled = truckOf(props.crew.truckId)?.trailerIds;
  const crew = props.crew.follows && !left && pulled ? { ...props.crew, trailerIds: pulled } : props.crew;
  const [picked, setPicked] = useState<string[]>();
  const several = (
    labels: string[],
    ids: string[],
    options: { id: string; name: string }[],
    change: (ids: string[]) => void,
    needed: boolean,
  ) =>
    labels.map((label, i) =>
      i > 0 && !ids[i - 1] ? null : (
        <label key={label} className="field">
          {label}
          <select
            value={ids[i] ?? ""}
            required={needed && i === 0}
            onChange={(e) =>
              change(labels.map((_, n) => (n === i ? e.target.value : (ids[n] ?? ""))).filter(Boolean))
            }
          >
            <option value="">{i ? "None" : "Unassigned"}</option>
            {ids[i] && !options.some(({ id }) => id === ids[i]) && (
              <option value={ids[i]}>Current driver (not listed)</option>
            )}
            {options
              .filter(({ id }) => id === ids[i] || !ids.includes(id))
              .map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </select>
        </label>
      ),
    );
  return (
    <fieldset className="card">
      <legend>Truck and crew</legend>
      {error && (
        <p className="problem" role="alert">
          Some couldn't be loaded. {error.message}
        </p>
      )}
      <div className="pair">
        <label className="field">
          Truck
          <select
            value={crew.truckId}
            required={left}
            onChange={(e) => set(withTruck(crew, truckOf(e.target.value), truckOf(crew.truckId), left))}
          >
            <option value="">Unassigned</option>
            {trucks.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {several(DRIVERS, crew.driverIds, drivers, (driverIds) => set({ ...crew, driverIds }), left)}
        {several(
          TRAILERS,
          crew.trailerIds,
          trailers,
          (trailerIds) => set({ ...crew, trailerIds, follows: false }),
          false,
        )}
      </div>
      {!left && pulled && (
        <label>
          <input
            type="checkbox"
            checked={crew.follows}
            onChange={({ target: { checked } }) => {
              // Taken back, the trailers picked before are there again.
              setPicked(checked ? crew.trailerIds : undefined);
              set({ ...crew, follows: checked, trailerIds: (checked ? pulled : picked) ?? crew.trailerIds });
            }}
          />
          Trailers follow the truck
        </label>
      )}
    </fieldset>
  );
}

/** The trip its truck runs before it. When that one delivers, this one is dispatched by itself. */
function TripBefore(props: {
  value: string;
  truckId: string;
  self: string | undefined;
  set: (id: string) => void;
}) {
  const { value, truckId, self, set } = props;
  const recent = useTruckTrips(truckId);
  const trips = (recent.data?.items ?? []).filter((trip) => trip.id !== self && trip.status !== "cancelled");
  const known = trips.some(({ id }) => id === value);
  if (!truckId && !value) return null;
  return (
    <label className="field">
      Previous trip
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">None</option>
        {value && !known && <option value={value}>Current</option>}
        {trips.map((trip) => (
          <option key={trip.id} value={trip.id}>
            {trip.tripNumber}, {routeName(trip)}, {STATUS[trip.status].toLowerCase()}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Brings in what no trip works yet of a load. */
function AddLoad(props: {
  taken: TripStopDraft[];
  /** As the trip was: a stop taken off here is still on it for the server, and comes back as itself. */
  was: TripStopDraft[];
  add: (stops: TripStopDraft[]) => void;
}) {
  const { taken, was, add } = props;
  const { client } = useInstall().session;
  const [load, setLoad] = useState<Choice>();
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  // Once a load is in, the box starts over for the next one, and keeps the keyboard near.
  const [turn, setTurn] = useState(0);
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (turn) area.current?.focus();
  }, [turn]);
  const bring = async (choice: Choice) => {
    setBusy(true);
    setSaid("");
    try {
      const found = await client.loads.get(choice.id);
      const before = (id: string) => was.find((t) => t.load?.stopId === id);
      const free = new Set(waiting(found));
      const stops = (found.stops ?? []).filter(
        (stop) => (free.has(stop) || before(stop.id)) && !taken.some((t) => t.load?.stopId === stop.id),
      );
      if (stops.length) {
        add(
          stops.map(
            (stop) =>
              before(stop.id) ?? {
                ...freshStop(),
                load: {
                  stopId: stop.id,
                  number: found.loadNumber,
                  says: loadSays(
                    stop.type,
                    stop.label ?? stop.facility.name,
                    stop.facility.city,
                    stop.appointmentStart,
                    stop.timezone,
                  ),
                },
              },
          ),
        );
        setLoad(undefined);
        setTurn(turn + 1);
      }
      setSaid(
        stops.length
          ? `${found.loadNumber} added to the end of the trip.`
          : found.stops?.length
            ? `All stops of ${found.loadNumber} are already on a trip.`
            : `${found.loadNumber} has no stops.`,
      );
    } catch (e) {
      setSaid(plain(e, "Couldn't open the load."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="bring" ref={area} tabIndex={-1}>
      <Pick
        key={turn}
        label="Add load"
        of="open-loads"
        optional
        disabled={busy}
        value={load}
        onChange={(choice) => {
          setLoad(choice);
          if (choice) bring(choice);
        }}
        find={async (q, signal) =>
          (
            await client.loads.list(
              { status: ["open"], order: "newest", limit: 20, ...(q ? { q } : {}) },
              { signal },
            )
          ).items.map(({ id, loadNumber, customer, stops }) => ({
            id,
            label: loadNumber,
            more: [
              customer?.name,
              stops?.length && `${stops[0]?.facility.city} to ${stops.at(-1)?.facility.city}`,
            ]
              .filter(Boolean)
              .join(", "),
          }))
        }
      />
      <p className="muted" role="status">
        {said}
      </p>
    </div>
  );
}

function StopBoxes(props: {
  stop: TripStopDraft;
  number: number;
  set: (change: Partial<TripStopDraft>) => void;
  addPlace: (() => void) | undefined;
  up: (() => void) | undefined;
  remove: () => void;
}) {
  const { stop, number, set, addPlace, up, remove } = props;
  const { client } = useInstall().session;
  const { load, past } = stop;
  return (
    <fieldset className="stop" id={rowId(stop.key)} tabIndex={-1}>
      <legend>
        Stop {number}
        {load ? `, load ${load.number}` : `, ${KINDS[stop.kind].toLowerCase()}`}
      </legend>
      {load ? (
        <p>{load.says}</p>
      ) : (
        <div className="pair">
          <label className="field">
            Type
            <select value={stop.kind} onChange={(e) => set({ kind: e.target.value as OwnKind })}>
              {Object.entries(KINDS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Pick
            label="Place"
            of="facilities"
            value={stop.place}
            onChange={(place) => set({ place, zone: "" })}
            disabled={past}
            find={findPlaces(client)}
          />
          <ZoneAsked place={stop.place} value={stop.zone} set={(zone) => set({ zone })} />
          <label className="field">
            Planned (local)
            <input
              type="datetime-local"
              required={!!stop.end}
              value={stop.start}
              onChange={(e) => set({ start: e.target.value })}
            />
          </label>
          <label className="field">
            Window end
            <input
              type="datetime-local"
              min={stop.start || undefined}
              value={stop.end}
              onChange={(e) => set({ end: e.target.value })}
            />
          </label>
        </div>
      )}
      <label className="field">
        Driver notes
        <textarea
          rows={2}
          maxLength={10_000}
          value={stop.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </label>
      {past ? (
        <p className="muted">Already reached: can't be moved.</p>
      ) : (
        <div className="actions">
          {!load && addPlace && (
            <button type="button" className="button quiet" onClick={addPlace}>
              Add place
            </button>
          )}
          {up && (
            <button type="button" className="button quiet" onClick={up}>
              Move up
            </button>
          )}
          <button type="button" className="button quiet" onClick={remove}>
            Remove stop
          </button>
        </div>
      )}
    </fieldset>
  );
}
