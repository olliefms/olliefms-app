import { useInfiniteQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { useInstall } from "../app.js";
import { when } from "../time.js";
import { Reading } from "../ui/Reading.js";
import { arrival, crew, routeName, STATUS, type Status } from "./model.js";

/** Every trip there has been, a page at a time, in the order they were made. */
export function AllTrips() {
  const { client } = useInstall().session;
  const [params, setParams] = useSearchParams();
  const asked = params.get("status") ?? "";
  const status = asked in STATUS ? (asked as Status) : undefined;
  const trips = useInfiniteQuery({
    queryKey: ["trips", "all", status ?? ""],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      client.trips.list({
        limit: 50,
        ...(status ? { status } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (page) => page.nextCursor,
  });
  const rows = trips.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <label className="field narrow">
        Status
        <select
          value={status ?? ""}
          onChange={(e) => setParams(e.target.value ? { status: e.target.value } : {}, { replace: true })}
        >
          <option value="">Any</option>
          {Object.entries(STATUS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <Reading query={trips} what="Trips">
        <div className="card scroll">
          <table className="rows">
            <caption className="muted">Oldest first</caption>
            <thead>
              <tr>
                <th scope="col">Trip</th>
                <th scope="col">Route</th>
                <th scope="col">Starts</th>
                <th scope="col">Driver</th>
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
                    <td>{crew(trip.drivers)}</td>
                    <td>{trip.truck?.unitNumber ?? "None"}</td>
                    <td>{STATUS[trip.status]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!rows.length && <p className="muted">There are no such trips.</p>}
        </div>
        {trips.hasNextPage && (
          <button
            type="button"
            className="button quiet"
            disabled={trips.isFetchingNextPage}
            onClick={() => trips.fetchNextPage()}
          >
            {trips.isFetchingNextPage ? "Reading…" : "Show more"}
          </button>
        )}
      </Reading>
    </>
  );
}
