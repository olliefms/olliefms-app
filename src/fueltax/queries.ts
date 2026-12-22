import { OllieApiError } from "@olliefms/sdk";
import { keepPreviousData, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useInstall } from "../app.js";
import { useSaveAbout } from "../save.js";
import { MINUTE } from "../time.js";
import { useCan, useEvery } from "../trips/queries.js";
import type { Return, TripSheet } from "./model.js";

/** While the server works miles out again, the page looks for the end of it. */
const SOON = 15_000;

function useReturnQuery() {
  const { client } = useInstall().session;
  const every = useEvery();
  return (quarter: string) => ({
    queryKey: ["ifta", "return", quarter],
    // Worked out from every mile and gallon each time it is asked for.
    staleTime: MINUTE,
    refetchInterval: (query: { state: { data: Return | undefined } }) =>
      query.state.data?.recomputing ? SOON : every,
    queryFn: () => client.ifta.returns.get(quarter),
  });
}
export const useReturn = (quarter: string) => useQuery(useReturnQuery()(quarter));
/** Whether a quarter's miles are being worked out again. Once they are done, every page reads them anew. */
export function useRecomputing(quarter: string): boolean {
  const queries = useQueryClient();
  const now = useReturn(quarter).data?.recomputing ?? false;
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
  return useQueries({ queries: quarters.map(useReturnQuery()) });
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

export function useMiles(from: string, to: string, truckId = "") {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["ifta", "miles", from, to, truckId],
    placeholderData: truckId ? undefined : keepPreviousData,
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
