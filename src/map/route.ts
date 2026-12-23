import type { Result } from "@olliefms/sdk";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { ago, HOUR, MINUTE } from "../time.js";
import { SOON, useCan, useEvery } from "../trips/queries.js";
import { straightMiles } from "./distance.js";
import type { Line, Place, Point } from "./provider.js";

export type Route = Result<"trips.route"> | Result<"loads.route">;

/** Older than this, a position says where a truck was and not where it is. */
export const OLD = 30 * MINUTE;

/** How often a route that is still being worked out is asked for, before settling for less often. */
const WAITING = 4_000;

interface Asked {
  data: Route | undefined;
  dataUpdateCount: number;
  errorUpdateCount: number;
}
const again = ({ data, dataUpdateCount, errorUpdateCount }: Asked, otherwise: number) =>
  data?.status === "pending" ? (dataUpdateCount + errorUpdateCount < 10 ? WAITING : SOON * 2) : otherwise;

/** The ways of the trips a truck has after this one, in the same order. One that isn't known is undefined. */
export function useLaterRoutes(ids: string[]): (Route | undefined)[] {
  const { client } = useInstall().session;
  const every = useEvery();
  const may = useCan()("trips.route");
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: ["routes", "trip", id],
      enabled: may,
      refetchInterval: ({ state }: { state: Asked }) => again(state, every),
      queryFn: ({ signal }: { signal: AbortSignal }): Promise<Route> => client.trips.route(id, { signal }),
    })),
    combine: known,
  });
}
const known = (queries: { data?: Route | undefined }[]) => queries.map(({ data }) => data);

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
    refetchInterval: ({ state }) => again(state, moving ? MINUTE : every),
  });
}

/** Who is to be named for all of these, each once. */
export const creditOf = (routes: (Route | undefined)[]): string =>
  [...new Set(routes.flatMap((route) => route?.attribution?.split(" | ") ?? []))].join(" | ");

/** The stops of several trips, with one name where one ends and the next begins at the same place. */
export function placesOf(stops: Place[]): Place[] {
  const places: Place[] = [];
  for (const stop of stops)
    if (!places.some((one) => one.name === stop.name && straightMiles(one, stop) < SAME_MILES))
      places.push(stop);
  return places;
}
const SAME_MILES = 0.3;

const pointsOf = (line: { coordinates: number[][] } | null): Point[] =>
  (line?.coordinates ?? []).flatMap(([lng, lat]) =>
    lng === undefined || lat === undefined ? [] : [{ lat, lng }],
  );

/** Where a truck was, and when, if that is known. */
type Seen = Point & { at?: number | undefined };
/** Where a truck was seen between leaving one stop, or being sent out, and reaching the next. */
interface Trail {
  since: number;
  until: number | undefined;
  points: Seen[];
}

/** What is known beside the route, for drawing it. */
interface Around {
  /** By the stop each leg goes to. It is nearer the truth than a road the truck isn't on. */
  trails?: ReadonlyMap<string, Trail>;
  truck?: Seen | undefined;
  /** Where each stop is, by its id. */
  stops?: ReadonlyMap<string, Point>;
  /** The trip is over: what wasn't driven never will be. */
  over?: boolean;
}

/** What lies between two sightings further apart than this, in both miles and time, isn't known. */
const GAP_MILES = 2;
const GAP = 20 * MINUTE;
/** How far a truck may have got since its route was read. */
const sinceThen = (read: string, at: number | undefined): number =>
  Math.max(10, (((at ?? Date.parse(read)) - Date.parse(read)) / HOUR) * 80);
/** A truck this near a road is taken to be on it, where the route says nothing of the truck. */
const NEAR_MILES = 1;
const unknown = (a: Seen, b: Seen): boolean =>
  straightMiles(a, b) > GAP_MILES && (a.at === undefined || b.at === undefined || b.at - a.at > GAP);

