import { OllieApiError, type OllieClient, reach } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useInstall, useMe } from "../app.js";
import type { Driver } from "../fleet/model.js";
import { useSaveAbout } from "../save.js";
import { useCan, useEvery } from "../trips/queries.js";
import type { Adjustment, Statement } from "./model.js";
import type { Away } from "./perDiem.js";
import type { PayPlan } from "./plans.js";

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

/** A server from before per diem has no such page. */
export const none = (e: unknown): null => {
  if (e instanceof OllieApiError && e.status === 404) return null;
  throw e;
};

export type Level = { kind: "company" | "plan" | "terminal" | "driver"; id: string };
export const COMPANY: Level = { kind: "company", id: "" };
const READS = {
  company: "settings.perDiem.get",
  plan: "payPlans.perDiem.get",
  terminal: "terminals.perDiem.get",
  driver: "drivers.perDiem.get",
} as const;
export const readTerms = (client: OllieClient, { kind, id }: Level) =>
  kind === "company"
    ? client.settings.perDiem.get()
    : kind === "plan"
      ? client.payPlans.perDiem.get(id)
      : kind === "terminal"
        ? client.terminals.perDiem.get(id)
        : client.drivers.perDiem.get(id);

/** The per diem terms of the company, a pay plan, a terminal or a driver; null where the server has none to give. */
export function usePerDiem(level: Level | undefined) {
  const { client } = useInstall().session;
  const may = useCan();
  return useQuery({
    queryKey: ["pay", "perDiem", level?.kind, level?.id],
    enabled: !!level && may(READS[level.kind]),
    queryFn: () => (level ? readTerms(client, level).catch(none) : null),
  });
}

/** Terminals have no minimum of their own. */
export type MinimumLevel = Level & { kind: "company" | "plan" | "driver" };
const MINIMUM_READS = {
  company: "settings.minimumPay.get",
  plan: "payPlans.minimumPay.get",
  driver: "drivers.minimumPay.get",
} as const;
export const readMinimum = (client: OllieClient, { kind, id }: MinimumLevel) =>
  kind === "company"
    ? client.settings.minimumPay.get()
    : kind === "plan"
      ? client.payPlans.minimumPay.get(id)
      : client.drivers.minimumPay.get(id);
/** The minimum of the company, a pay plan or a driver; null where the server has none to give. */
export function useMinimum(level: MinimumLevel, wanted = true) {
  const { client } = useInstall().session;
  const may = useCan();
  return useQuery({
    queryKey: ["pay", "minimum", level.kind, level.id],
    enabled: wanted && may(MINIMUM_READS[level.kind]),
    queryFn: () => readMinimum(client, level).catch(none),
  });
}

/**
 * The company's pay plans, archived ones too. None while it still pays by terminal; null on a server from before
 * them.
 */
export function usePayPlans() {
  const { client } = useInstall().session;
  const allowed = useCan()("payPlans.list");
  return useQuery({
    queryKey: ["pay", "plans", "list"],
    enabled: allowed,
    queryFn: async ({ signal }) => {
      const plans: PayPlan[] = [];
      try {
        for await (const plan of client.payPlans.listAll({ archived: "any", limit: 200 }, { signal }))
          plans.push(plan);
      } catch (e) {
        return none(e);
      }
      return plans;
    },
  });
}
/** Whether plans or terminals say how drivers are paid; neither while that can't be read. */
export function usePaidBy() {
  const { data, isLoading } = usePayPlans();
  const by = data === undefined ? undefined : data?.length ? ("plans" as const) : ("terminals" as const);
  return { by, isLoading };
}
/** How a driver is paid, with the plan that says so; null on a server from before pay plans. */
export function useDriverPay(driverId: string, wanted = true) {
  const { client } = useInstall().session;
  const allowed = useCan()("drivers.pay");
  return useQuery({
    queryKey: ["pay", "plans", "of", driverId],
    enabled: allowed && wanted && !!driverId,
    queryFn: () => client.drivers.pay(driverId).catch(none),
  });
}

/** The company's bonus programs; null on a server from before bonuses. */
export function useBonusPrograms() {
  const { client } = useInstall().session;
  const allowed = useCan()("bonusPrograms.list");
  return useQuery({
    queryKey: ["pay", "bonuses", "programs"],
    enabled: allowed,
    refetchInterval: useEvery(),
    queryFn: async () => {
      const page = await client.bonusPrograms.list().catch(none);
      return page?.items ?? null;
    },
  });
}
/** What waits for the office: bonuses worked out, those that lack something, and those a record changed. */
export function useBonusReview() {
  const { client } = useInstall().session;
  const allowed = useCan()("bonusAwards.review");
  return useQuery({
    queryKey: ["pay", "bonuses", "review"],
    enabled: allowed,
    refetchInterval: useEvery(),
    queryFn: async () => {
      const page = await client.bonusAwards.review().catch(none);
      return page?.items ?? null;
    },
  });
}
/** Where a driver stands in every program they are in; null on a server from before bonuses. */
export function useDriverBonuses(driverId: string) {
  const { client } = useInstall().session;
  const allowed = useCan()("drivers.bonuses");
  return useQuery({
    queryKey: ["pay", "bonuses", "driver", driverId],
    enabled: allowed && !!driverId,
    refetchInterval: useEvery(),
    queryFn: () => client.drivers.bonuses(driverId).catch(none),
  });
}

/** A driver's days away between two days, both in it; null where the server doesn't count them. */
export function useDaysAway(driverId: string, from: string, to: string, enabled = true) {
  const { client } = useInstall().session;
  const allowed = useCan()("drivers.daysAway.list");
  return useQuery({
    queryKey: ["pay", "daysAway", driverId, from, to],
    enabled: allowed && enabled && !!driverId,
    refetchInterval: useEvery(),
    queryFn: async (): Promise<Away | null> =>
      (await client.drivers.daysAway.list(driverId, { from, to }).catch(none)) ?? null,
  });
}

type Payee = { id: string; name: string } & Partial<Pick<Driver, "payPlanId" | "fleetId">>;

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
      const drivers: Payee[] = [];
      for await (const { id, name, archived, payPlanId, fleetId } of client.drivers.listAll(
        { archived: "any", limit: 200 },
        { signal },
      ))
        drivers.push({ id, name: archived ? `${name} (archived)` : name, payPlanId, fleetId });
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
      return [...names].map(([id, name]): Payee => ({ id, name }));
    },
  });
  const query = may("drivers.list") ? all : named;
  const { data } = query;
  const payees = useMemo(
    () => [...(data ?? [])].sort((a: Payee, b: Payee) => a.name.localeCompare(b.name, "en")),
    [data],
  );
  return { query, payees, everybody: may("drivers.list") };
}

/** What to read again after a change about pay. */
export const PAY = ["settlements", "pay", "attention"];
export const usePaySave = <T, R>(
  change: (input: T, idempotencyKey: string) => Promise<R>,
  more: string[] = [],
) => useSaveAbout([...PAY, ...more], change);
