import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { useSave } from "../save.js";
import { MINUTE } from "../time.js";
import { useCan, useTrucks } from "../trips/queries.js";
import { useTrailers } from "../ui/units.js";
import type { ComplianceRecord, Driver } from "./model.js";

const MOST = 2000;
export const useEvery = () => (useCan()("events.stream") ? 5 * MINUTE : MINUTE);

export function useRecords(archived: "false" | "true" = "false") {
  const { client } = useInstall().session;
  const allowed = useCan()("compliance.records.list");
  return useQuery({
    queryKey: ["compliance", "records", archived],
    enabled: allowed,
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const records: ComplianceRecord[] = [];
      let more = false;
      for await (const record of client.compliance.records.listAll({ archived, limit: 200 }, { signal })) {
        records.push(record);
        if (records.length > MOST) {
          records.shift();
          more = true;
        }
      }
      return { records, more };
    },
  });
}

export function useRecord(id: string, fresh = false) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["compliance", "one", id],
    refetchInterval: useEvery(),
    refetchOnMount: fresh ? "always" : true,
    queryFn: () => client.compliance.records.get(id),
  });
}

/** Everyone who drives for the company now. */
export function useAllDrivers() {
  const { client } = useInstall().session;
  const allowed = useCan()("drivers.list");
  return useQuery({
    queryKey: ["drivers", "all"],
    enabled: allowed,
    staleTime: 5 * MINUTE,
    queryFn: async ({ signal }) => {
      const drivers: Driver[] = [];
      for await (const driver of client.drivers.listAll({ limit: 200 }, { signal })) drivers.push(driver);
      return drivers;
    },
  });
}

/** What there is to keep papers for, read from the three places their dates are kept. */
export function useHoldings() {
  const records = useRecords();
  const drivers = useAllDrivers();
  const trucks = useTrucks();
  const trailers = useTrailers();
  const reads = [
    ["Records", records],
    ["Drivers", drivers],
    ["Trucks", trucks],
    ["Trailers", trailers],
  ] as const;
  return {
    found: {
      ...(records.data ? { records: records.data.records } : {}),
      ...(drivers.data ? { drivers: drivers.data } : {}),
      ...(trucks.data ? { trucks: trucks.data } : {}),
      ...(trailers.data ? { trailers: trailers.data } : {}),
    },
    more: !!records.data?.more,
    /** Being read for the first time. */
    pending: reads.some(([, read]) => read.isEnabled && read.isPending),
    /** What this person may see and can't be read: a list without it must say so. */
    failed: reads.flatMap(([name, read]) =>
      read.isEnabled && read.error && !read.data ? [{ name, read }] : [],
    ),
  };
}

export function useTypes() {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["compliance", "types"],
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => (await client.compliance.types()).items,
  });
}

/** One change to a paper or a date, and what to read again after it. */
export function useComplianceSave<T, R>(change: (input: T, idempotencyKey: string) => Promise<R>) {
  const queries = useQueryClient();
  return useSave(change, () => {
    for (const key of ["compliance", "attention", "drivers", "trucks", "trailers", "documents"])
      queries.invalidateQueries({ queryKey: [key] });
  });
}