/** What the truck drove, by where it was seen, with what nobody saw dashed. */
function seenLines(seen: (Seen | undefined)[]): Line[] {
  const points = seen.flatMap((one) => (one ? [one] : []));
  const lines: Line[] = [];
  for (const [i, to] of points.entries()) {
    const from = points[i - 1];
    if (!from) continue;
    const straight = unknown(from, to);
    const last = lines.at(-1);
    const plain = { lat: to.lat, lng: to.lng };
    if (last && !straight && !last.straight) last.points.push(plain);
    else lines.push({ kind: "driven", straight, points: [{ lat: from.lat, lng: from.lng }, plain] });
  }
  return lines;
}

/** A road cut where it passes nearest to a truck, looking no further along than `miles`. */
function cutAt(road: Point[], truck: Point, miles = Number.POSITIVE_INFINITY): [Point[], Point[]] {
  const wide = Math.cos((truck.lat * Math.PI) / 180);
  let best = { i: 0, point: road[0], far: Number.POSITIVE_INFINITY };
  let along = 0;
  for (const [i, b] of road.entries()) {
    const a = road[i - 1];
    if (!a) continue;
    if (along > miles) break;
    along += straightMiles(a, b);
    const [dx, dy] = [(b.lng - a.lng) * wide, b.lat - a.lat];
    const [px, py] = [(truck.lng - a.lng) * wide, truck.lat - a.lat];
    const part = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
    const far = Math.hypot(px - part * dx, py - part * dy);
    if (far < best.far)
      best = { i, point: { lat: a.lat + part * dy, lng: a.lng + part * (b.lng - a.lng) }, far };
  }
  const { i, point } = best;
  return point && i
    ? [
        [...road.slice(0, i), point],
        [point, ...road.slice(i)],
      ]
    : [[], road];
}

/** The lines to draw. The leg being driven starts at the truck where its road isn't known. */
export function linesOf(route: Route | undefined, around: Around = {}): Line[] {
  const { trails, truck, stops, over } = around;
  const off = route?.truck?.onRoute === false;
  return (route?.legs ?? [])
    .flatMap((leg): Line[] => {
      const straight = leg.kind !== "road";
      const current = leg.progress === "current";
      const trail = trails?.get(leg.stopId);
      // Where it was before it left on this leg says nothing about it.
      const here = trail && truck?.at !== undefined && truck.at < trail.since ? undefined : truck;
      let driven = pointsOf(leg.driven);
      let ahead = pointsOf(leg.ahead);
      const from = driven[0] ?? ahead[0] ?? stops?.get(leg.fromStopId ?? "");
      const to = ahead.at(-1) ?? driven.at(-1) ?? stops?.get(leg.stopId);
      if (current && here && to) {
        if (straight) ahead = [here, to].map(({ lat, lng }) => ({ lat, lng }));
        else if (driven.length) {
          // The server cut it where the truck was then, which may be a few minutes ago.
          const [since, rest] = cutAt(ahead, here, sinceThen(route?.truck?.recordedAt ?? "", here.at));
          driven = [...driven, ...since];
          ahead = rest;
        } else {
          const [since, rest] = cutAt(ahead, here);
          if (off) ahead = rest;
          else if (rest[0] && straightMiles(rest[0], here) < NEAR_MILES) [driven, ahead] = [since, rest];
        }
      }
      const left = current && off && !straight;
      const seen = (trail?.points.length ?? 0) > 1 && (left || (straight && leg.progress !== "ahead"));
      const lines =
        seen || (current && (left || straight) && !driven.length && here)
          ? seenLines([
              from && { ...from, at: trail?.since },
              ...(trail?.points ?? []),
              current ? here : to && { ...to, at: trail?.until },
            ])
          : [{ kind: "driven" as const, straight, points: driven }];
      return [...lines, { kind: "ahead" as const, straight, points: over ? [] : ahead }];
    })
    .filter(({ points }) => points.length > 1);
}

/** What the truck does after the trip being looked at. */
export const laterLines = (routes: (Route | undefined)[]): Line[] =>
  routes.flatMap((route) =>
    linesOf(route).map(({ points, straight }) => ({ points, straight, kind: "later" as const })),
  );

