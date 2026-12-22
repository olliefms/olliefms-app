import { type OllieClient, reach } from "@olliefms/sdk";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useInstall, useMe } from "../app.js";
import { useSave } from "../save.js";
import { MINUTE } from "../time.js";
import { useCan } from "../trips/queries.js";
import { type Load, startOf, tripsOf } from "./model.js";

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

/** Open loads nobody has booked a time for. No span of time finds them. */
export function useUndated() {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["loads", "undated"],
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const page = await client.loads.list({ status: ["open"], order: "newest", limit: NEWEST }, { signal });
      return page.items.filter(
        (load) => load.kind !== "administrative" && !load.deliveredAt && startOf(load) === undefined,
      );
    },
  });
}

export function useLoad(id: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["loads", "one", id],
    refetchInterval: useEvery(),
    queryFn: () => client.loads.get(id),
  });
}

/** One change to a load, or what makes a new one. */
export function useLoadSave<T, R>(change: (input: T, idempotencyKey: string) => Promise<R>) {
  const queries = useQueryClient();
  return useSave(change, () => {
    for (const key of ["loads", "attention", "customers", "trips"])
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
      documents: [
        ...new Map(results.flatMap((r) => r.data ?? []).map((document) => [document.id, document])).values(),
      ],
    }),
  });
}
