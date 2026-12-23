import { OllieApiError } from "@olliefms/sdk";
import { plain } from "../problem.js";
import { saveBlob } from "../ui/download.js";

// The company's archives, downloaded one after another. They can take an hour, so they go on while somebody
// looks at other pages, and end with the sign-in.

export interface Archive {
  /** Tells it from the others: its address on the server. */
  key: string;
  filename: string;
  get: (signal: AbortSignal) => Promise<Response>;
}

export type Progress =
  | { state: "waiting" }
  | { state: "loading"; bytes: number }
  | { state: "saved" }
  | { state: "failed"; why: string };

/** What each one has come to, by its key. Those nobody asked for aren't in it. */
export type Downloads = ReadonlyMap<string, Progress>;

const SHOWN_EVERY_MS = 250;

export function createDownloads(save: (blob: Blob, name: string) => void) {
  let all: Downloads = new Map();
  let queue: Archive[] = [];
  let running: AbortController | undefined;
  /** The last ones asked for didn't all come. */
  let cut = false;
  const listeners = new Set<() => void>();
  const set = (key: string, progress?: Progress) => {
    const next = new Map(all);
    if (progress) next.set(key, progress);
    else next.delete(key);
    all = next;
    for (const listener of listeners) listener();
  };

  /**
   * Puts the next one's bytes together, and a broken one is never saved. Chrome keeps them on its disk: a file of
   * 700 MB took it 350 MB of memory at most.
   */
  const load = async (archive: Archive, signal: AbortSignal) => {
    const answer = await archive.get(signal);
    let bytes = 0;
    let shown = 0;
    const count = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, out) {
        bytes += chunk.byteLength;
        if (Date.now() - shown > SHOWN_EVERY_MS) {
          shown = Date.now();
          if (!signal.aborted) set(archive.key, { state: "loading", bytes });
        }
        out.enqueue(chunk);
      },
    });
    const type = answer.headers.get("content-type") ?? "application/zip";
    return new Response(answer.body?.pipeThrough(count, { signal }), {
      headers: { "content-type": type },
    }).blob();
  };

  const run = async () => {
    const mine = new AbortController();
    running = mine;
    for (let next = queue.shift(); next; next = queue.shift()) {
      set(next.key, { state: "loading", bytes: 0 });
      try {
        const blob = await load(next, mine.signal);
        if (mine.signal.aborted) return;
        save(blob, next.filename);
        set(next.key, { state: "saved" });
      } catch (e) {
        if (mine.signal.aborted) return;
        cut = true;
        // One can be gone, or taken by somebody else's download. Anything else would stop the rest too.
        if (!(e instanceof OllieApiError && (e.status === 404 || e.status === 429))) {
          for (const { key } of queue) set(key);
          queue = [];
        }
        // A stream that breaks off says so in each browser's own words.
        const why = e instanceof TypeError ? "The download was interrupted." : plain(e, "Download failed.");
        set(next.key, { state: "failed", why });
      }
    }
    running = undefined;
    for (const listener of listeners) listener();
  };

  return {
    get: () => all,
    busy: () => running !== undefined,
    cut: () => cut,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start(archives: Archive[]) {
      const asked = archives.filter(({ key }) => !/^(waiting|loading)$/.test(all.get(key)?.state ?? ""));
      queue.push(...asked);
      for (const { key } of asked) set(key, { state: "waiting" });
      if (!running) {
        cut = false;
        void run();
      }
    },
    /** Stops them all. What was saved stays saved, and is still marked so unless it is somebody else's turn. */
    stop(forget = false) {
      cut = !forget && running !== undefined;
      running?.abort();
      running = undefined;
      queue = [];
      all = forget ? new Map() : new Map([...all].filter(([, { state }]) => state === "saved"));
      for (const listener of listeners) listener();
    },
  };
}

export const downloads = createDownloads(saveBlob);
