import { Link } from "react-router";
import { useInstall } from "../app.js";
import { FleetFilter } from "../fleet/groups.js";
import { when } from "../time.js";
import { useAsked } from "../ui/asked.js";
import { Paged, usePages } from "../ui/Pages.js";
import { type Column, listed, Table } from "../ui/Table.js";
import { arrival, crew, loadsOf, routeName, STATUS, type Status, type Stop, type Trip } from "./model.js";
import { useCan, useOwnTrips, useSeesStops } from "./queries.js";

/** Every trip there has been, a page at a time, to search and narrow. The address keeps what was asked. */
export function AllTrips() {
  const { client } = useInstall().session;
  const own = useOwnTrips();
  const { params, q, set, box } = useAsked();
  const asked = params.get("status") ?? "";
  const status = asked in STATUS ? (asked as Status) : undefined;
  const fleetId = params.get("fleet") ?? "";
  const order = params.get("order") === "oldest" ? "oldest" : "newest";
  const trips = usePages({
    queryKey: ["trips", "all", status ?? "", order, q, fleetId],
    // The server refuses an order made from stops somebody isn't shown.
    sorts: useSeesStops() ? ["tripNumber", "start", "end"] : ["tripNumber"],
    read: (paging, options) =>
      client.trips.list(
        {
          order,
          ...(status ? { status: [status] } : {}),
          ...(q ? { q } : {}),
          ...(fleetId ? { fleetId } : {}),
          ...paging,
        },
        options,
      ),
  });
  const { rows } = trips;
  const maySeeLoads = useCan()("loads.list") && !own;
  const worked = ({ stops = [] }: Trip) => stops.filter(({ skipped }) => !skipped);
  const at = (stop: Stop | undefined) => {
    const time = stop && arrival(stop);
    return time && when(time, stop.timezone);
  };
  const columns: Column<Trip>[] = [
    {
      name: "Trip",
      sort: "tripNumber",
      cell: ({ id, tripNumber }) => <Link to={`/trips/${id}`}>{tripNumber}</Link>,
    },
    { name: "Route", cell: routeName },
    { name: "Starts", sort: "start", cell: (trip) => trip.stops && (at(worked(trip)[0]) ?? "Not set") },
    {
      name: "Ends",
      sort: "end",
      cell: (trip) => worked(trip).length > 1 && (at(worked(trip).at(-1)) ?? "Not set"),
    },
    ...(own ? [] : [{ name: "Driver", cell: ({ drivers }: Trip) => crew(drivers) }]),
    { name: "Truck", cell: ({ truck }) => truck?.unitNumber ?? "None" },
    { name: "Trailer", cell: ({ trailers }) => trailers.map(({ unitNumber }) => unitNumber).join(", ") },
    {
      name: "Load",
      cell: (trip) =>
        listed(
          loadsOf(trip).map(({ id, loadNumber }) =>
            maySeeLoads ? (
              <Link key={id} to={`/loads/${id}`}>
                {loadNumber}
              </Link>
            ) : (
              loadNumber
            ),
          ),
        ),
    },
    { name: "Status", cell: ({ status }) => STATUS[status] },
  ];
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input
            type="search"
            maxLength={200}
            placeholder={own ? "Trip, load or place" : "Trip, load, driver, truck or place"}
            {...box}
          />
        </label>
        <label className="field">
          Status
          <select value={status ?? ""} onChange={(e) => set("status", e.target.value)}>
            <option value="">Any</option>
            {Object.entries(STATUS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <FleetFilter value={fleetId} set={(id) => set("fleet", id)} />
        {/* Without headings to press, and for an older link that asks for it. */}
        {((trips.query.data && !trips.sorting) || order === "oldest") && (
          <label className="field">
            Order
            <select value={order} onChange={(e) => set("order", e.target.value === "oldest" ? "oldest" : "")}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
        )}
      </search>
      <Paged list={trips} what="Trips">
        <Table title="Trips" columns={columns} rows={rows} sorting={trips.sorting} empty="No trips found." />
      </Paged>
    </>
  );
}
