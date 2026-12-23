import { useQuery } from "@tanstack/react-query";
import { ago } from "../time.js";
import { currentStop, expected, place, type Trip } from "../trips/model.js";
import { usePlanQuery } from "../trips/queries.js";
import { OLD, type Route } from "./route.js";

/** The stop a truck is on its way to: how far it still is, and when it gets there. */
export function toward(
  trip: Trip,
  route: Route | undefined,
  plan: { stops: { tripStopId: string | null; arriveAt: string }[] } | undefined,
  now: number,
) {
  const stop = currentStop(trip);
  if (!stop || (trip.status !== "in_transit" && trip.status !== "dispatched")) return undefined;
  const to = place(stop);
  if (stop.actualArrival) return { title: `At ${to}`, says: "", doubt: "", late: false };
  const { says, doubt } = expected(
    stop,
    plan?.stops.find(({ tripStopId }) => tripStopId === stop.id),
    now,
  );
  const truck = route?.truck;
  const miles = truck?.milesToNextStop;
  const old = !!truck && now - Date.parse(truck.recordedAt) >= OLD;
  const far =
    typeof miles !== "number"
      ? ""
      : old
        ? ` · distance unknown, last seen ${ago(truck?.recordedAt ?? "", now)}`
        : ` · ${Math.round(miles).toLocaleString("en-US")} mi`;
  return {
    title: `${to}${far}`,
    says: says || "No arrival estimate",
    doubt,
    late: !!stop.runningLateMinutes,
  };
}

export function Toward({ trip, route, now }: { trip: Trip; route: Route | undefined; now: number }) {
  const plan = useQuery(usePlanQuery()(trip)).data;
  const next = toward(trip, route, plan, now);
  if (!next) return null;
  return (
    <div className="toward">
      <strong>{next.title}</strong>
      {next.says && <span className={next.late ? "late" : ""}>{next.says}</span>}
      {next.doubt && <span className="late">{next.doubt}</span>}
    </div>
  );
}
