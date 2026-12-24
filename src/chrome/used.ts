import { type Chrome, loadChrome } from "./chrome.js";

// The chrome module that this browser uses: the company's own, which the server names, or else the install's. The
// company's can be switched on, off or to another version while the app is open.

export interface Used {
  chrome?: Chrome;
  /** Why its description was not used. */
  problem?: string;
}
let now: Used = {};
let install: string | undefined;
/** The description asked for last. Null before the first, or when the host couldn't be reached. */
let asked: string | undefined | null = null;
const listeners = new Set<() => void>();
export const usedChrome = () => now;
export function onChrome(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The server checks it too. Only what is under /extensions/ is sealed by the app's host. */
const PATH = /^\/extensions\/(?:[a-z0-9][a-z0-9._-]*\/)+[a-z0-9][a-z0-9._-]*\.json$/;

/** Uses the module that the server names for the company: a path on this host, or nothing for the install's. */
export async function wearChrome(path: unknown): Promise<void> {
  const url = typeof path === "string" && PATH.test(path) ? new URL(path, location.origin).href : install;
  if (url === asked) return;
  asked = url;
  const { chrome, problem, unreachable } = await loadChrome(url);
  // Another one was named meanwhile.
  if (asked !== url) return;
  if (unreachable) {
    asked = null; // the next answer tries again
    if (now.chrome) return;
  }
  now = { ...(chrome && { chrome }), ...(problem && { problem }) };
  for (const listener of listeners) listener();
}

/** At the start: with the install's own setting, and what the server said last. */
export function startChrome(url: string | undefined, path: unknown): Promise<void> {
  install = url;
  asked = null;
  return wearChrome(path);
}
