import { type QueryKey, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { tooSlow } from "../problem.js";
import { MINUTE } from "../time.js";
import { Glyph } from "./Glyph.js";
import { Reading } from "./Reading.js";
import { say } from "./Said.js";

const SIZE = 50;

/** What a list is asked for: so many, after what another answer ended with. Its order and offset go along untyped. */
export interface Paging {
  limit: number;
  cursor?: string;
}
interface Answer<T> {
  items: T[];
  nextCursor: string | null;
  /** Only when it was asked for, and by a server that can count. */
  total?: number;
  /** The order it is in, repeated by a server that sorts. One that can't leaves it out. */
  sort?: string;
}
type Read<T> = (paging: Paging, options: { signal: AbortSignal }) => Promise<Answer<T>>;

const lastOf = (total: number, size: number) => Math.max(1, Math.ceil(total / size));

/**
 * One page of a list, and which one it is: a list can end before the page that was asked for. A server that
 * counts can skip to it. One that doesn't leaves out the total and overlooks the offset, so its answer is the
 * first page, and the way goes on from there.
 */
export async function readPage<T>(
  read: Read<T>,
  page: number,
  limit: number,
  signal: AbortSignal,
  /** The page before, if it is at hand: where the server doesn't count, this one starts after it. */
  before?: Answer<T> & { at: number },
  sort = "",
  /** Whether counting this list is worth a try, and what is done when it took too long. */
  count = { can: true, stop: () => {} },
) {
  const by: object = sort ? { sort } : {};
  if (before?.nextCursor && before.total === undefined && before.at === page - 1) {
    const answer = await read({ limit, cursor: before.nextCursor, ...by } as Paging, { signal });
    // With nothing after it any more, the page before is the last.
    if (answer.items.length || answer.nextCursor) return { ...answer, at: page };
  }
  const skipTo = (to: number, counted: boolean) =>
    read(
      {
        limit,
        ...by,
        ...(counted ? { total: "true" } : {}),
        ...(to > 1 ? { offset: (to - 1) * limit } : {}),
      } as Paging,
      { signal },
    );
  /** Without the count a long list may still be read in time. A server that stops one knows the offset. */
  const uncounted = async () => {
    const answer = await skipTo(page, false);
    if (page === 1 || answer.items.length || answer.nextCursor) return { ...answer, at: page };
    // Past its end, and nothing says where that is.
    return { ...(await skipTo(1, false)), at: 1 };
  };
  if (!count.can) return uncounted();
  let answer: Answer<T>;
  try {
    answer = await skipTo(page, true);
  } catch (e) {
    if (!tooSlow(e)) throw e;
    count.stop();
    return uncounted();
  }
  let at = 1;
  if (answer.total === undefined)
    for (; at < page && answer.nextCursor; at += 1)
      answer = await read({ limit, cursor: answer.nextCursor, ...by } as Paging, { signal });
  else {
    at = Math.min(page, lastOf(answer.total, limit));
    if (at < page) answer = { ...(await skipTo(at, false)), total: answer.total };
  }
  // The last page can have lost its records. One in the middle can be empty and still lead on.
  if (at > 1 && !answer.items.length && !answer.nextCursor && at === page) at -= 1;
  return { ...answer, at };
}

/** The pages to choose from: the first, the last, and those beside the one that is open. */
export function pagesNear(page: number, last: number): (number | "gap")[] {
  const near = [1, page - 1, page, page + 1, last].filter((one) => one >= 1 && one <= last);
  return [...new Set(near)].flatMap((one, i, all) => {
    const before = all[i - 1] ?? 0;
    // A gap of one page is that page.
    return one - before === 2 ? [one - 1, one] : one - before > 2 ? ["gap" as const, one] : [one];
  });
}

/** The page that is open: in the address, or for a card among others only as long as it is shown. */
function usePage(of: string, local: boolean) {
  const [params, setParams] = useSearchParams();
  const [kept, setKept] = useState({ of, page: 1 });
  const asked = Number(params.get("page"));
  if (local) return [kept.of === of ? kept.page : 1, (page: number) => setKept({ of, page })] as const;
  const open = (page: number) =>
    setParams(
      (was) => {
        if (page > 1) was.set("page", String(page));
        else was.delete("page");
        return was;
      },
      { replace: true },
    );
  return [Number.isSafeInteger(asked) && asked > 1 && asked < 100_000 ? asked : 1, open] as const;
}

/** The order a list is in, for the headings that change it. */
export interface Sorting {
  /** A field's name, with - in front from the last to the first; empty for the server's own order. */
  by: string;
  /** The fields this person can sort by. */
  fields: readonly string[];
  /** The order until somebody picks another. */
  usual: string;
  /** Empty goes back to the usual order. */
  set: (by: string) => void;
}
/** What pressing a heading asks for: up, then down, then the usual order again. */
export function pressed({ by, usual }: Pick<Sorting, "by" | "usual">, field: string) {
  if (by === field) return `-${field}`;
  if (by !== `-${field}`) return field;
  // Where down is the usual order, going back to it would do nothing.
  return usual === by ? field : "";
}

/** The order asked for: in the address, or of a card among others only as long as it is shown. */
function useSort(sorts: readonly string[], local: boolean) {
  const [params, setParams] = useSearchParams();
  const [kept, setKept] = useState("");
  const asked = local ? kept : (params.get("sort") ?? "");
  const set = (by: string) =>
    local
      ? setKept(by)
      : setParams(
          (was) => {
            was.delete("page");
            // The older way to say it, which this one replaces.
            was.delete("order");
            if (by) was.set("sort", by);
            else was.delete("sort");
            return was;
          },
          { replace: true },
        );
  return [sorts.includes(asked.replace(/^-/, "")) ? asked : "", set] as const;
}

export interface List {
  page: number;
  open: (page: number) => void;
  size: number;
  /** How many are on this page. */
  count: number;
  total?: number | undefined;
  next: boolean;
  /** The last page is still shown while this one is read. */
  turning: boolean;
  /** Only where the server can sort this list. */
  sorting?: Sorting | undefined;
}

/** A list that the server gives page by page. */
export function usePages<T>(props: {
  queryKey: QueryKey;
  read: Read<T>;
  size?: number;
  /** For a card on a page of its own things: the address says nothing about it. */
  local?: boolean;
  enabled?: boolean;
  /** The fields the server sorts this list by. */
  sorts?: readonly string[];
  /** The order it is in until somebody picks another. */
  usual?: string;
  refetchInterval?: number | ((rows: T[]) => number | false);
}) {
  const { read, size = SIZE, local = false, enabled = true, refetchInterval = false } = props;
  const { sorts = [], usual = "" } = props;
  const [asked, setSort] = useSort(sorts, local);
  const sort = asked || usual;
  const queryKey = sorts.length ? [...props.queryKey, sort] : props.queryKey;
  const of = JSON.stringify(queryKey);
  const mine = JSON.stringify(props.queryKey);
  const [page, open] = usePage(of, local);
  const queries = useQueryClient();
  // Kept for every page and order of this list, until the cache forgets it some minutes later.
  const uncounted = ["too long to count", mine];
  const query = useQuery<Answer<T> & { at: number }>({
    queryKey: [...queryKey, page],
    enabled,
    // What was kept for this page can be another one's, from when the list was shorter.
    staleTime: ({ state }) => (state.data && state.data.at !== page ? 0 : MINUTE / 2),
    queryFn: ({ signal }) =>
      readPage(read, page, size, signal, queries.getQueryData([...queryKey, page - 1]), sort, {
        can: !queries.getQueryData(uncounted),
        stop: () => queries.setQueryData(uncounted, true),
      }),
    // What is too much to read isn't asked for again until a person does.
    refetchOnWindowFocus: ({ state }) => state.data !== undefined || !tooSlow(state.error),
    refetchInterval: ({ state }) =>
      state.data === undefined && tooSlow(state.error)
        ? false
        : typeof refetchInterval === "function"
          ? refetchInterval(state.data?.items ?? [])
          : refetchInterval,
    // Another record's list is never shown in place of this one's.
    placeholderData: (was, before) =>
      !local || JSON.stringify(before?.queryKey.slice(0, props.queryKey.length)) === mine ? was : undefined,
  });
  const { data, isFetching, isPlaceholderData } = query;
  // The headings go with a list that can't be read, so the order that was too much goes back by itself. A list
  // that is on screen stays as it is.
  const undo = asked !== "" && data === undefined && tooSlow(query.error);
  useEffect(() => {
    if (!undo) return;
    setSort("");
    say("Too many records to sort that way.", true);
  });
  const rows = data?.items ?? [];
  const total = data?.total;
  // The records of the last page can go while it is open, or the address can name one there never was.
  const at = data && !isPlaceholderData ? data.at : page;
  useEffect(() => {
    if (at !== page && !isFetching) open(at);
  });
  const turning = isPlaceholderData || at !== page || (!data && isFetching);
  const next = total === undefined ? !!data?.nextCursor : page * size < total;
  // Only an answer to a sorted question says whether the server sorts. A list usually in no order of these asks
  // one of its own, once for all of them.
  const sorted = useQuery({
    queryKey: ["server sorts"],
    enabled: enabled && !usual && sorts.length > 0,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async ({ signal }) => {
      try {
        return (await read({ limit: 1, sort: sorts[0] } as Paging, { signal })).sort !== undefined;
      } catch (e) {
        // One that stops at a list too long to sort does sort.
        if (tooSlow(e)) return true;
        throw e;
      }
    },
  });
  const can = sorts.length > 0 && (usual ? data?.sort !== undefined : sorted.data === true);
  const sorting = can ? { by: data?.sort ?? "", fields: sorts, usual, set: setSort } : undefined;
  return { query, rows, page, open, size, count: rows.length, total, next, turning, sorting };
}

/** The same for a list that is all here already. */
export function usePiece<T>(all: T[], of = "", local = false) {
  const [asked, open] = usePage(of, local);
  const page = Math.min(asked, lastOf(all.length, SIZE));
  const rows = all.slice((page - 1) * SIZE, page * SIZE);
  return {
    rows,
    page,
    open,
    size: SIZE,
    count: rows.length,
    total: all.length,
    next: page * SIZE < all.length,
    turning: false,
  };
}

/** A list by the page. Its pager stays when a page can't be read, for the way back to the others. */
export function Paged(props: {
  list: List & { query: Parameters<typeof Reading>[0]["query"] };
  /** "Customers" */
  what: string;
  children: ReactNode;
}) {
  const { list, what, children } = props;
  return (
    <>
      <Reading query={list.query} what={what}>
        {children}
      </Reading>
      <Pager list={list} what={what.toLowerCase()} />
    </>
  );
}

/** Which part of a list this is, and the way to the others. It stands right after the list it is for. */
export function Pager({ list, what }: { list: List; what: string }) {
  const { page, open, size, count, total, next, turning } = list;
  const nav = useRef<HTMLElement>(null);
  const going = useRef<number>(undefined);
  // A new page is read from its top.
  useEffect(() => {
    if (going.current !== page || turning) return;
    going.current = undefined;
    const top = nav.current?.previousElementSibling;
    if (!(top instanceof HTMLElement)) return;
    top.tabIndex = -1;
    top.focus({ preventScroll: true });
    if (top.getBoundingClientRect().top < 0) top.scrollIntoView({ block: "start" });
  });
  if (page === 1 && !next)
    return count > 0 ? <p className="muted in-all">{count.toLocaleString("en-US")} total</p> : null;
  const go = (to: number) => {
    going.current = to;
    open(to);
  };
  const from = (page - 1) * size;
  const number = (n: number) => n.toLocaleString("en-US");
  const turn = (to: number, words: string, can: boolean): ReactNode => (
    <button type="button" className="button quiet" disabled={!can || turning} onClick={() => go(to)}>
      <Glyph>{words}</Glyph>
    </button>
  );
  return (
    <nav ref={nav} className="pager" aria-label={`Pages of ${what}`}>
      <p className="muted" role="status">
        {turning
          ? "Loading…"
          : total === undefined
            ? `Page ${number(page)}`
            : `${number(from + 1)}–${number(from + count)} of ${number(total)}`}
      </p>
      {turn(page - 1, "Previous", page > 1)}
      {total !== undefined &&
        pagesNear(page, lastOf(total, size)).map((one, i) =>
          one === "gap" ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: there are two gaps at most, told apart by their place
            <span key={`gap ${i}`} className="number" aria-hidden="true">
              …
            </span>
          ) : (
            <button
              key={one}
              type="button"
              className="button quiet number"
              aria-label={`Page ${one}`}
              aria-current={one === page ? "page" : undefined}
              onClick={() => one !== page && go(one)}
            >
              {number(one)}
            </button>
          ),
        )}
      {turn(page + 1, "Next", next)}
    </nav>
  );
}
