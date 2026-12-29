import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { useSaveAbout } from "../save.js";
import { useCan, useEvery } from "../trips/queries.js";
import type { Statement } from "./carrier.js";
import { BILLING_READS } from "./queries.js";

/** A carrier's statement also pays expenses, or makes them. */
export const READS = [...BILLING_READS, "expenses", "documents", "accounting"];
const one = (id: string) => ["carrierStatements", "one", id];
/** The answer is shown at once, so that the next change starts from it and not from what was read before. */
export function useStatementSave<T, R extends Statement | { saved: Statement }>(
  change: (input: T, idempotencyKey: string) => Promise<R>,
) {
  const queries = useQueryClient();
  return useSaveAbout(READS, async (input: T, idempotencyKey) => {
    const result = await change(input, idempotencyKey);
    const saved: Statement = "saved" in result ? (result.saved as Statement) : result;
    await queries.cancelQueries({ queryKey: one(saved.id) });
    queries.setQueryData(one(saved.id), saved);
    return result;
  });
}

export function useStatement(id: string, fresh = false) {
  const { client } = useInstall().session;
  const allowed = useCan()("carrierStatements.get");
  return useQuery({
    queryKey: one(id),
    enabled: allowed && !!id,
    refetchOnMount: fresh ? "always" : true,
    refetchInterval: useEvery(),
    queryFn: () => client.carrierStatements.get(id),
  });
}
