import { OllieApiError } from "@olliefms/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useInstall } from "../app.js";
import { going, type Run, type State } from "./model.js";

export const KEY = "v2-import";

/** What was sent and tried so far. A program can do both meanwhile, and nothing tells of it. */
export function useImport(enabled = true) {
  const { client } = useInstall().session;
  const queries = useQueryClient();
  const query = useQuery({
    queryKey: [KEY, "state"],
    enabled,
    staleTime: 0,
    queryFn: ({ signal }): Promise<State> => client.v2Import.get({ signal }),
    refetchInterval: ({ state: { data } }) => (data?.runs.some(going) ? 2000 : 10_000),
  });
  // Every page has something new to show once an import is through.
  const last = lastImport(query.data);
  const seen = useRef<string | null>(undefined);
  useEffect(() => {
    if (last === undefined) return;
    if (seen.current !== undefined && seen.current !== last)
      void queries.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== KEY });
    seen.current = last;
  }, [last, queries]);
  return query;
}
const lastImport = (state: State | undefined) =>
  state && (state.runs.find(({ kind, status }) => kind === "import" && status === "succeeded")?.id ?? null);

export function useRun(id: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: [KEY, "run", id],
    staleTime: 0,
    queryFn: ({ signal }): Promise<Run | null> =>
      client.v2Import.getRun(id, { signal }).catch((e: unknown) => {
        if (e instanceof OllieApiError && [400, 404].includes(e.status)) return null;
        throw e;
      }),
    refetchInterval: ({ state: { data } }) => (data && going(data) ? 2000 : false),
  });
}

/** Never changes once it is there. */
export function useReport(id: string | undefined) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: [KEY, "report", id],
    enabled: !!id,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: ({ signal }) => client.v2Import.getReport(id ?? "", { signal }),
  });
}
