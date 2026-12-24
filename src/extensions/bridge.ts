import { OllieApiError, type OperationId } from "@olliefms/sdk";
import type { Extension, Place } from "./extensions.js";

// What the app and a frame say to each other, version 1, over a port only the two of them hold. The frame
// never has the person's token: it names a read, and the app does it for them if the install allows it.

export interface Context {
  version: 1;
  place: Place;
  /** The trip or load whose page it is on. */
  record: { kind: "trip" | "load"; id: string } | null;
  timeZone: string;
  mode: "light" | "dark";
  colors: Record<string, string>;
  radius: number;
}

type Call = (operation: OperationId, input: { path?: object; query?: object }) => Promise<unknown>;

export interface Host {
  extension: Pick<Extension, "reads">;
  call: Call;
  /** Its page's height, so that a card is as tall as what is in it. */
  height: (pixels: number) => void;
  /** Goes to one of the app's pages. */
  open: (path: string) => void;
  /** It has begun to talk. */
  heard: () => void;
  /** What it has asked for lately. */
  spent: Spent;
  now?: () => number;
}

/** Kept apart from the page in the frame, which could load itself again to begin anew. */
export interface Spent {
  running: number;
  lately: number[];
}

const AT_ONCE = 6;
const A_MINUTE = 120;
export const TALLEST = 4000;

/** The app's own paths, spelled plainly: another spelling could lead a server to something else.
 * `/open` is where a pressed notification lands, and marks it read. */
const OWN = /^\/(?!extensions\b|themes\b|open\b)([\w-][\w.:~-]*(\/[\w-][\w.:~-]*)*)?(\?[\w.:~&=%+,-]*)?$/;
const plainId = (value: unknown) =>
  typeof value === "number" || (typeof value === "string" && /^[\w-][\w.:-]*$/.test(value));

const plainObject = (value: unknown): object | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value : undefined;

class Refused extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** What a frame is told of something that went wrong. */
export const errorOf = (e: unknown) =>
  e instanceof OllieApiError
    ? { code: e.code ?? "failed", status: e.status, message: e.message }
    : { code: e instanceof Refused ? e.code : "failed", message: e instanceof Error ? e.message : "" };

/** Answers what a frame sends. Whatever it is, only what is listed here can come of it. */
export function answers(host: Host, send: (message: object) => void): (message: unknown) => Promise<void> {
  const { extension, spent, now = Date.now } = host;
  const read = (operation: unknown, input: unknown) => {
    const allowed = extension.reads.find((one) => one === operation);
    if (!allowed) throw new Refused("not-allowed", `"reads" doesn't list ${String(operation)}`);
    const at = now();
    spent.lately = spent.lately.filter((then) => at - then < 60_000);
    if (spent.running >= AT_ONCE || spent.lately.length >= A_MINUTE)
      throw new Refused("too-many", `At most ${AT_ONCE} reads at once and ${A_MINUTE} a minute`);
    spent.lately.push(at);
    const { path, query } = (plainObject(input) ?? {}) as { path?: unknown; query?: unknown };
    const given = { path: plainObject(path), query: plainObject(query) };
    if (!Object.values(given.path ?? {}).every(plainId)) throw new Refused("bad-input", "Not an id");
    return host.call(allowed, {
      ...(given.path ? { path: given.path } : {}),
      ...(given.query ? { query: given.query } : {}),
    });
  };
  return async (message) => {
    const said = plainObject(message) as Record<string, unknown> | undefined;
    if (!said) return;
    host.heard();
    if (said.type === "height" && typeof said.height === "number" && Number.isFinite(said.height))
      host.height(Math.min(TALLEST, Math.max(0, Math.ceil(said.height))));
    else if (said.type === "open" && typeof said.path === "string" && OWN.test(said.path))
      host.open(said.path);
    else if (said.type === "read" && (typeof said.id === "string" || typeof said.id === "number")) {
      const { id } = said;
      try {
        const answer = read(said.operation, said.input);
        spent.running += 1;
        try {
          send({ type: "answer", id, ok: true, value: await answer });
        } finally {
          spent.running -= 1;
        }
      } catch (e) {
        send({ type: "answer", id, ok: false, error: errorOf(e) });
      }
    }
  };
}
