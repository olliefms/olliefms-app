import { OllieApiError } from "@olliefms/sdk";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useInstall } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import { useSaveAbout } from "../save.js";
import { dayOf, MINUTE } from "../time.js";
import { useCan, useEvery } from "../trips/queries.js";
import type { Return, TripSheet } from "./model.js";

/** While the server works miles out again, the page looks for the end of it. */
const SOON = 15_000;

function useReturnQuery() {
  const { client } = useInstall().session;
  const every = useEvery();
  return (quarter: string, watched = false) => ({
    queryKey: ["ifta", "return", quarter],
    // Worked out from every mile and gallon each time it is asked for.
    staleTime: MINUTE,
    refetchInterval: (query: { state: { data: Return | undefined } }) =>
      watched && query.state.data?.recomputing ? SOON : every,
    queryFn: () => client.ifta.returns.get(quarter),
  });
}
/** A quarter's return. `watched` looks more often while its miles are being worked out again. */
export const useReturn = (quarter: string, watched = false) => useQuery(useReturnQuery()(quarter, watched));
/** Whether a quarter's miles are being worked out again. Once they are done, every page reads them anew. */
export function useRecomputing(quarter: string): boolean {
  const queries = useQueryClient();
  const now = useReturn(quarter, true).data?.recomputing ?? false;
  const was = useRef(now);
  useEffect(() => {
    if (was.current && !now)
      queries.invalidateQueries({
        predicate: ({ queryKey }) => queryKey[0] === "ifta" && queryKey[1] !== "return",
      });
    was.current = now;
  }, [now, queries]);
  return now;
}
export function useReturns(quarters: string[]) {
  const ask = useReturnQuery();
  return useQueries({ queries: quarters.map((quarter) => ask(quarter)) });
}

export function useFiling(quarter: string, version: number) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["ifta", "filing", quarter, version],
    enabled: version > 0,
    queryFn: () => client.ifta.returns.filing(quarter, version),
  });
}

/** How the fleet is set up for IFTA, or null when it isn't. */
export function useProfile(fresh = false) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["ifta", "profile"],
    refetchOnMount: fresh ? "always" : true,
    queryFn: () =>
      client.ifta.profile.get().catch((e: unknown) => {
        if (e instanceof OllieApiError && e.status === 404) return null;
        throw e;
      }),
  });
}

/** The day IFTA was set up here, null when it isn't, undefined while that isn't known. */
export function useSince(): string | null | undefined {
  const { data } = useProfile();
  const { zone } = useFleetClock();
  return data ? dayOf(data.createdAt, zone) : data;
}

export function useMiles(from: string, to: string, truckId = "") {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["ifta", "miles", from, to, truckId],
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) =>
      (await client.ifta.distance({ from, to, ...(truckId ? { truckId } : {}) }, { signal })).items,
  });
}

export function useDays(truckId: string, from: string, to: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["ifta", "days", truckId, from, to],
    refetchInterval: useEvery(),
    queryFn: async () => (await client.ifta.truckDays(truckId, { from, to })).items,
  });
}

/** A truck's trip sheets, those set aside too. */
export function useTripSheets(truckId: string, from: string, to: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["ifta", "sheets", truckId, from, to],
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const sheets: TripSheet[] = [];
      const asked = { truckId, from, to, archived: "any", limit: 200 } as const;
      for await (const sheet of client.ifta.tripSheets.listAll(asked, { signal })) sheets.push(sheet);
      return sheets.sort((a, b) => b.startOn.localeCompare(a.startOn));
    },
  });
}

export function useTripSheet(id: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["ifta", "sheet", id],
    refetchOnMount: "always",
    queryFn: () => client.ifta.tripSheets.get(id),
  });
}

export function useCarrierCheck(quarter: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["ifta", "carrier", quarter],
    enabled: useCan()("ifta.carrierCheck"),
    staleTime: MINUTE,
    queryFn: async () => (await client.ifta.carrierCheck(quarter)).items,
  });
}

/** What says something else once miles, a trip sheet or a filing changed. */
export const READS = ["ifta", "attention"];
export const useTaxSave = <T, R>(change: (input: T, idempotencyKey: string) => Promise<R>) =>
  useSaveAbout(READS, change);
