import { type OperationId, reach } from "@olliefms/sdk";
import { Link } from "react-router";
import { useMe } from "../app.js";
import { OLD } from "../map/route.js";
import { ago, dayFull, dayOf } from "../time.js";
import { running } from "../trips/model.js";
import { useCan, useNow, useOpenTrips, usePositions, useTrucks } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { Paged } from "../ui/Pages.js";
import { dial } from "../ui/phone.js";
import { type Column, Flag, listed, Table } from "../ui/Table.js";
import { useAllDrivers, useTrailers } from "../ui/units.js";
import { FleetFilter, useFleetName, useFleets } from "./groups.js";
import { CLASSED, fleetPath, type Kind, LISTS, type Thing, trailerSays, truckSays } from "./model.js";
import { FleetLink, Until } from "./pages.js";
import { useDropped, useThings } from "./queries.js";

/** The columns of a list. Those that nobody here could fill are left out. */
function useColumns(kind: Kind, rows: Thing[], archived: boolean, oneFleet: boolean): Column<Thing>[] {
  const can = useCan();
  const me = useMe();
  // Somebody shown only their own trips would read a blank as a truck without one.
  const all = (operation: OperationId) => can(operation) && reach(me, operation) !== "own";
  const seen = { trips: all("trips.list"), places: all("positions.latest") };
  const now = useNow();
  const today = dayOf(now);
  const fleets = useFleets();
  const fleetName = useFleetName();
  const drivers = useAllDrivers(kind === "truck" && !archived);
  const trailers = useTrailers(kind === "truck" && !archived);
  const trucks = useTrucks(kind !== "truck" && !archived);
  const open = useOpenTrips(seen.trips && kind !== "trailer" && !archived);
  const trips = open.data?.trips.filter(running) ?? [];
  const positions = usePositions(seen.places && kind !== "driver" && !archived);
  const near = new Map(
    positions.data?.map(({ truck, near, position: { recordedAt } }) => [
      truck.id,
      near && (now - Date.parse(recordedAt) > OLD ? `${near}, ${ago(recordedAt, now)}` : near),
    ]),
  );
  const places = useDropped(rows.flatMap((thing) => ("droppedAt" in thing && !thing.truckId ? [thing] : [])));
  const names = new Map(drivers.data?.map(({ id, name }) => [id, name]));
  const pulled = new Map(trailers.data?.map((trailer) => [trailer.id, trailer]));
  const numbers = new Map(trucks.data?.map(({ id, unitNumber }) => [id, unitNumber]));
  const dropped = (id: string, at: string) => {
    const since = dayFull(dayOf(at), today);
    const place = places.get(id);
    return place ? `${place}, since ${since}` : `Dropped ${since}`;
  };
  const until = (on: string | null) => on && <Until on={on} today={today} brief />;

  const name: Column<Thing> = {
    name: kind === "driver" ? "Driver" : "Unit",
    sort: kind === "driver" ? "name" : "unitNumber",
    cell: (thing) => (
      <>
        <Link to={fleetPath(kind, thing.id)}>{"name" in thing ? thing.name : thing.unitNumber}</Link>
        {"name" in thing
          ? thing.terminatedOn && (
              <Flag>
                {thing.terminatedOn <= today ? "Left" : "Leaves"} {dayFull(thing.terminatedOn, today)}
              </Flag>
            )
          : thing.outOfService && (
              <Flag>{["Out of service", thing.outOfServiceReason].filter(Boolean).join(": ")}</Flag>
            )}
        {"needsReview" in thing && thing.needsReview && <Flag>Review</Flag>}
      </>
    ),
  };
  const trip: Column<Thing> = {
    name: "Trip",
    cell: ({ id }) =>
      listed(
        trips
          .filter((one) => (kind === "driver" ? one.drivers.some((d) => d.id === id) : one.truck?.id === id))
          .map((one) => (
            <Link key={one.id} to={`/trips/${one.id}`}>
              {one.tripNumber}
            </Link>
          )),
      ),
  };
  const truck: Column<Thing> = {
    name: "Truck",
    cell: (thing) =>
      "truckId" in thing && thing.truckId ? (
        <FleetLink
          kind="truck"
          id={thing.truckId}
          name={numbers.get(thing.truckId) ?? (trucks.isLoading ? "" : "Assigned")}
        />
      ) : (
        <span className="muted">None</span>
      ),
  };
  const fleet: Column<Thing>[] =
    !oneFleet && fleets.data?.length ? [{ name: "Fleet", cell: (thing) => fleetName(thing) }] : [];
  const papers: Column<Thing>[] = [
    {
      name: "Plate",
      cell: (thing) => ("plate" in thing ? [thing.plate, thing.plateState].filter(Boolean).join(" ") : null),
    },
    {
      name: "Inspection due",
      sort: "inspectionDueOn",
      cell: (thing) => "inspectionDueOn" in thing && until(thing.inspectionDueOn),
    },
    {
      name: "Registration",
      sort: "registrationExpiresOn",
      cell: (thing) => "registrationExpiresOn" in thing && until(thing.registrationExpiresOn),
    },
  ];
  const current = (columns: Column<Thing>[]) => (archived ? [] : columns);

  if (kind === "driver")
    return [
      name,
      ...current([truck, ...(seen.trips ? [trip] : [])]),
      { name: "Type", cell: (thing) => "name" in thing && CLASSED[thing.classification] },
      {
        name: "Phone",
        cell: (thing) => "phone" in thing && thing.phone && <a href={dial(thing.phone)}>{thing.phone}</a>,
      },
      {
        name: "CDL",
        cell: (thing) =>
          "cdlClass" in thing &&
          [thing.cdlClass, thing.licenseState, thing.cdlEndorsements.join("")].filter(Boolean).join(" "),
      },
      {
        name: "License expires",
        sort: "licenseExpiresOn",
        cell: (thing) => "licenseExpiresOn" in thing && until(thing.licenseExpiresOn),
      },
      {
        name: "Medical card expires",
        sort: "medicalCardExpiresOn",
        cell: (thing) => "medicalCardExpiresOn" in thing && until(thing.medicalCardExpiresOn),
      },
      ...fleet,
    ];
  if (kind === "trailer")
    return [
      name,
      { name: "Type", cell: (thing) => "type" in thing && trailerSays(thing) },
      ...current([
        truck,
        {
          name: seen.places ? "Location" : "Dropped at",
          cell: (thing) =>
            "droppedAt" in thing &&
            (thing.truckId ? near.get(thing.truckId) : thing.droppedAt && dropped(thing.id, thing.droppedAt)),
        },
      ]),
      ...papers,
      ...fleet,
    ];
  return [
    name,
    { name: "Model", cell: (thing) => "driverIds" in thing && truckSays(thing) },
    ...current([
      {
        name: "Driver",
        cell: (thing) =>
          ("driverIds" in thing &&
            listed(
              thing.driverIds.map((id) => (
                <FleetLink
                  key={id}
                  kind="driver"
                  id={id}
                  name={names.get(id) ?? (drivers.isLoading ? "" : "Assigned")}
                />
              )),
            )) || <span className="muted">None</span>,
      },
      {
        name: "Trailer",
        cell: (thing) =>
          ("trailerIds" in thing &&
            listed(
              thing.trailerIds.map((id) => (
                <FleetLink
                  key={id}
                  kind="trailer"
                  id={id}
                  name={pulled.get(id)?.unitNumber ?? (trailers.isLoading ? "" : "Assigned")}
                />
              )),
            )) || <span className="muted">None</span>,
      },
      ...(seen.trips ? [trip] : []),
      ...(seen.places ? [{ name: "Location", cell: ({ id }: Thing) => near.get(id) }] : []),
      ...(rows.some((thing) => "leasedTo" in thing && thing.leasedTo)
        ? [{ name: "Leased to", cell: (thing: Thing) => "leasedTo" in thing && thing.leasedTo?.carrierName }]
        : []),
    ]),
    ...papers,
    ...fleet,
  ];
}

/** Every truck, trailer or driver, a page at a time. */
export function All({ kind }: { kind: Kind }) {
  const { params, q, set, box } = useAsked();
  const archived = params.get("archived") === "true";
  const fleetId = params.get("fleet") ?? "";
  const things = useThings(kind, { q, archived, fleetId });
  const { rows } = things;
  const columns = useColumns(kind, rows, archived, !!fleetId);
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input
            type="search"
            maxLength={100}
            placeholder={kind === "driver" ? "Name" : "Unit number"}
            {...box}
          />
        </label>
        <label className="field">
          Show
          <select value={archived ? "true" : ""} onChange={(e) => set("archived", e.target.value)}>
            <option value="">Active</option>
            <option value="true">Archived</option>
          </select>
        </label>
        <FleetFilter value={fleetId} set={(id) => set("fleet", id)} />
      </search>
      <Paged list={things} what={LISTS[kind]}>
        <Table
          title={LISTS[kind]}
          columns={columns}
          rows={rows}
          sorting={things.sorting}
          empty={`No ${LISTS[kind].toLowerCase()} found.`}
        />
      </Paged>
    </>
  );
}
