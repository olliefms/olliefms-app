import { OllieApiError, OllieAuthError } from "@olliefms/sdk";
import type { QueryClient } from "@tanstack/react-query";
import type { Me } from "../auth/session.js";

export const isClosed = (e: unknown) => e instanceof OllieApiError && e.code === "company-closed";

/** After a refusal because the company has closed or was suspended since, reads who is asking again, which then shows that. */
export function noteClosed(queries: QueryClient, e: unknown) {
  if ((isClosed(e) || isSuspended(e)) && queries.getQueryData<Me>(["me"])?.company?.status !== "closed")
    void queries.invalidateQueries({ queryKey: ["me"] }, { cancelRefetch: false });
}

const typeOf = (body: unknown) => (body as { type?: unknown } | null | undefined)?.type;
/** An answer from a server that has suspended the whole company, which refuses every request, sign-ins too. */
export const saysSuspended = (body: unknown) => /\btenant-suspended$/.test(String(typeOf(body) ?? ""));
/** The same as an error, from a call or from renewing the sign-in before one. */
export const isSuspended = (e: unknown) =>
  (e instanceof OllieApiError && e.code === "tenant-suspended") ||
  (e instanceof OllieAuthError && saysSuspended(e.body));
