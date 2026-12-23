import { type OllieClient, type Result, reach } from "@olliefms/sdk";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useInstall, useMe } from "../app.js";
import { useSave } from "../save.js";
import { MINUTE } from "../time.js";
import { SOON, useCan } from "../trips/queries.js";
import { type Load, startOf, tripsOf } from "./model.js";

type Document = Result<"documents.get">;

/** More loads than this and the page says that it shows only some. */
const MOST = 1000;
/** Open loads with no dates can't be asked for, so they are looked for among this many of the newest. */
export const NEWEST = 200;

const useEvery = () => (useCan()("events.stream") ? 5 * MINUTE : MINUTE);

/** Whether this person sees only the loads on their own trips, with little about each. */
export const useOwnOnly = () => reach(useMe(), "loads.list") === "own";

/** The loads whose time meets a span. */
export function useLoadsBetween(from: number, to: number, status: NonNullable<Load["status"]>[]) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["loads", "between", from, to, status],
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const loads: Load[] = [];
      const span = { from: new Date(from).toISOString(), to: new Date(to).toISOString() };
      for await (const load of client.loads.listAll({ ...span, status, limit: 200 }, { signal })) {
        if (loads.length === MOST) return { loads, more: true };
        loads.push(load);
      }
      return { loads, more: false };
    },
  });
}

/** Open loads nobody has booked a time for, and those that are only to be billed. No span of time finds them. */
export function useUndated() {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["loads", "undated"],
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const page = await client.loads.list({ status: ["open"], order: "newest", limit: NEWEST }, { signal });
      return page.items.filter(
        (load) => load.kind === "administrative" || (!load.deliveredAt && startOf(load) === undefined),
      );
    },
  });
}

/** One load. `fresh` reads it even if it was read a moment ago. */
export function useLoad(id: string, fresh = false) {
  const { client } = useInstall().session;
  const every = useEvery();
  return useQuery({
    queryKey: ["loads", "one", id],
    refetchOnMount: fresh ? "always" : true,
    refetchInterval: ({ state }) => (state.data?.suggestedMiles?.status === "pending" ? SOON : every),
    queryFn: () => client.loads.get(id),
  });
}

/** One change to a load, or what makes a new one. */
export function useLoadSave<T, R>(change: (input: T, idempotencyKey: string) => Promise<R>) {
  const queries = useQueryClient();
  return useSave(change, () => {
    for (const key of ["loads", "routes", "attention", "customers", "trips", "documents"])
      queries.invalidateQueries({ queryKey: [key] });
  });
}

/**
 * The papers of a load. They hang on the load, on its stops or on the trips that work
 * it, and the server lists them only by the one record each is linked to.
 */
export function useDocuments(load: Load) {
  const { client } = useInstall().session;
  const allowed = useCan()("documents.list");
  const links: Parameters<OllieClient["documents"]["list"]>[0][] = [
    { loadId: load.id },
    ...(load.stops ?? []).map((stop) => ({ loadStopId: stop.id })),
    ...tripsOf(load).map((trip) => ({ tripId: trip.id })),
  ];
  return useQueries({
    queries: links.map((link) => ({
      queryKey: ["documents", link],
      enabled: allowed,
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        (await client.documents.list({ ...link, limit: 100 }, { signal })).items,
    })),
    combine: (results) => ({
      allowed,
      pending: results.some((r) => r.isPending),
      error: results.find((r) => r.error && !r.data)?.error,
      documents: filed(
        load,
        results.flatMap((r) => r.data ?? []),
      ),
    }),
  });
}

/** Each paper once. A trip can carry other loads, so what hangs only on it says so, and what is another load's goes. */
export function filed(load: Load, found: Document[]): { document: Document; trip?: string }[] {
  const stops = new Set(load.stops?.map((stop) => stop.id));
  const trips = new Map(tripsOf(load).map((trip) => [trip.id, trip.tripNumber]));
  return [...new Map(found.map((document) => [document.id, document])).values()].flatMap((document) => {
    const links = document.links.filter((link) => link.kind === "load" || link.kind === "loadStop");
    if (links.some((link) => link.id === load.id || stops.has(link.id))) return [{ document }];
    if (links.length) return [];
    const trip = document.links.map((link) => trips.get(link.id)).find(Boolean);
    return [{ document, ...(trip ? { trip } : {}) }];
  });
}
