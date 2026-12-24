import { useQuery } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { useBillingSave } from "../billing/queries.js";
import { MINUTE } from "../time.js";
import { useCan } from "../trips/queries.js";

export function useFactors(archived = false, past = false) {
  const { client } = useInstall().session;
  const allowed = useCan(past)("factors.list");
  return useQuery({
    queryKey: ["factoring", "factors", archived],
    enabled: allowed,
    staleTime: MINUTE,
    queryFn: async () => (await client.factors.list(archived ? { archived: "true" } : {})).items,
  });
}
/** A factor's name, for a record that holds its id. */
export function useFactorName(id: string | null | undefined) {
  const all = useFactors(false, !!id).data;
  const name = all?.find((factor) => factor.id === id)?.name;
  // An archived one keeps its invoices, and is read only when it is needed.
  const { client } = useInstall().session;
  const allowed = useCan(true)("factors.get");
  const known = all !== undefined;
  const alone = useQuery({
    queryKey: ["factoring", "factor", id],
    enabled: allowed && !!id && known && !name,
    queryFn: () => client.factors.get(id ?? ""),
  });
  return name ?? alone.data?.name;
}

export function useFactor(id: string, fresh = false) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["factoring", "factor", id],
    refetchOnMount: fresh ? "always" : true,
    queryFn: () => client.factors.get(id),
  });
}

/** Schedules, the newest first, or one factor's. The server gives the newest 200. */
export function useSchedules(factorId?: string) {
  const { client } = useInstall().session;
  const allowed = useCan()("factoringSchedules.list");
  return useQuery({
    queryKey: ["factoring", "schedules", factorId ?? ""],
    enabled: allowed,
    refetchInterval: 5 * MINUTE,
    queryFn: async () => {
      const { items } = await client.factoringSchedules.list(factorId ? { factorId } : {});
      return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
  });
}

export function useSchedule(id: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["factoring", "schedule", id],
    // A factor's own system answers some time after it was sent one.
    refetchInterval: ({ state }) => (state.data?.status === "submitting" ? 5_000 : 5 * MINUTE),
    queryFn: () => client.factoringSchedules.get(id),
  });
}

/** What stands in a factor's ledger against an invoice that came back: until it is undone, it isn't the factor's. */
export function useCameBack(factorId: string | undefined, invoiceId: string) {
  const { client } = useInstall().session;
  const allowed = useCan()("factors.ledger");
  return useQuery({
    queryKey: ["factoring", "came-back", factorId, invoiceId],
    enabled: allowed && !!factorId,
    queryFn: async () => {
      const { items } = await client.factors.ledger(factorId ?? "", { invoiceId });
      const undone = new Set(items.map(({ reversesId }) => reversesId));
      return items.some(
        ({ id, kind, reversesId }) =>
          (kind === "chargeback" || kind === "repurchase") && !reversesId && !undone.has(id),
      );
    },
  });
}

export function useInvoiceFactoring(id: string, factored: boolean, past = false) {
  const { client } = useInstall().session;
  const allowed = useCan(past)("invoices.factoring");
  return useQuery({
    queryKey: ["factoring", "invoice", id],
    enabled: allowed && factored,
    queryFn: () => client.invoices.factoring(id),
  });
}

export const useFactoringSave = useBillingSave;
