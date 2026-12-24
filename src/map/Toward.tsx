import { useQuery } from "@tanstack/react-query";
import { ago } from "../time.js";
import { currentStop, expected, isOpen, place, running, standing, type Trip } from "../trips/model.js";
import { usePlanQuery } from "../trips/queries.js";
import { milesLeft, type Route } from "./route.js";

/** The stop a truck is on its way to: how far it still is, and when it gets there. */
export function toward(
  trip: Trip,
  route: Route | undefined,
  plan: { stops: { tripStopId: string | null; arriveAt: string }[] } | undefined,
  now: number,
) {
  const stop = currentStop(trip);
  if (!stop || !isOpen(trip)) return undefined;
  const to = place(stop, trip);
  if (stop.actualArrival)
    return { title: standing(stop, trip), to, far: "", says: "", doubt: "", late: false };
  const rolling = running(trip);
  const { says, doubt, passed } = expected(
    stop,
    plan?.stops.find(({ tripStopId }) => tripStopId === stop.id),
    now,
  );
  if (!rolling && !says) return undefined;
  const { truck, miles, old } = milesLeft(rolling ? route : undefined, stop.id, now);
  const far =
    truck && old
      ? `distance unknown, last seen ${ago(truck.recordedAt, now)}`
      : typeof miles === "number"
        ? `${Math.round(miles).toLocaleString("en-US")} mi`
        : "";
  return {
    title: [to, far].filter(Boolean).join(" · "),
    to,
    far,
    says: says ? `${says}${passed ? ", passed" : ""}` : "No arrival estimate",
    doubt,
    late: passed || !!stop.runningLateMinutes,
  };
}

export function Toward(props: {
  trip: Trip;
  route: Route | undefined;
  now: number;
  /** What is said right above it, so that a place named there isn't named again. */
  above?: string;
}) {
  const { trip, route, now, above } = props;
  const plan = useQuery(usePlanQuery()(trip, true, true)).data;
  const next = toward(trip, route, plan, now);
  if (!next) return null;
  if (above?.includes(next.to))
    return (
      <p className={next.late ? "late" : undefined}>
        {[next.says, next.doubt, next.far].filter(Boolean).join(" · ")}
      </p>
    );
  return (
    <div className="toward">
      <strong>{next.title}</strong>
      {next.says && <span className={next.late ? "late" : ""}>{next.says}</span>}
      {next.doubt && <span className="late">{next.doubt}</span>}
    </div>
  );
}
