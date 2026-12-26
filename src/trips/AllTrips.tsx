import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useInstall } from "../app.js";
import { FleetFilter } from "../fleet/groups.js";
import { when } from "../time.js";
import { useAsked } from "../ui/asked.js";
import { readMore } from "../ui/more.js";
import { Reading } from "../ui/Reading.js";
import { arrival, crew, routeName, STATUS, type Status } from "./model.js";
import { useOwnTrips } from "./queries.js";

/** Every trip there has been, a page at a time, to search and narrow. The address keeps what was asked. */
export function AllTrips() {
  const { client } = useInstall().session;
  const own = useOwnTrips();
  const { params, q, set, box } = useAsked();
  const asked = params.get("status") ?? "";
  const status = asked in STATUS ? (asked as Status) : undefined;
  const fleetId = params.get("fleet") ?? "";
  const order = params.get("order") === "oldest" ? "oldest" : "newest";
  const trips = useInfiniteQuery({
    queryKey: ["trips", "all", status ?? "", order, q, fleetId],
    initialPageParam: "",
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam, signal }) =>
      client.trips.list(
        {
          limit: 50,
          order,
          ...(status ? { status: [status] } : {}),
          ...(q ? { q } : {}),
          ...(fleetId ? { fleetId } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        },
        { signal },
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
  const rows = trips.data?.pages.flatMap((page) => page.items) ?? [];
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
        <label className="field">
          Order
          <select value={order} onChange={(e) => set("order", e.target.value === "oldest" ? "oldest" : "")}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>
      </search>
      <Reading query={trips} what="Trips">
        <div className="card scroll">
          <table className="rows">
            <caption className="hidden">Trips</caption>
            <thead>
              <tr>
                <th scope="col">Trip</th>
                <th scope="col">Route</th>
                <th scope="col">Starts</th>
                {!own && <th scope="col">Driver</th>}
                <th scope="col">Truck</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((trip) => {
                const first = trip.stops?.[0];
                const starts = first && arrival(first);
                return (
                  <tr key={trip.id}>
                    <th scope="row">
                      <Link to={`/trips/${trip.id}`}>{trip.tripNumber}</Link>
                    </th>
                    <td>{routeName(trip)}</td>
                    <td>{starts ? when(starts, first.timezone) : "Not set"}</td>
                    {!own && <td>{crew(trip.drivers)}</td>}
                    <td data-label="Truck">{trip.truck?.unitNumber ?? "None"}</td>
                    <td>{STATUS[trip.status]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!rows.length && (
            <p className="muted" role="status">
              No trips found.
            </p>
          )}
        </div>
        {trips.hasNextPage && (
          <button
            type="button"
            className="button quiet"
            disabled={trips.isFetchingNextPage}
            onClick={() => readMore(trips)}
          >
            {trips.isFetchingNextPage ? "Loading…" : "Show more"}
          </button>
        )}
      </Reading>
    </>
  );
}
