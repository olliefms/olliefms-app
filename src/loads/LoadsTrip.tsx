import { useQuery } from "@tanstack/react-query";
import { Navigate, useLocation } from "react-router";
import { useInstall } from "../app.js";

/** Whoever sees only their own trips' loads finds what they may know of one on its trip, so a link to it goes there. */
export function LoadsTrip() {
  const { client } = useInstall().session;
  const id = useLocation().pathname.split("/")[2] ?? "";
  const { data, isPending } = useQuery({
    queryKey: ["trips", "all", "load", id],
    enabled: !!id,
    retry: false,
    queryFn: ({ signal }) => client.trips.list({ loadId: id, order: "newest", limit: 20 }, { signal }),
  });
  if (id && isPending) return <p role="status">Loading…</p>;
  const trip = data?.items.find(({ status }) => status !== "cancelled");
  return <Navigate to={trip ? `/trips/${trip.id}` : "/trips"} replace />;
}
