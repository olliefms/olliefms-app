import { type OperationId, type Result, reach } from "@olliefms/sdk";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { useInstall, useMe } from "../app.js";
import { can, isOn, offAt, offers } from "../features/model.js";
import { brought, readTrips } from "../live.js";
import { refused, useSave } from "../save.js";
import { MINUTE } from "../time.js";
import {
  endOf,
  isListed,
  type OpenTrips,
  type Origin,
  originOf,
  running,
  runsIn,
  type Status,
  type Trip,
} from "./model.js";

/** More open trips than this and the page says that it shows only some. */
const MOST = 2000;
const OPEN: Status[] = ["planned", "assigned", "dispatched", "in_transit", "delivered"];

/**
 * What this person is offered. `past` is for what a record still holds of a feature that is off: it is
 * shown, and may be taken back. On the pages of such a feature that goes for everything.
 */
export function useCan(past = false): (operation: OperationId) => boolean {
  const me = useMe();
  const old = offAt(me, useLocation().pathname) !== undefined || past;
  return (operation) => offers(me, operation, old);
}
/** Whether the company has a feature on, for a word or a field that belongs to it. */
export function useOn(): (feature: string) => boolean {
  const me = useMe();
  return (feature) => isOn(me, feature);
}

/** The time, moving on every half minute so that "12 min ago" stays true. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE / 2);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Changes arrive by themselves for whoever may read the journal; others ask each minute. */
export const useEvery = () => (useCan()("events.stream") ? 5 * MINUTE : MINUTE);

/** Every trip that is not closed or cancelled. */
export function useOpenTrips(enabled = true) {
  const { client } = useInstall().session;
  const allowed = useCan()("trips.list");
  const queries = useQueryClient();
  return useQuery({
    queryKey: ["trips", "open"],
    enabled: enabled && allowed,
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const began = Date.now();
      const list = await upTo(MOST, client.trips.listAll({ status: OPEN, limit: 200 }, { signal }));
      return brought(queries, began, list, isListed);
    },
  });
}

async function upTo(most: number, all: AsyncIterable<Trip>): Promise<OpenTrips> {
  const trips: Trip[] = [];
  for await (const trip of all) {
    if (trips.length === most) return { trips, more: true };
    trips.push(trip);
  }
  return { trips, more: false };
}

/** Whether this person makes trips. One made by somebody shown only their own would be gone from their sight. */
export function useMakesTrips(): boolean {
  const me = useMe();
  return can(me, "trips.create") && reach(me, "trips.list") !== "own";
}

/** Whether this person is shown only the trips they are on, as a driver is. */
export const useOwnTrips = (): boolean => reach(useMe(), "trips.list") === "own";

/** Whether this person holds a scope, for what no operation of its own asks for. */
export function useHolds(): (scope: string) => boolean {
  const me = useMe();
  const prefix = me.scopePrefix ?? "";
  return (scope) => me.scopes.some((held) => held === scope || held === prefix + scope);
}

/** Whether the lists this person reads carry each trip's stops, without which there are no times to go by. */
export function useSeesStops(): boolean {
  const own = reach(useMe(), "trips.list") === "own";
  const holds = useHolds();
  return holds("stops:read") || holds("stops:write") || (own && holds("stops:read:self"));
}

/** The trips of these statuses that run between two moments. live.ts keeps them up to date by their key. */
export function useTripsBetween(from: number, to: number, status: Status[]) {
  const { client } = useInstall().session;
  const queries = useQueryClient();
  return useQuery({
    queryKey: ["trips", "between", from, to, status],
    enabled: useSeesStops(),
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const began = Date.now();
      const span = { from: new Date(from).toISOString(), to: new Date(to).toISOString() };
      const list = await upTo(MOST, client.trips.listAll({ ...span, status, limit: 200 }, { signal }));
      return brought(queries, began, list, (trip) => status.includes(trip.status) && runsIn(trip, from, to));
    },
  });
}

/** Miles still being worked out are there a moment later. */
export const SOON = MINUTE / 4;

/** One trip. `fresh` reads it even if it was read a moment ago. */
export function useTrip(id: string, fresh = false) {
  const every = useEvery();
  const { client } = useInstall().session;
  const queries = useQueryClient();
  // The list's own copy stands in until the trip is read, and stays when it can't be.
  const listed = () => {
    const open = queries.getQueryState<OpenTrips>(["trips", "open"]);
    const trip = open?.data?.trips.find((one) => one.id === id);
    return trip && { trip, at: open?.dataUpdatedAt ?? 0 };
  };
  const query = useQuery({
    queryKey: ["trips", "one", id],
    refetchOnMount: fresh ? "always" : true,
    refetchInterval: ({ state: { data } }) => (data?.suggestedMiles?.status === "pending" ? SOON : every),
    queryFn: () => client.trips.get(id),
    placeholderData: () => listed()?.trip,
  });
  if (query.data || !query.error || refused(query.error)) return query;
  const last = listed();
  return last ? { ...query, data: last.trip, dataUpdatedAt: last.at } : query;
}

/**
 * Where a trip starts from, when it follows another. The trip says so itself. Whoever may open
 * the one before is also told when it is due to end.
 */
export function useOrigin(trip: Trip): Origin | null {
  const { client } = useInstall().session;
  const every = useEvery();
  const id = trip.origin?.tripId;
  const before = useQuery({
    queryKey: ["trips", "origin", id],
    enabled: !!id,
    refetchInterval: every,
    queryFn: async () => endOf(await client.trips.get(id as string)) ?? null,
  }).data;
  return trip.origin ? (before ?? originOf(trip)) : null;
}

