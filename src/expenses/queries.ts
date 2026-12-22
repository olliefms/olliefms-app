import { type Query, reach } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useInstall, useMe } from "../app.js";
import { usePayees } from "../pay/queries.js";
import { useSaveAbout } from "../save.js";
import { MINUTE } from "../time.js";
import { useCan, useEvery } from "../trips/queries.js";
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
export const READS = ["expenses", "settlements", "maintenance", "loads", "documents"];
export const useExpenseSave = <T, R>(change: (input: T, idempotencyKey: string) => Promise<R>) =>
  useSaveAbout(READS, change);
