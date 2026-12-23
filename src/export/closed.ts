import { OllieApiError } from "@olliefms/sdk";
import type { QueryClient } from "@tanstack/react-query";
import type { Me } from "../auth/session.js";

export const isClosed = (e: unknown) => e instanceof OllieApiError && e.code === "company-closed";

/** After a refusal because the company has closed since, reads who is asking again, which then shows that. */
export function noteClosed(queries: QueryClient, e: unknown) {
  if (isClosed(e) && queries.getQueryData<Me>(["me"])?.company?.status !== "closed")
    void queries.invalidateQueries({ queryKey: ["me"] }, { cancelRefetch: false });
}