/** The latest trips of a truck. */
export function useTruckTrips(truckId: string, enabled = true) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["trips", "all", "of", truckId],
    enabled: enabled && !!truckId,
    queryFn: ({ signal }) => client.trips.list({ truckId, order: "newest", limit: 20 }, { signal }),
  });
}

/** The hours plan of one trip: where the drivers' breaks and rests fall, and when each stop is reached. */
export function usePlanQuery() {
  const { client } = useInstall().session;
  const allowed = useCan()("trips.hoursPlan");
  // `follow` keeps the plan of a trip somebody is watching as fresh as where its truck is.
  return (trip: Trip | undefined, enabled = true, follow = false) => ({
    queryKey: ["plans", trip?.id ?? ""],
    enabled: enabled && allowed && !!trip && plannable(trip),
    staleTime: follow && trip && running(trip) ? MINUTE / 2 : 5 * MINUTE,
    refetchInterval: follow && trip && running(trip) ? MINUTE : 5 * MINUTE,
    retry: false,
    queryFn: async () => {
      const { id, stops } = trip as Trip;
      const plan = await client.trips.hoursPlan(id);
      // Without a start the server plans to leave now. A trip still to start is shown leaving when it has to.
      const begun = stops?.some((stop) => stop.actualArrival);
      const early = plan.leaveBy && Date.parse(plan.leaveBy) - Date.parse(plan.startAt) > 15 * MINUTE;
      return begun || !early ? plan : client.trips.hoursPlan(id, { startAt: plan.leaveBy as string });
    },
  });
}
const plannable = (trip: Trip) =>
  ["assigned", "dispatched", "in_transit"].includes(trip.status) &&
  !!trip.stops?.some((stop) => !stop.skipped && !stop.actualDeparture);

/** What each driver has left now, by driver id. */
export function useHours() {
  const { client } = useInstall().session;
  const allowed = useCan()("hos.available");
  return useQuery({
    queryKey: ["hours"],
    enabled: allowed,
    refetchOnReconnect: true,
    refetchInterval: 5 * MINUTE,
    queryFn: async ({ signal }) => {
      const hours = new Map<string, Awaited<ReturnType<typeof client.hos.available>>["items"][number]>();
      for await (const item of client.hos.availableAll({ limit: 200 }, { signal }))
        hours.set(item.driver.id, item);
      return hours;
    },
  });
}

/** Every truck's last position. Positions aren't in the journal, so they are asked for. */
type Latest = Result<"positions.latest">["items"][number];

export function usePositions(enabled = true) {
  const { client } = useInstall().session;
  const allowed = useCan()("positions.latest");
  return useQuery({
    queryKey: ["positions"],
    enabled: enabled && allowed,
    refetchInterval: MINUTE / 2,
    // A server from before it named the nearest town leaves that out.
    queryFn: async (): Promise<(Latest & { near?: string | null })[]> =>
      (await client.positions.latest({})).items,
  });
}

export function useTrucks(enabled = true) {
  const { client } = useInstall().session;
  const allowed = useCan()("trucks.list");
  return useQuery({
    queryKey: ["trucks"],
    enabled: enabled && allowed,
    staleTime: 5 * MINUTE,
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const trucks = [];
      for await (const truck of client.trucks.listAll({ limit: 200 }, { signal })) trucks.push(truck);
      return trucks;
    },
  });
}

/** One change to a trip. Its answer, or why it was refused, is for the caller to show. */
export function useChange<T, R>(trip: string, change: (input: T, idempotencyKey: string) => Promise<R>) {
  const { client } = useInstall().session;
  const queries = useQueryClient();
  return useSave(change, () => {
    readTrips(queries, client, [trip]);
    queries.invalidateQueries({ queryKey: ["attention"] });
  });
}

/** A trip made, or changed in more ways than its own page keeps up with. */
export function useTripSave<T, R>(change: (input: T, idempotencyKey: string) => Promise<R>) {
  const queries = useQueryClient();
  return useSave(change, () => {
    for (const key of ["trips", "plans", "routes", "loads", "attention"])
      queries.invalidateQueries({ queryKey: [key] });
  });
}

/** The people on a trip, with their phone numbers where the reader may see them. */
export function useDrivers(trip: Pick<Trip, "drivers">) {
  const { client } = useInstall().session;
  const allowed = useCan()("drivers.get");
  return useQueries({
    queries: trip.drivers.map(({ id }) => ({
      queryKey: ["drivers", id],
      enabled: allowed,
      staleTime: 5 * MINUTE,
      queryFn: () => client.drivers.get(id),
    })),
  }).flatMap((query) => (query.data ? [query.data] : []));
}

/** Where these facilities are, by id, for those that have been found on the map. */
export function usePlaces(facilities: string[]) {
  const { client } = useInstall().session;
  const allowed = useCan()("facilities.get");
  const ids = [...new Set(facilities)];
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: ["facilities", id],
      enabled: allowed,
      staleTime: 60 * MINUTE,
      queryFn: () => client.facilities.get(id),
    })),
    combine: placesOf,
  });
}
const placesOf = (queries: { data?: { id: string; lat: number | null; lng: number | null } }[]) =>
  new Map(
    queries.flatMap(({ data }) =>
      data && data.lat !== null && data.lng !== null ? [[data.id, { lat: data.lat, lng: data.lng }]] : [],
    ),
  );
