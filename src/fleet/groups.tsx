import { OllieApiError, type Result } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { MINUTE } from "../time.js";
import { useCan } from "../trips/queries.js";
import type { Driver, Trailer, Truck } from "./model.js";

/** A group of drivers, trucks and trailers that run together, apart from the terminal they are based at. */
export type FleetGroup = Result<"fleets.get">;

/** The company's fleets by name, the archived ones among them. Null on a server from before them. */
export function useFleets() {
  const { client } = useInstall().session;
  const allowed = useCan()("fleets.list");
  return useQuery({
    queryKey: ["fleets"],
    enabled: allowed,
    staleTime: 5 * MINUTE,
    queryFn: async ({ signal }) => {
      const fleets: FleetGroup[] = [];
      try {
        for await (const fleet of client.fleets.listAll({ archived: "any", limit: 200 }, { signal }))
          fleets.push(fleet);
      } catch (e) {
        if (e instanceof OllieApiError && e.status === 404) return null;
        throw e;
      }
      return fleets.sort((a, b) => a.name.localeCompare(b.name));
    },
  });
}

/** What a truck's, trailer's or driver's fleet is called. */
export function useFleetName(): (thing: Truck | Trailer | Driver) => string {
  const { data } = useFleets();
  // A server from before fleets says nothing of one.
  return ({ fleetId }) => (fleetId && data?.find(({ id }) => id === fleetId)?.name) || "";
}

/** Narrows a list to one fleet, where the company has any. */
export function FleetFilter({ value, set }: { value: string; set: (id: string) => void }) {
  const { data } = useFleets();
  const open = data?.filter(({ id, archived }) => !archived || id === value) ?? [];
  if (!open.length && !value) return null;
  return (
    <label className="field">
      Fleet
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">Any</option>
        {value && !open.some(({ id }) => id === value) && <option value={value}>Selected</option>}
        {open.map(({ id, name, archived }) => (
          <option key={id} value={id}>
            {name}
            {archived && ", archived"}
          </option>
        ))}
      </select>
    </label>
  );
}
