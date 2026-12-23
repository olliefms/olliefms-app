import type { Result } from "@olliefms/sdk";
import type { QueryClient } from "@tanstack/react-query";
import { DAY } from "./time.js";

// What stays in the browser for opening the app with no connection: the open trips with their plans, what needs
// somebody about them, where the trucks were, and
// what a driver has to show at an inspection. A stop has the phone numbers a driver needs with no signal.
// Tips about a stop are kept as a driver reads them, without who wrote or reported them. No money, and no list of
// what drivers have left to drive.

const KEPT = [
  "trips/open",
  "trips/one",
  "trips/origin",
  "attention/list/trips",
  "attention/counts",
  "trip-changes",
  "plans",
  "tips/trip",
  "positions",
  "permit-book",
];
/** Older than this says more wrong than right about a trip. */
const LONGEST = 3 * DAY;
/** The latest read this many are kept, so that looking at trip after trip doesn't fill the browser. */
const MOST = 300;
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

type Tips = Result<"trips.tips">["items"];
/** What is kept of something read. */
export function keepable(key: readonly unknown[], data: unknown): unknown {
  if (key[0] !== "tips") return data;
  return (data as Tips).map((place) => ({
    ...place,
    tips: place.tips.map(
      ({ votes, createdBy, driverId, onBehalfOf, checkedBy, hidden, tripId, ...tip }) => tip,
    ),
  }));
}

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

/** What was kept with what was read since: the newer of each, without what is too old. */
export function merged(kept: Row[], read: Row[], now = Date.now()): Row[] {
  const by = new Map<string, Row>();
  for (const row of [...kept, ...read]) {
    const key = JSON.stringify(row[0]);
    const other = by.get(key);
    if (now - row[2] < LONGEST && (!other || other[2] <= row[2])) by.set(key, row);
  }
  return [...by.values()].sort((a, b) => b[2] - a[2]).slice(0, MOST);
}

export function bringBack(queries: QueryClient, rows: Row[]) {
  // With no connection what is thrown away can't be read again, so it stays while another page is open.
  for (const kept of KEPT) queries.setQueryDefaults(kept.split("/"), { gcTime: LONGEST });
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
      .map(({ queryKey, state }): Row => [queryKey, keepable(queryKey, state.data), state.dataUpdatedAt]);
    // Another tab may have signed out, or somebody else in, since.
    if (!owner || !rows.length || signInId() !== owner) return;
    // Another tab keeps what it read in the same copy, so this one adds to it.
    void store<Copy | undefined>("readwrite", (kept) => {
      const asked: IDBRequest<Copy | undefined> = kept.get("copy");
      asked.onsuccess = () => {
        const was = asked.result;
        const same = was?.owner === owner && was.build === __BUILD__;
        kept.put(
          { owner, build: __BUILD__, rows: merged(same ? was.rows : [], rows) } satisfies Copy,
          "copy",
        );
      };
      return asked;
    }).then(() => {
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
