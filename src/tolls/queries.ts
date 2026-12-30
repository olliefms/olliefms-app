import { OllieApiError } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { useSaveAbout } from "../save.js";
import { MINUTE } from "../time.js";
import { useCan, useEvery } from "../trips/queries.js";

/** A server from before it had tolls says it knows nothing of them. */
export const orNone = (e: unknown): null => {
  if (e instanceof OllieApiError && e.status === 404) return null;
  throw e;
};

/** The toll companies' accounts. Null on a server from before it had tolls. */
export function useAccounts() {
  const { client } = useInstall().session;
  const allowed = useCan()("tolls.listAccounts");
  return useQuery({
    queryKey: ["tolls", "accounts"],
    enabled: allowed,
    staleTime: MINUTE,
    refetchInterval: useEvery(),
    queryFn: ({ signal }) =>
      client.tolls
        .listAccounts({ signal })
        .then(({ items }) => items.sort((a, b) => a.name.localeCompare(b.name)))
        .catch(orNone),
  });
}

/** Every transponder of an account, or every one that was ever in a truck or trailer. */
export function useTags(of: { accountId?: string; truckId?: string; trailerId?: string }, enabled = true) {
  const { client } = useInstall().session;
  const allowed = useCan()("tolls.listTags");
  return useQuery({
    queryKey: ["tolls", "tags", of],
    enabled: enabled && allowed,
    staleTime: MINUTE,
    queryFn: async ({ signal }) => {
      try {
        const tags = [];
        for await (const tag of client.tolls.listTagsAll({ ...of, limit: 200 }, { signal })) tags.push(tag);
        return tags;
      } catch (e) {
        return orNone(e);
      }
    },
  });
}

/** What counts tolls, or is counted by them. */
export const READS = ["tolls", "expenses"];
export const useTollSave = <T, R>(change: (input: T, idempotencyKey: string) => Promise<R>) =>
  useSaveAbout(READS, change);
