import type { OllieClient } from "@olliefms/sdk";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { useSave } from "../save.js";
import { MINUTE } from "../time.js";
import { useCan, useEvery } from "../trips/queries.js";
import { usePages } from "../ui/Pages.js";
import type { Kind, Thing, Trailer } from "./model.js";

export const mayRead = { truck: "trucks.list", trailer: "trailers.list", driver: "drivers.list" } as const;
export const mayWrite = {
  truck: "trucks.update",
  trailer: "trailers.update",
  driver: "drivers.update",
} as const;
export const mayAdd = {
  truck: "trucks.create",
  trailer: "trailers.create",
  driver: "drivers.create",
} as const;

export const readOne = (client: OllieClient, kind: Kind, id: string): Promise<Thing> =>
  client[`${kind}s`].get(id);

/** One truck, trailer or driver. `fresh` reads it even if it was read a moment ago. */
export function useThing(kind: Kind, id: string, fresh = false) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: kind === "driver" ? ["drivers", id] : [`${kind}s`, "one", id],
    refetchOnMount: fresh ? "always" : true,
    refetchInterval: useEvery(),
    queryFn: () => readOne(client, kind, id),
  });
}

const UNITS = ["unitNumber", "inspectionDueOn", "registrationExpiresOn"];
const SORTS: Record<Kind, string[]> = {
  truck: UNITS,
  trailer: UNITS,
  driver: ["name", "licenseExpiresOn", "medicalCardExpiresOn"],
};
/** Every one there is, a page at a time. */
export function useThings(kind: Kind, asked: { q: string; archived: boolean; fleetId: string }) {
  const { client } = useInstall().session;
  const { q, archived, fleetId } = asked;
  return usePages<Thing>({
    queryKey: [`${kind}s`, "list", archived, q, fleetId],
    sorts: SORTS[kind],
    usual: SORTS[kind][0],
    read: (paging, options) =>
      client[`${kind}s`].list(
        {
          archived: archived ? "true" : "false",
          ...(q ? { q } : {}),
          ...(fleetId ? { fleetId } : {}),
          ...paging,
        },
        options,
      ),
  });
}

/** Where drivers and equipment can be based, the ones no longer used among them. */
export function useTerminals() {
  const { client } = useInstall().session;
  const allowed = useCan()("terminals.list");
  return useQuery({
    queryKey: ["terminals"],
    enabled: allowed,
    staleTime: 5 * MINUTE,
    queryFn: async ({ signal }) => {
      const terminals = [];
      for await (const terminal of client.terminals.listAll({ archived: "any", limit: 200 }, { signal }))
        terminals.push(terminal);
      return terminals;
    },
  });
}

/** What these places are called, by id. */
export function usePlaceNames(facilities: (string | null)[]): Map<string, string> {
  const { client } = useInstall().session;
  const allowed = useCan()("facilities.get");
  const ids = [...new Set(facilities.filter((id) => id !== null))];
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: ["facilities", id],
      enabled: allowed,
      staleTime: 60 * MINUTE,
      queryFn: () => client.facilities.get(id),
    })),
    combine: namesOf,
  });
}
/** Where these trailers were left, by the trailer's id. An older server gives only the place's id. */
export function useDropped(trailers: Trailer[]): Map<string, string> {
  const unnamed = usePlaceNames(
    trailers.map((trailer) => (trailer.droppedFacility === undefined ? trailer.droppedFacilityId : null)),
  );
  return new Map(
    trailers.flatMap(({ id, droppedFacility: at, droppedFacilityId }) => {
      const place = at ? `${at.name}, ${at.city}, ${at.state}` : unnamed.get(droppedFacilityId ?? "");
      return place ? [[id, place]] : [];
    }),
  );
}
const namesOf = (
  queries: { data?: { id: string; name: string; address: { city: string; state: string } } }[],
) =>
  new Map(
    queries.flatMap(({ data }) =>
      data ? [[data.id, `${data.name}, ${data.address.city}, ${data.address.state}`]] : [],
    ),
  );

/** One change to the fleet, and what to read again after it. */
export function useFleetSave<T, R>(change: (input: T, idempotencyKey: string) => Promise<R>) {
  const queries = useQueryClient();
  // Trips name their truck, trailers and drivers.
  const read = () => {
    for (const key of [
      "trucks",
      "trailers",
      "drivers",
      "fleets",
      "trips",
      "attention",
      "compliance",
      "permit-book",
      // A fleet can name the plan that pays its drivers.
      "pay",
      "settlements",
    ])
      queries.invalidateQueries({ queryKey: [key] });
  };
  return useSave(async (input: T, idempotencyKey) => {
    try {
      return await change(input, idempotencyKey);
    } catch (e) {
      // Refused, it was most likely asked for by what was read a while ago. Asked again, it goes by what is so.
      read();
      throw e;
    }
  }, read);
}
