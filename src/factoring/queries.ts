import { useQuery } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { useBillingSave } from "../billing/queries.js";
import { MINUTE } from "../time.js";
import { useCan } from "../trips/queries.js";

export function useFactors(archived = false) {
  const { client } = useInstall().session;
  const allowed = useCan()("factors.list");
  return useQuery({
    queryKey: ["factoring", "factors", archived],
    enabled: allowed,
    staleTime: MINUTE,
    queryFn: async () => (await client.factors.list(archived ? { archived: "true" } : {})).items,
  });
}
/** A factor's name, for a record that holds its id. */
export function useFactorName(id: string | null | undefined) {
  const name = useFactors().data?.find((factor) => factor.id === id)?.name;
  // An archived one keeps its invoices, and is read only when it is needed.
  const { client } = useInstall().session;
  const allowed = useCan()("factors.get");
  const known = useFactors().data !== undefined;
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

export function useInvoiceFactoring(id: string, factored: boolean) {
  const { client } = useInstall().session;
  const allowed = useCan()("invoices.factoring");
  return useQuery({
    queryKey: ["factoring", "invoice", id],
    enabled: allowed && factored,
    queryFn: () => client.invoices.factoring(id),
  });
}

export const useFactoringSave = useBillingSave;
