import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useInstall } from "../app.js";
import { when } from "../time.js";
import { Reading } from "../ui/Reading.js";
import { arrival, crew, routeName, STATUS, type Status } from "./model.js";

/** Every trip there has been, a page at a time, to search and narrow. The address keeps what was asked. */
export function AllTrips() {
  const { client } = useInstall().session;
  const [params, setParams] = useSearchParams();
  const asked = params.get("status") ?? "";
  const status = asked in STATUS ? (asked as Status) : undefined;
  const order = params.get("order") === "oldest" ? "oldest" : "newest";
  const q = params.get("q") ?? "";
  const set = (name: string, value: string) =>
    setParams(
      (was) => {
        if (value) was.set(name, value);
        else was.delete(name);
        return was;
      },
      { replace: true },
    );
  const [typed, setTyped] = useState(q);
  // A search that changed in the address by a link or by Back goes in the box too.
  const written = useRef(q);
  useEffect(() => {
    if (q === written.current) return;
    written.current = q;
    setTyped(q);
  }, [q]);
  useEffect(() => {
    const words = typed.trim();
    if (words === q || q !== written.current) return;
    // A search reads every trip there is, so it waits for a pause.
    const timer = setTimeout(() => {
      written.current = words;
      set("q", words);
    }, 350);
    return () => clearTimeout(timer);
  });
  const trips = useInfiniteQuery({
    queryKey: ["trips", "all", status ?? "", order, q],
    initialPageParam: "",
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam, signal }) =>
      client.trips.list(
        {
          limit: 50,
          order,
          ...(status ? { status: [status] } : {}),
          ...(q ? { q } : {}),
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
            placeholder="Trip, load, driver, truck or place"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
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
          {!rows.length && (
            <p className="muted" role="status">
              There are no such trips.
            </p>
          )}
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
