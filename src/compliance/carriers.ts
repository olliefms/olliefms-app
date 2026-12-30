import type { OllieClient, Result } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { none } from "../pay/queries.js";
import type { Tone } from "../trips/model.js";
import { useCan } from "../trips/queries.js";
import type { Choice } from "../ui/Pick.js";
import { useEvery } from "./queries.js";

/** The company's trucks under another carrier's authority, whose papers count for them meanwhile. */
export type Lease = Result<"leases.get">;
export type LeaseTruck = Lease["trucks"][number];
export type Carrier = Lease["carrier"];

export const LEASE_STATUS: Record<Lease["status"], string> = {
  upcoming: "Starts later",
  active: "Active",
  ending: "Ending soon",
  ended: "Ended",
  archived: "Archived",
};
export const leaseTone = ({ status }: Pick<Lease, "status">): Tone =>
  status === "ending" ? "watch" : "quiet";

/** Whether it holds now or is to come. */
export const isLive = ({ status }: Pick<Lease, "status">): boolean =>
  status === "active" || status === "ending" || status === "upcoming";

/** The trucks on it now or later: those taken off stay on record. */
export const trucksOn = ({ trucks }: Pick<Lease, "trucks">, today: string): LeaseTruck[] =>
  trucks.filter(({ removedOn }) => !removedOn || removedOn > today);

export const addressSays = (
  at: { line1: string; line2: string | null; city: string; state: string; postalCode: string | null } | null,
): string =>
  at
    ? [at.line1, at.line2, at.city, [at.state, at.postalCode].filter(Boolean).join(" ")]
        .filter(Boolean)
        .join(", ")
    : "";

/** The carriers of these leases, each once, by name. */
export const carriersOf = (leases: Lease[]): Carrier[] =>
  [...new Map(leases.map(({ carrier }) => [carrier.id, carrier])).values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );

/** Every lease, or null where the server is older than leases. */
export function useLeases(archived: "false" | "true" = "false") {
  const { client } = useInstall().session;
  const allowed = useCan()("leases.list");
  return useQuery({
    queryKey: ["compliance", "leases", archived],
    enabled: allowed,
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const leases: Lease[] = [];
      let cursor: string | undefined;
      do {
        const page = await client.leases
          .list({ archived, limit: 200, ...(cursor ? { cursor } : {}) }, { signal })
          .catch(none);
        if (!page) return null;
        leases.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return leases;
    },
  });
}

export function useLease(id: string, fresh = false) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["compliance", "lease", id],
    refetchInterval: useEvery(),
    refetchOnMount: fresh ? "always" : true,
    queryFn: () => client.leases.get(id),
  });
}

/** Whether there is anything about leases to show: none on an older server, or where nobody has one. */
export const useLeased = (): boolean => !!useLeases().data?.length;

/** The carriers the company leases trucks to. */
export const findCarriers =
  (client: OllieClient) =>
  async (q: string, signal: AbortSignal): Promise<Choice[]> =>
    carriersOf((await client.leases.list({ limit: 200 }, { signal })).items)
      .filter(({ name }) => name.toLowerCase().includes(q.toLowerCase()))
      .map(({ id, name }) => ({ id: `carrier:${id}`, label: name }));
