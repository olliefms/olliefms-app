import type { OllieClient } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { MINUTE } from "../time.js";
import { useCan, useEvery } from "../trips/queries.js";
import type { Choice } from "./Pick.js";

export function useTrailers(enabled = true) {
  const { client } = useInstall().session;
  const allowed = useCan()("trailers.list");
  return useQuery({
    queryKey: ["trailers"],
    enabled: enabled && allowed,
    staleTime: 5 * MINUTE,
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const trailers = [];
      for await (const trailer of client.trailers.listAll({ limit: 200 }, { signal })) trailers.push(trailer);
      return trailers;
    },
  });
}

/** Everyone who drives for the company now. */
export function useAllDrivers(enabled = true) {
  const { client } = useInstall().session;
  const allowed = useCan()("drivers.list");
  return useQuery({
    queryKey: ["drivers", "all"],
    enabled: enabled && allowed,
    staleTime: 5 * MINUTE,
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const drivers = [];
      for await (const driver of client.drivers.listAll({ limit: 200 }, { signal })) drivers.push(driver);
      return drivers;
    },
  });
}

/** Those who left too: records keep their names. */
export function useEveryDriver() {
  const { client } = useInstall().session;
  const allowed = useCan()("drivers.list");
  return useQuery({
    queryKey: ["drivers", "everyone"],
    enabled: allowed,
    staleTime: 5 * MINUTE,
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const drivers = [];
      for await (const driver of client.drivers.listAll({ limit: 200, archived: "any" }, { signal }))
        drivers.push(driver);
      return drivers;
    },
  });
}

type Kind = "truck" | "trailer" | "driver";

/** Finds trucks, trailers and drivers by part of a name. An id says which kind it is: "truck:…". */
export const findHolders =
  (client: OllieClient, kinds: readonly Kind[]) =>
  async (q: string, signal: AbortSignal): Promise<Choice[]> => {
    const ask = { limit: 10, ...(q ? { q } : {}) };
    const found = await Promise.all(
      kinds.map(async (kind) => {
        if (kind === "driver")
          return (await client.drivers.list(ask, { signal })).items.map((d) => ({
            id: d.id,
            label: d.name,
            kind,
          }));
        const { items } = await (kind === "truck"
          ? client.trucks.list(ask, { signal })
          : client.trailers.list(ask, { signal }));
        const named = kind === "truck" ? "Truck" : "Trailer";
        return items.map((unit) => ({ id: unit.id, label: `${named} ${unit.unitNumber}`, kind }));
      }),
    );
    return found.flat().map(({ id, label, kind }) => ({ id: `${kind}:${id}`, label }));
  };

/** The kind and id a choice stands for. */
export const holderOf = (choice: Choice): { kind: Kind; id: string } => {
  const [kind, id = ""] = choice.id.split(":");
  return { kind: kind as Kind, id };
};
