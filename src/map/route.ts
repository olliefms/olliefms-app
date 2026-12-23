import type { Result } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { MINUTE } from "../time.js";
import { SOON, useCan, useEvery } from "../trips/queries.js";
import type { Line, Point } from "./provider.js";

export type Route = Result<"trips.route"> | Result<"loads.route">;

/** Older than this, a position says where a truck was and not where it is. */
export const OLD = 30 * MINUTE;

/** How often a route that is still being worked out is asked for, before settling for less often. */
const WAITING = 4_000;

/** The way a trip or a load goes, leg by leg. Where the server knows no road, it answers with straight lines. */
export function useRoute(of: "trip" | "load", id: string | undefined, moving = false) {
  const { client } = useInstall().session;
  const every = useEvery();
  const may = useCan()(of === "trip" ? "trips.route" : "loads.route");
  return useQuery({
    queryKey: ["routes", of, id ?? ""],
    enabled: may && !!id,
    queryFn: ({ signal }): Promise<Route> =>
      of === "trip"
        ? client.trips.route(id as string, { signal })
        : client.loads.route(id as string, { signal }),
    refetchInterval: ({ state }) =>
      state.data?.status === "pending"
        ? state.dataUpdateCount + state.errorUpdateCount < 10
          ? WAITING
          : SOON * 2
        : moving
          ? 2 * MINUTE
          : every,
  });
}

const pointsOf = (line: { coordinates: number[][] } | null): Point[] =>
  (line?.coordinates ?? []).flatMap(([lng, lat]) =>
    lng === undefined || lat === undefined ? [] : [{ lat, lng }],
  );

/** What is known beside the route, for drawing it. */
interface Around {
  /** Where the truck was seen, which is nearer the truth than a straight line, or than a road it isn't on. */
  trail?: Point[];
  /** The stops whose legs the trail goes back to. */
  covered?: ReadonlySet<string>;
  truck?: Point | undefined;
  /** Where each stop is, by its id. */
  stops?: ReadonlyMap<string, Point>;
  /** The trip is over: what wasn't driven never will be. */
  over?: boolean;
}

/** The lines to draw. The leg being driven starts at the truck where its road isn't known. */
export function linesOf(route: Route | undefined, around: Around = {}): Line[] {
  const { trail = [], covered, truck, stops, over } = around;
  const seen = trail.length > 1 && wantsTrail(route);
  const off = route?.truck?.onRoute === false;
  const lines = (route?.legs ?? []).flatMap((leg): Line[] => {
    const straight = leg.kind !== "road";
    const current = leg.progress === "current";
    const shown = seen && ((current && (off || straight)) || (straight && covered?.has(leg.stopId)));
    let ahead = over ? [] : pointsOf(leg.ahead);
    const to = ahead.at(-1) ?? stops?.get(leg.stopId);
    if (straight && current && !over && truck && to) ahead = [truck, to];
    return [
      { kind: "driven" as const, straight, points: shown ? [] : pointsOf(leg.driven) },
      { kind: "ahead" as const, straight, points: ahead },
    ].filter(({ points }) => points.length > 1);
  });
  return seen ? [{ kind: "driven", straight: false, points: trail }, ...lines] : lines;
}

/** Changes when a map has to move to show all of these, and not for each mile a truck drives. */
export function boundsKey(points: Point[]): string {
  const box = [90, 180, -90, -180] as [number, number, number, number];
  for (const { lat, lng } of points) {
    box[0] = Math.min(box[0], lat);
    box[1] = Math.min(box[1], lng);
    box[2] = Math.max(box[2], lat);
    box[3] = Math.max(box[3], lng);
  }
  return points.length ? box.map((side) => side.toFixed(1)).join() : "";
}

/** Whether where the truck was seen says more than the route does. */
export const wantsTrail = (route: Route | undefined): boolean =>
  !!route &&
  (route.truck?.onRoute === false ||
    // Not a first leg whose start isn't known: the truck was seen on that one before this trip.
    route.legs.some(
      (leg) => leg.progress !== "ahead" && (leg.kind === "straight" || leg.issue === "no_coordinates"),
    ));

/** Where each stop is, by its id, as far as the lines say. */
export function endsOf(route: Route | undefined): Map<string, Point> {
  const ends = new Map<string, Point>();
  for (const { fromStopId, stopId, driven, ahead } of route?.legs ?? []) {
    const points = [...pointsOf(driven), ...pointsOf(ahead)];
    const [first, last] = [points[0], points.at(-1)];
    if (fromStopId && first && !ends.has(fromStopId)) ends.set(fromStopId, first);
    if (last) ends.set(stopId, last);
  }
  return ends;
}

/** Where the first leg starts, when that isn't at a stop of the trip's own. */
export function startOf(route: Route | undefined): Point | undefined {
  const first = route?.legs[0];
  if (!first || first.fromStopId !== null) return undefined;
  return [...pointsOf(first.driven), ...pointsOf(first.ahead)][0];
}

/** What the picture can't say by itself, in a few words each. `next` is the place being driven to. */
export function routeNotes(
  route: Route | undefined,
  lines: Line[],
  { next, now = Date.now(), over }: { next?: string | undefined; now?: number; over?: boolean } = {},
): string[] {
  if (!route) return [];
  const { truck, legs, status } = route;
  const notes: string[] = [];
  // An old position says how far it was then, and not how far it is.
  if (truck && now - Date.parse(truck.recordedAt) < OLD) {
    if (truck.milesToNextStop !== null && next)
      notes.push(`${Math.round(truck.milesToNextStop).toLocaleString("en-US")} mi to ${next}`);
    if (!truck.onRoute) notes.push(`${truck.milesFromRoute.toLocaleString("en-US")} mi off route`);
  }
  if (
    !over &&
    legs.some(
      ({ hazmat, kind, progress }) => progress !== "done" && hazmat === "not_checked" && kind === "road",
    )
  )
    notes.push("Route not checked for hazmat");
  if (status === "pending") notes.push("Finding the route…");
  else if (lines.some(({ straight }) => straight)) notes.push("Dashed: straight line, not the road");
  return notes;
}
