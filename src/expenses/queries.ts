import { OllieApiError, type Query, reach } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useInstall, useMe } from "../app.js";
import { useTerminals } from "../fleet/queries.js";
import { usePayees } from "../pay/queries.js";
import { useSaveAbout } from "../save.js";
import { dayOf, here, MINUTE } from "../time.js";
import { useCan, useEvery, useHolds, useNow } from "../trips/queries.js";
import type { Expense } from "./model.js";

/** More than this and the page says that it shows only some. */
const MOST = 1000;

/** Whether this person sees only expenses of their own, as a driver does. */
export const useOwnOnly = (): boolean => reach(useMe(), "expenses.list") === "own";

type Filter = Pick<
  Query<"expenses.list">,
  "status" | "category" | "driverId" | "truckId" | "trailerId" | "paidBy" | "from" | "to"
>;

/** Expenses in the order they were entered, the newest kept where there are too many. */
export function useExpenses(filter: Filter, enabled = true) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["expenses", "list", filter],
    enabled,
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const expenses: Expense[] = [];
      let more = false;
      for await (const expense of client.expenses.listAll({ ...filter, limit: 200 }, { signal })) {
        expenses.push(expense);
        if (expenses.length > MOST) {
          expenses.shift();
          more = true;
        }
      }
      return { expenses, more };
    },
  });
}

export function useExpense(id: string, fresh = false) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["expenses", "one", id],
    refetchOnMount: fresh ? "always" : true,
    refetchInterval: useEvery(),
    queryFn: () => client.expenses.get(id),
  });
}

/** Units by id, those no longer used too: an old expense still names them. */
function useUnitNames(kind: "trucks" | "trailers") {
  const { client } = useInstall().session;
  const allowed = useCan()(`${kind}.list`);
  return useQuery({
    queryKey: [kind, "names"],
    enabled: allowed,
    staleTime: 5 * MINUTE,
    queryFn: async ({ signal }) => {
      const names: { id: string; name: string }[] = [];
      const asked = { archived: "any", limit: 200 } as const;
      const units =
        kind === "trucks"
          ? client.trucks.listAll(asked, { signal })
          : client.trailers.listAll(asked, { signal });
      for await (const { id, unitNumber } of units)
        names.push({ id, name: `${kind === "trucks" ? "Truck" : "Trailer"} ${unitNumber}` });
      return names;
    },
  });
}

/** What each driver, truck and trailer is called, as far as this person is told. */
export function useNames(): Map<string, string> {
  const { payees } = usePayees();
  const trucks = useUnitNames("trucks").data;
  const trailers = useUnitNames("trailers").data;
  return useMemo(
    () => new Map([...payees, ...(trucks ?? []), ...(trailers ?? [])].map(({ id, name }) => [id, name])),
    [payees, trucks, trailers],
  );
}

/** What says something else once an expense changed: statements, jobs and loads count them. */
export const READS = ["expenses", "settlements", "maintenance", "loads", "documents", "ifta", "attention"];
export const useExpenseSave = <T, R>(change: (input: T, idempotencyKey: string) => Promise<R>) =>
  useSaveAbout(READS, change);

/** The company's time zone, and where it comes from. Null on a server from before it had one of its own. */
export function useTimeZone() {
  const { client } = useInstall().session;
  const allowed = useCan()("settings.timeZone.get");
  return useQuery({
    queryKey: ["settings", "time-zone"],
    enabled: allowed,
    staleTime: 5 * MINUTE,
    queryFn: () =>
      client.settings.timeZone.get().catch((e) => {
        if (e instanceof OllieApiError && e.status === 404) return null;
        throw e;
      }),
  });
}

/**
 * The clock the fleet's days go by: the company's own, else its default terminal's, as the server has it.
 * Somebody who isn't told of either, such as a driver, goes by their own.
 */
export function useFleetClock() {
  const terminals = useTerminals();
  const home = terminals.data?.find(({ isDefault }) => isDefault);
  const own = useTimeZone();
  const zone = own.data?.effectiveTimeZone ?? (terminals.data ? (home?.timezone ?? "UTC") : here);
  // The main terminal decides only where the server says nothing of a time zone of the company's own.
  const known = !!own.data || (own.data === null && !!terminals.data);
  return {
    zone,
    known,
    /** The read still on its way that decides it. */
    waits: own.isLoading ? own : terminals.isLoading && !own.data ? terminals : undefined,
    today: dayOf(useNow(), zone),
  };
}

/** Whether this person may record an expense, or change this one. A driver's own reach only their own. */
export function useWrites(expense?: Expense): boolean {
  const { driverProfileId } = useMe();
  const may = useCan();
  const all = useHolds()("expenses:write");
  if (!may("expenses.create")) return false;
  return all || (!!driverProfileId && (!expense || expense.driverId === driverProfileId));
}

/** The trip and the load an expense names, as far as this person may read them. */
export function useNamedWork({ tripId, loadId }: { tripId?: string | null; loadId?: string | null }) {
  const { client } = useInstall().session;
  const may = useCan();
  const trip = useQuery({
    queryKey: ["trips", "one", tripId ?? ""],
    enabled: !!tripId && may("trips.get"),
    queryFn: () => client.trips.get(tripId ?? ""),
  }).data;
  const load = useQuery({
    queryKey: ["loads", "one", loadId ?? ""],
    enabled: !!loadId && may("loads.get"),
    queryFn: () => client.loads.get(loadId ?? ""),
  }).data;
  return { trip, load };
}
