import { OllieApiError, OllieAuthError } from "@olliefms/sdk";
import type { QueryClient } from "@tanstack/react-query";
import type { Me } from "../auth/session.js";

/** In place of who is signed in: the server refuses everything for this company until whoever runs it lifts that. */
export const SUSPENDED = "suspended";

export const isClosed = (e: unknown) => e instanceof OllieApiError && e.code === "company-closed";

/** An answer from a server that has suspended the whole company, which refuses every request, sign-ins too. */
export const saysSuspended = (body: unknown) =>
  /\btenant-suspended$/.test(String((body as { type?: unknown } | null | undefined)?.type ?? ""));

export const isSuspended = (e: unknown) => e instanceof OllieApiError && e.code === "tenant-suspended";
/** Renewing the sign-in was refused, which can be for the same reason: the error doesn't always say. */
export const renewalRefused = (e: unknown) => e instanceof OllieAuthError && !e.signedOut && e.status === 403;

/**
 * After a refusal because the company has closed or was suspended since, reads who is asking again, which then
 * shows that. Only once: what is refused while it shows changes nothing.
 */
export function noteClosed(queries: QueryClient, e: unknown) {
  if (!isClosed(e) && !isSuspended(e) && !renewalRefused(e)) return;
  const me = queries.getQueryData<Me | typeof SUSPENDED>(["me"]);
  if (me !== SUSPENDED && me?.company?.status !== "closed")
    void queries.invalidateQueries({ queryKey: ["me"] }, { cancelRefetch: false });
}
