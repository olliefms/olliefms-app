import { useQuery } from "@tanstack/react-query";
import { Navigate, useLocation } from "react-router";
import { useInstall } from "../app.js";

const ORDER = ["in_transit", "dispatched", "assigned", "planned", "delivered", "completed"];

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
  // On a relayed load somebody can have two trips: the one under way is what a link is about.
  const trip = ORDER.flatMap((wanted) => data?.items.find(({ status }) => status === wanted) ?? [])[0];
  return <Navigate to={trip ? `/trips/${trip.id}` : "/trips"} replace />;
}
