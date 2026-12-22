import type { Query } from "@olliefms/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { useSave } from "../save.js";
import { MINUTE } from "../time.js";
import { useCan, useHolds, useTrucks } from "../trips/queries.js";
import { useTrailers } from "../ui/units.js";
import type { Defect, Inspected, Job, Unit } from "./model.js";

/** More than this and the page says that it shows only some. */
const MOST = 1000;
export const useEvery = () => (useCan()("events.stream") ? 5 * MINUTE : MINUTE);

type Filter = Pick<
  Query<"maintenance.list">,
  "open" | "status" | "category" | "truckId" | "trailerId" | "from"
>;

/** Jobs, the newest first. */
export function useJobs(filter: Filter) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["maintenance", "jobs", filter],
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const jobs: Job[] = [];
      let more = false;
      for await (const job of client.maintenance.listAll({ ...filter, limit: 200 }, { signal })) {
        jobs.push(job);
        // They come oldest first, and the newest are the ones to keep.
        if (jobs.length > MOST) {
          jobs.shift();
          more = true;
        }
      }
      return { jobs: jobs.reverse(), more };
    },
  });
}

export function useJob(id: string, fresh = false) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["maintenance", "one", id],
    refetchInterval: useEvery(),
    refetchOnMount: fresh ? "always" : true,
    queryFn: () => client.maintenance.get(id),
  });
}

/** Every service of every unit in a program, the soonest due first. */
export function useDue(unit?: string, enabled = true) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["maintenance", "due", unit ?? ""],
    enabled,
    refetchInterval: useEvery(),
    queryFn: async () => {
      const ask = unit ? { unit } : {};
      // The server gives what is due, or what isn't yet, and not both at once.
      const [due, later] = await Promise.all([
        client.maintenance.due({ ...ask, state: "due" }),
        client.maintenance.due({ ...ask, state: "ok" }),
      ]);
      return [...due.items, ...later.items];
    },
  });
}

/** How a service of a unit is counted, once that is known. */
export function useIntervals(unit: string | undefined, service: string | null | undefined) {
  const due = useDue(unit, !!unit && !!service);
  return due.data?.find(({ serviceId }) => serviceId === service)?.intervals;
}

/** Defects nobody has put right yet, or every one of a unit. */
export function useDefects(unit?: Unit) {
  const { client } = useInstall().session;
  const filter = unit
    ? unit.kind === "truck"
      ? { truckId: unit.id }
      : { trailerId: unit.id }
    : { unresolved: "true" as const };
  return useQuery({
    queryKey: ["maintenance", "defects", filter],
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const defects: Defect[] = [];
      for await (const defect of client.maintenance.defects.listAll({ ...filter, limit: 200 }, { signal })) {
        defects.push(defect);
        if (defects.length > MOST) defects.shift();
      }
      return defects.reverse();
    },
  });
}

export function useDefect(id: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["maintenance", "defects", "one", id],
    refetchInterval: useEvery(),
    queryFn: () => client.maintenance.defects.get(id),
  });
}

export function usePrograms() {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["maintenance", "programs"],
    queryFn: async ({ signal }) => {
      const programs = [];
      for await (const program of client.maintenance.programs.listAll(
        { archived: "any", limit: 200 },
        { signal },
      ))
        programs.push(program);
      return programs.sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name));
    },
  });
}

export function useProgram(id: string, fresh = false) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["maintenance", "programs", id],
    refetchOnMount: fresh ? "always" : true,
    queryFn: () => client.maintenance.programs.get(id),
  });
}

/** What was spent from a day to another, by the kind of work. */
export function useCosts(from: string, to: string) {
  const { client } = useInstall().session;
  const allowed = useCan()("maintenance.costs");
  const holds = useHolds();
  return useQuery({
    queryKey: ["maintenance", "costs", from, to],
    enabled: allowed && holds("expenses:read"),
    queryFn: () => client.maintenance.costs({ from, to, groupBy: "category" }),
  });
}

/** Trucks and trailers with their annual inspection's day, where this person may see them. */
export function useInspected(): { units: Inspected[]; failed: boolean } {
  const trucks = useTrucks();
  const trailers = useTrailers();
  const units = [
    ...(trucks.data ?? []).map((t) => ({
      kind: "truck" as const,
      id: t.id,
      number: t.unitNumber,
      inspectionDueOn: t.inspectionDueOn,
    })),
    ...(trailers.data ?? []).map((t) => ({
      kind: "trailer" as const,
      id: t.id,
      number: t.unitNumber,
      inspectionDueOn: t.inspectionDueOn,
    })),
  ];
  return { units, failed: [trucks, trailers].some(({ data, error }) => !!error && !data) };
}

/** One change to the shop's work, and what to read again after it. */
export function useMaintenanceSave<T, R>(change: (input: T, idempotencyKey: string) => Promise<R>) {
  const queries = useQueryClient();
  return useSave(change, () => {
    // A job can hold its unit out of service, and an inspection moves the day the next is due.
    for (const key of ["maintenance", "attention", "trucks", "trailers", "documents"])
      queries.invalidateQueries({ queryKey: [key] });
  });
}

export const monthStart = (today: string) => `${today.slice(0, 7)}-01`;
