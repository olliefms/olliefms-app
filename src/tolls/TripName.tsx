import { Link } from "react-router";
import { useNamedWork } from "../expenses/queries.js";

/** A trip's number, linked, once it is read. */
export function TripName({ id }: { id: string }) {
  const { trip } = useNamedWork({ tripId: id });
  return trip ? <Link to={`/trips/${id}`}>{trip.tripNumber}</Link> : "Trip";
}
