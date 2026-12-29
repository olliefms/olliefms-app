import { useQuery } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { useSaveAbout } from "../save.js";
import { useCan, useEvery } from "../trips/queries.js";
import { BILLING_READS } from "./queries.js";

/** A carrier's statement also pays expenses, or makes them. */
export const READS = [...BILLING_READS, "expenses", "documents", "accounting"];
export const useStatementSave = <T, R>(change: (input: T, idempotencyKey: string) => Promise<R>) =>
  useSaveAbout(READS, change);

export function useStatement(id: string, fresh = false) {
  const { client } = useInstall().session;
  const allowed = useCan()("carrierStatements.get");
  return useQuery({
    queryKey: ["carrierStatements", "one", id],
    enabled: allowed && !!id,
    refetchOnMount: fresh ? "always" : true,
    refetchInterval: useEvery(),
    queryFn: () => client.carrierStatements.get(id),
  });
}
