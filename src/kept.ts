import type { QueryClient } from "@tanstack/react-query";
import { DAY } from "./time.js";

// What stays in the browser for opening the app with no connection: the open trips, what needs somebody about
// them, and where the trucks were. No money, and nothing about a person but a name on a trip.

const KEPT = [
  "trips/open",
  "trips/one",
  "attention/list/trips",
  "attention/counts",
  "plans",
  "hours",
  "positions",
];
/** Older than this says more wrong than right about a trip. */
const LONGEST = 3 * DAY;
const EVERY = 20_000;

type Row = [key: readonly unknown[], data: unknown, at: number];
interface Copy {
  /** The sign-in it was read under, and the version of the app that knows its shape. */
  owner: string;
  build: string;
  rows: Row[];
}

const wanted = (key: readonly unknown[]) => {
  const path = key.join("/");
  return KEPT.some((kept) => path === kept || path.startsWith(`${kept}/`));
};

/** Does one thing with the store. A browser that has none, or is full, only means that nothing is kept. */
async function store<T>(
  mode: IDBTransactionMode,
  act: (rows: IDBObjectStore) => IDBRequest<T>,
): Promise<T | undefined> {
  if (!globalThis.indexedDB) return undefined;
  try {
    return await new Promise<T>((resolve, reject) => {
      const opening = indexedDB.open("olliefms", 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore("kept");
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const db = opening.result;
        const doing = db.transaction("kept", mode);
        const asked = act(doing.objectStore("kept"));
        doing.oncomplete = () => {
          db.close();
          resolve(asked.result);
        };
        doing.onabort = () => {
          db.close();
          reject(doing.error);
        };
      };
    });
  } catch {
    return undefined;
  }
}

const soon = () => new Promise<undefined>((resolve) => setTimeout(resolve, 1_000));

export const forgetKept = () => Promise.race([store("readwrite", (rows) => rows.clear()), soon()]);

/** What was kept for this sign-in, or nothing after a moment: the app must not wait long for it. */
export async function readKept(owner: string | null, now = Date.now()): Promise<Row[]> {
  const copy = await Promise.race([store<Copy | undefined>("readonly", (rows) => rows.get("copy")), soon()]);
  if (!copy) return [];
  if (copy.owner !== owner) {
    await forgetKept();
    return [];
  }
  return copy.build === __BUILD__ ? copy.rows.filter(([, , at]) => now - at < LONGEST) : [];
}

export function bringBack(queries: QueryClient, rows: Row[]) {
  for (const [key, data, updatedAt] of rows) queries.setQueryData(key, data, { updatedAt });
}

/** Keeps a copy as things are read, for as long as the same sign-in lasts. */
export function keepCopy(queries: QueryClient, signInId: () => string | null): () => void {
  const owner = signInId();
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const write = () => {
    clearTimeout(waiting);
    waiting = undefined;
    const rows = queries
      .getQueryCache()
      .getAll()
      .filter(({ queryKey, state }) => state.data !== undefined && wanted(queryKey))
      .map(({ queryKey, state }): Row => [queryKey, state.data, state.dataUpdatedAt]);
    // Another tab may have signed out, or somebody else in, since.
    if (!owner || !rows.length || signInId() !== owner) return;
    void store("readwrite", (kept) =>
      kept.put({ owner, build: __BUILD__, rows } satisfies Copy, "copy"),
    ).then(() => {
      if (signInId() !== owner) void forgetKept();
    });
  };
  const stop = queries.getQueryCache().subscribe(({ type, query }) => {
    if (type === "updated" && query.state.status === "success" && wanted(query.queryKey))
      waiting ??= setTimeout(write, EVERY);
  });
  // A phone may never come back to a page it put away.
  const away = () => document.visibilityState === "hidden" && waiting !== undefined && write();
  document.addEventListener("visibilitychange", away);
  return () => {
    clearTimeout(waiting);
    stop();
    document.removeEventListener("visibilitychange", away);
  };
}
