import type { ReactNode } from "react";
import { Link } from "react-router";
import { dayFull, dayOf } from "../time.js";
import { running } from "../trips/model.js";
import { useCan, useNow, useOpenTrips, usePositions, useTrucks } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { Pager } from "../ui/Pages.js";
import { dial } from "../ui/phone.js";
import { Reading } from "../ui/Reading.js";
import { useAllDrivers, useTrailers } from "../ui/units.js";
import { FleetFilter, useFleetName, useFleets } from "./groups.js";
import { CLASSED, fleetPath, type Kind, LISTS, type Thing, trailerSays, truckSays } from "./model.js";
import { FleetLink, Until } from "./pages.js";
import { usePlaceNames, useThings } from "./queries.js";

/** What is wrong with a unit, right under its number: beside another unit it would read as that one's. */
export const Flag = ({ children }: { children: ReactNode }) => <span className="flag late">{children}</span>;

export interface Column<T> {
  name: string;
  /** Nothing at all leaves the cell out on a phone. */
  cell: (thing: T) => ReactNode;
}

/** Units or drivers in a table, on a phone a few short lines for each. The first column names the row. */
export function Units<T extends { id: string }>(props: { title: string; columns: Column<T>[]; things: T[] }) {
  const { title, columns, things } = props;
  const [first, ...others] = columns;
  return (
    <table className="rows units">
      <caption className="hidden">{title}</caption>
      <thead>
        <tr>
          {columns.map(({ name }) => (
            <th key={name} scope="col">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {things.map((thing) => (
          <tr key={thing.id}>
            <th scope="row">{first?.cell(thing)}</th>
            {others.map(({ name, cell }) => (
              <td key={name} data-label={name}>
                {cell(thing)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Several of something, or nothing at all. */
const listed = (all: ReactNode[]): ReactNode =>
  all.length ? all.map((one, i) => [i > 0 && ", ", one]) : null;

/** The columns of a list. Those that nobody here could fill are left out. */
function useColumns(kind: Kind, rows: Thing[], archived: boolean, oneFleet: boolean): Column<Thing>[] {
  const may = useCan();
  const today = dayOf(useNow());
  const fleets = useFleets();
  const fleetName = useFleetName();
  const drivers = useAllDrivers();
  const trailers = useTrailers();
  const trucks = useTrucks(kind !== "truck");
  const trips = useOpenTrips().data?.trips.filter(running) ?? [];
  const near = new Map(usePositions().data?.map((seen) => [seen.truck.id, seen.near]));
  const places = usePlaceNames(
    rows.map((thing) => ("droppedFacilityId" in thing && !thing.truckId ? thing.droppedFacilityId : null)),
  );
  const names = new Map(drivers.data?.map(({ id, name }) => [id, name]));
  const pulled = new Map(trailers.data?.map((trailer) => [trailer.id, trailer]));
  const numbers = new Map(trucks.data?.map(({ id, unitNumber }) => [id, unitNumber]));
  const until = (on: string | null) => on && <Until on={on} today={today} brief />;

  const name: Column<Thing> = {
    name: kind === "driver" ? "Driver" : "Unit",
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
        <FleetLink kind="truck" id={thing.truckId} name={numbers.get(thing.truckId) ?? "Assigned"} />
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
    { name: "Inspection due", cell: (thing) => "inspectionDueOn" in thing && until(thing.inspectionDueOn) },
    {
      name: "Registration",
      cell: (thing) => "registrationExpiresOn" in thing && until(thing.registrationExpiresOn),
    },
  ];
  const now = (columns: Column<Thing>[]) => (archived ? [] : columns);

  if (kind === "driver")
    return [
      name,
      ...now([...(may("trucks.list") ? [truck] : []), ...(may("trips.list") ? [trip] : [])]),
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
        cell: (thing) => "licenseExpiresOn" in thing && until(thing.licenseExpiresOn),
      },
      {
        name: "Medical card expires",
        cell: (thing) => "medicalCardExpiresOn" in thing && until(thing.medicalCardExpiresOn),
      },
      ...fleet,
    ];
  if (kind === "trailer")
    return [
      name,
      { name: "Type", cell: (thing) => "type" in thing && trailerSays(thing) },
      ...now([
        truck,
        {
          name: "Location",
          cell: (thing) =>
            "droppedAt" in thing &&
            (thing.truckId
              ? near.get(thing.truckId)
              : thing.droppedAt &&
                `${places.get(thing.droppedFacilityId ?? "") ?? "Unknown"}, since ${dayFull(dayOf(thing.droppedAt), today)}`),
        },
      ]),
      ...papers,
      ...fleet,
    ];
  return [
    name,
    { name: "Model", cell: (thing) => "driverIds" in thing && truckSays(thing) },
    ...now([
      {
        name: "Driver",
        cell: (thing) =>
          ("driverIds" in thing &&
            listed(
              thing.driverIds.map((id) => (
                <FleetLink key={id} kind="driver" id={id} name={names.get(id) ?? "Driver"} />
              )),
            )) || <span className="muted">None</span>,
      },
      {
        name: "Trailer",
        cell: (thing) =>
          ("trailerIds" in thing &&
            listed(
              thing.trailerIds.map((id) => (
                <FleetLink key={id} kind="trailer" id={id} name={pulled.get(id)?.unitNumber ?? "Trailer"} />
              )),
            )) || <span className="muted">None</span>,
      },
      ...(may("trips.list") ? [trip] : []),
      ...(may("positions.latest") ? [{ name: "Location", cell: ({ id }: Thing) => near.get(id) }] : []),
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
      <Reading query={things.query} what={LISTS[kind]}>
        <div className="card scroll">
          {rows.length > 0 && <Units title={LISTS[kind]} columns={columns} things={rows} />}
          {!rows.length && (
            <p className="muted" role="status">
              No {LISTS[kind].toLowerCase()} found.
            </p>
          )}
        </div>
        <Pager list={things} what={LISTS[kind].toLowerCase()} />
      </Reading>
    </>
  );
}