/** Splits where a truck was seen by the leg it was on. The first begins when it was sent out. */
export function trailsOf(
  stops: { id: string; skipped: boolean; actualArrival: string | null; actualDeparture: string | null }[],
  seen: (Point & { at: number })[],
  sent?: string | null,
): Map<string, Trail> {
  const made = stops.filter(({ skipped }) => !skipped);
  return new Map(
    made.flatMap(({ id, actualArrival }, i): [string, Trail][] => {
      const left = i ? made[i - 1]?.actualDeparture : sent;
      if (!left) return [];
      const since = Date.parse(left);
      const until = actualArrival ? Date.parse(actualArrival) : undefined;
      return [[id, { since, until, points: seen.filter(({ at }) => at >= since && at <= (until ?? at)) }]];
    }),
  );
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
  // A step has to be small beside what the map shows, which is less the shorter the trip.
  const step = Math.max(box[2] - box[0], box[3] - box[1]) < 1 ? 2 : 1;
  return points.length ? box.map((side) => side.toFixed(step)).join() : "";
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

/** How far the truck still is from the stop it is on its way to, where its position is recent enough to say. */
export function milesLeft(route: Route | undefined, stopId: string, now: number) {
  // The trip and its route are read apart, and one may be a stop behind the other.
  const same = route?.legs.find(({ progress }) => progress === "current")?.stopId === stopId;
  const truck = (same && route?.truck) || null;
  const old = !!truck && now - Date.parse(truck.recordedAt) >= OLD;
  // Null where it can't be known: the truck has gone on since, nobody can say how far.
  return { truck, old, miles: old ? null : (truck?.milesToNextStop ?? undefined) };
}

/**
 * Whether there is a dashed line to be seen with all the lines in view. A short one, as from a stop to a yard beside
 * it, is behind the dots and names of its ends.
 */
function dashed(lines: Line[]): boolean {
  let straight = 0;
  const [low, high] = [
    { lat: 90, lng: 180 },
    { lat: -90, lng: -180 },
  ];
  for (const line of lines)
    for (const [i, point] of line.points.entries()) {
      low.lat = Math.min(low.lat, point.lat);
      low.lng = Math.min(low.lng, point.lng);
      high.lat = Math.max(high.lat, point.lat);
      high.lng = Math.max(high.lng, point.lng);
      const before = line.points[i - 1];
      if (line.straight && before) straight += straightMiles(before, point);
    }
  return straight > SAME_MILES && straight > Math.min(straightMiles(low, high) * SEEN_SHARE, SEEN_MILES);
}
const SEEN_SHARE = 0.05;
/** Somebody can zoom in on this much. */
const SEEN_MILES = 5;

/** What the picture can't say by itself, in a few words each. */
export function routeNotes(
  route: Route | undefined,
  lines: Line[],
  { now = Date.now(), over, waiting }: { now?: number; over?: boolean; waiting?: boolean } = {},
): string[] {
  if (!route) return [];
  const { truck, legs, status } = route;
  const notes: string[] = [];
  // An old position says how far it was then, and not how far it is.
  if (truck && !over) {
    const old = now - Date.parse(truck.recordedAt) >= OLD;
    if (!truck.onRoute)
      notes.push(
        `${truck.milesFromRoute.toLocaleString("en-US")} mi off route${old ? ` when last seen, ${ago(truck.recordedAt, now)}` : ""}`,
      );
  }
  if (
    !over &&
    legs.some(
      ({ hazmat, kind, progress }) => progress !== "done" && hazmat === "not_checked" && kind === "road",
    )
  )
    notes.push("Route not checked for hazmat");
  // The server's own map of main roads knows no low bridge and no weight limit.
  if (!over && legs.some(({ provider, progress }) => progress !== "done" && provider === "highways"))
    notes.push("Not a truck route: check bridges and weight limits");
  if (status === "pending" || waiting) notes.push("Finding the route…");
  else if (dashed(lines)) notes.push("Dashed: straight line");
  return notes;
}
