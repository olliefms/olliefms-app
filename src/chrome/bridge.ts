import { errorOf, type Host as ReadHost, answers as readAnswers, type Spent } from "../extensions/bridge.js";
import type { Area, Chrome } from "./chrome.js";
import type { PageLine } from "./page.js";
import type { Answered } from "./search.js";

// What the app and a chrome module's frame say to each other, version 1, over a port only the two of them
// hold. As with a widget, the frame never has the person's sign-in. It names what it wants, and the app does
// it only if it is on this list.

export interface MenuLink {
  path: string;
  label: string;
  /** The outline of its icon, on a square of 24. */
  icon: string;
  /** How many things wait in it. */
  count: number;
  current: boolean;
  /** One of the four that the app's own bar has on a phone. */
  bar: boolean;
}

export interface Told {
  version: 1;
  area: Area;
  phone: boolean;
  app: { name: string };
  /**
   * The person's own apps, from the company's sign-in server. Null when they came in another way, or it sends none.
   * Left out until that is known.
   */
  apps?: { name: string; url: string /** A picture as a data: address. */; icon: string | null }[] | null;
  person: { name: string /** Null for somebody who gets no notifications. */; unread: number | null };
  page: PageLine;
  /** The last group is the person's own: notifications, settings, the account and About. */
  menu: { name: string | null; links: MenuLink[] }[];
  timeZone: string;
  mode: "light" | "dark";
  colors: Record<string, string>;
  radius: number;
  settings: Record<string, unknown>;
}

export interface Host {
  chrome: Pick<Chrome, "links">;
  /** The addresses of the person's own apps, as the server gave them. */
  apps: () => string[];
  /** The reads it lists that this person may do, and how one is done. */
  extension: ReadHost["extension"];
  call: ReadHost["call"];
  spent: Spent;
  searches: Spent;
  /** The person is in the frame, and nothing is open over the page. */
  here: () => boolean;
  /** They have just clicked or typed. */
  acted: () => boolean;
  heard: () => void;
  open: (path: string) => void;
  tab: (id: string) => void;
  press: (id: string) => void;
  link: (url: string) => void;
  signOut: () => void;
  grow: (open: boolean) => void;
  search: (words: string, signal: AbortSignal) => Promise<Answered>;
  now?: () => number;
}

const SEARCHES_A_MINUTE = 60;

/** Answers what a frame sends. Whatever it is, only what is listed here can come of it. */
export function answers(host: Host, send: (message: object) => void): (message: unknown) => Promise<void> {
  const { now = Date.now, searches } = host;
  const widget = readAnswers(
    {
      extension: host.extension,
      call: host.call,
      spent: host.spent,
      heard: () => {},
      height: () => {},
      open: (path) => host.here() && host.open(path),
      now,
    },
    send,
  );
  let searching: AbortController | undefined;
  const search = async (id: string | number, q: string) => {
    const refuse = (code: string, message: string) =>
      send({ type: "answer", id, ok: false, error: { code, message } });
    // Only what was typed last is worth an answer.
    searching?.abort();
    const at = now();
    searches.lately = searches.lately.filter((then) => at - then < 60_000);
    if (searches.lately.length >= SEARCHES_A_MINUTE)
      return refuse("too-many", `At most ${SEARCHES_A_MINUTE} searches a minute`);
    searches.lately.push(at);
    const mine = new AbortController();
    searching = mine;
    try {
      send({ type: "answer", id, ok: true, value: await host.search(q, mine.signal) });
    } catch (e) {
      if (mine.signal.aborted) refuse("replaced", "A later search took its place");
      else send({ type: "answer", id, ok: false, error: errorOf(e) });
    }
  };
  return async (message) => {
    if (typeof message !== "object" || message === null) return;
    const said = message as Record<string, unknown>;
    host.heard();
    const { type, id } = said;
    const named = typeof id === "string" || typeof id === "number";
    if (type === "read" || type === "open") return widget(message);
    if (type === "search" && named && typeof said.q === "string") return search(id, said.q);
    if (type === "grow" && typeof said.open === "boolean") {
      if (!said.open || host.here()) host.grow(said.open);
      // The person has gone elsewhere meanwhile, so it should put away what it was going to show.
      else send({ type: "shrunk" });
      return;
    }
    // The rest does something at once, so it takes a click or a key and not only being there.
    if (!host.here() || !host.acted()) return;
    if (type === "tab" && typeof id === "string") host.tab(id);
    else if (type === "press" && typeof id === "string") host.press(id);
    else if (type === "sign-out") host.signOut();
    else if (type === "link" && typeof said.url === "string" && URL.canParse(said.url)) {
      // Letter for letter: nothing can be added to one, not even on the same site.
      if (host.apps().includes(said.url)) return host.link(said.url);
      const url = new URL(said.url);
      if (host.chrome.links.includes(url.origin) && !url.username && !url.password) host.link(url.href);
    }
  };
}
