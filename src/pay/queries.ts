import { reach } from "@olliefms/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { useInstall, useMe } from "../app.js";
import { useSave } from "../save.js";
import { useCan, useEvery } from "../trips/queries.js";
import type { Adjustment, Statement } from "./model.js";

/** More than this and the page says that it shows only some. */
const MOST = 1000;

/** Whether this person sees only statements of their own, as a driver does. */
export const useOwnOnly = (): boolean => reach(useMe(), "settlements.list") === "own";

/** Every statement in one state. */
export function useStatements(status: Statement["status"], enabled = true) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["settlements", "list", status],
    enabled,
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const statements: Statement[] = [];
      for await (const statement of client.settlements.listAll({ status, limit: 200 }, { signal })) {
        if (statements.length === MOST) return { statements, more: true };
        statements.push(statement);
      }
      return { statements, more: false };
    },
  });
}

export function useStatement(id: string, fresh = false) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["settlements", "one", id],
    refetchOnMount: fresh ? "always" : true,
    refetchInterval: useEvery(),
    queryFn: () => client.settlements.get(id),
  });
}

/** Adjustments no approved statement counts yet, everybody's or one driver's. */
export function useAdjustments(driverId = "") {
  const { client } = useInstall().session;
  const allowed = useCan()("payAdjustments.list");
  return useQuery({
    queryKey: ["pay", "adjustments", driverId],
    enabled: allowed,
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const adjustments: Adjustment[] = [];
      for await (const one of client.payAdjustments.listAll(
        { open: "true", limit: 200, ...(driverId ? { driverId } : {}) },
        { signal },
      )) {
        if (adjustments.length === MOST) return { adjustments, more: true };
        adjustments.push(one);
      }
      return { adjustments, more: false };
    },
  });
}

export function useDeductions(driverId: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["pay", "deductions", driverId],
    enabled: !!driverId,
    refetchInterval: useEvery(),
    queryFn: async () => (await client.payDeductions.list(driverId)).items,
  });
}

export function useEscrows(driverId: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["pay", "escrow", driverId],
    enabled: !!driverId,
    refetchInterval: useEvery(),
    queryFn: async () => (await client.escrowAccounts.list(driverId)).items,
  });
}

export function useSchedule() {
  const { client } = useInstall().session;
  const allowed = useCan()("settings.paySchedule.get");
  return useQuery({
    queryKey: ["pay", "schedule"],
    enabled: allowed,
    queryFn: async () => (await client.settings.paySchedule.get()).paySchedule,
  });
}

/**
 * The people who are paid, by id. Whoever keeps the pay need not be shown the drivers themselves,
 * and then these are the ones with a statement lately.
 */
export function usePayees() {
  const { client } = useInstall().session;
  const may = useCan();
  // Somebody who has left can still be owed a last statement, or an escrow.
  const all = useQuery({
    queryKey: ["drivers", "payees"],
    enabled: may("drivers.list"),
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const drivers: { id: string; name: string }[] = [];
      for await (const { id, name, archived } of client.drivers.listAll(
        { archived: "any", limit: 200 },
        { signal },
      ))
        drivers.push({ id, name: archived ? `${name} (archived)` : name });
      return drivers;
    },
  });
  const named = useQuery({
    queryKey: ["settlements", "names"],
    enabled: !may("drivers.list") && may("payAdjustments.list"),
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const names = new Map<string, string>();
      let read = 0;
      for await (const { driverId, driverName } of client.settlements.listAll({ limit: 200 }, { signal })) {
        if (!names.has(driverId)) names.set(driverId, driverName);
        read += 1;
        if (read === MOST) break;
      }
      return [...names].map(([id, name]) => ({ id, name }));
    },
  });
  const query = may("drivers.list") ? all : named;
  const { data } = query;
  const payees = useMemo(
    () =>
      (data ?? []).map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "en")),
    [data],
  );
  return { query, payees, everybody: may("drivers.list") };
}

/** One change about pay, and what to read again after it, or after it was refused: then it went by what was old. */
export function usePaySave<T, R>(
  change: (input: T, idempotencyKey: string) => Promise<R>,
  more: string[] = [],
) {
  const queries = useQueryClient();
  const read = () => {
    for (const key of ["settlements", "pay", ...more]) queries.invalidateQueries({ queryKey: [key] });
  };
  return useSave(async (input: T, idempotencyKey) => {
    try {
      return await change(input, idempotencyKey);
    } catch (e) {
      read();
      throw e;
    }
  }, read);
}
