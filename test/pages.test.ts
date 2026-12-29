import { OllieApiError } from "@olliefms/sdk";
import { describe, expect, it, vi } from "vitest";
import { type Paging, pagesNear, readPage } from "../src/ui/Pages.js";

const signal = new AbortController().signal;
const all = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** A server: one that counts knows the total and the offset, another only its cursor. */
function server(n: number, counts: boolean) {
  const asked: Paging[] = [];
  const read = async (paging: Paging) => {
    asked.push(paging);
    const { limit, cursor, offset, total } = paging as Paging & { offset?: number; total?: string };
    const from = cursor ? Number(cursor) : counts ? (offset ?? 0) : 0;
    const items = all(n).slice(from, from + limit);
    const nextCursor = from + limit < n ? String(from + limit) : null;
    return { items, nextCursor, ...(counts && total ? { total: n } : {}) };
  };
  return { read, asked };
}

describe("one page of a list", () => {
  it("is asked for at once from a server that counts", async () => {
    const { read, asked } = server(23, true);
    expect(await readPage(read, 3, 10, signal)).toMatchObject({ items: [21, 22, 23], total: 23, at: 3 });
    expect(asked).toEqual([{ limit: 10, total: "true", offset: 20 }]);
  });

  it("is walked to where the server only leads on from the page before", async () => {
    const { read, asked } = server(23, false);
    expect(await readPage(read, 3, 10, signal)).toMatchObject({ items: [21, 22, 23], at: 3 });
    expect(asked).toHaveLength(3);
  });

  it("is the last one when the list ends sooner", async () => {
    expect(await readPage(server(23, true).read, 90, 10, signal)).toMatchObject({ at: 3 });
    const old = server(23, false);
    expect(await readPage(old.read, 90, 10, signal)).toMatchObject({ items: [21, 22, 23], at: 3 });
    expect(old.asked).toHaveLength(3);
    expect(await readPage(server(0, true).read, 4, 10, signal)).toMatchObject({ items: [], at: 1 });
    expect(await readPage(server(0, false).read, 4, 10, signal)).toMatchObject({ items: [], at: 1 });
  });

  it("starts after the page before where that one is at hand and nothing counts", async () => {
    const { read, asked } = server(60, false);
    const before = await readPage(read, 4, 10, signal);
    asked.length = 0;
    expect(await readPage(read, 5, 10, signal, before)).toMatchObject({ at: 5, items: all(50).slice(40) });
    expect(asked).toHaveLength(1);
    // Another page's answer kept in its place is no start.
    expect(await readPage(read, 3, 10, signal, before)).toMatchObject({ at: 3, items: all(30).slice(20) });
  });

  it("keeps the order asked for on every page", async () => {
    const counts = server(23, true);
    await readPage(counts.read, 90, 10, signal, undefined, "-dueOn");
    expect(counts.asked).toEqual([
      { limit: 10, sort: "-dueOn", total: "true", offset: 890 },
      { limit: 10, sort: "-dueOn", offset: 20 },
    ]);
    const old = server(23, false);
    await readPage(old.read, 3, 10, signal, undefined, "-dueOn");
    expect(old.asked.map((one) => (one as { sort?: string }).sort)).toEqual(["-dueOn", "-dueOn", "-dueOn"]);
  });

  it("is read without the count where counting takes too long, and isn't counted again", async () => {
    const asked: object[] = [];
    const read = async (paging: Paging) => {
      asked.push(paging);
      const { total, offset = 0 } = paging as Paging & { total?: string; offset?: number };
      if (total)
        throw new OllieApiError("loads.list", 422, { type: "https://olliefms.org/problems/list-too-slow" });
      return { items: all(60).slice(offset, offset + 10), nextCursor: offset < 50 ? "x" : null };
    };
    const stop = vi.fn();
    const page = await readPage(read, 3, 10, signal, undefined, "", { can: true, stop });
    expect(page).toMatchObject({ items: all(30).slice(20), at: 3 });
    expect(stop).toHaveBeenCalledOnce();
    expect(asked).toEqual([
      { limit: 10, total: "true", offset: 20 },
      { limit: 10, offset: 20 },
    ]);
    asked.length = 0;
    await readPage(read, 3, 10, signal, undefined, "", { can: false, stop });
    expect(asked).toEqual([{ limit: 10, offset: 20 }]);
    // Past the end it goes to the first page at once, and doesn't look for the last.
    asked.length = 0;
    expect(await readPage(read, 5000, 10, signal, undefined, "", { can: false, stop })).toMatchObject({
      at: 1,
    });
    expect(asked).toHaveLength(2);
  });

  it("can be empty and still lead on", async () => {
    const read = async ({ cursor }: Paging) =>
      cursor === "a"
        ? { items: [], nextCursor: "b" }
        : cursor === "b"
          ? { items: [2], nextCursor: null }
          : { items: [1], nextCursor: "a" };
    expect(await readPage<number>(read, 2, 1, signal)).toMatchObject({ items: [], at: 2, nextCursor: "b" });
  });
});

it("names the first page, the last and those near the open one", () => {
  expect(pagesNear(1, 1)).toEqual([1]);
  expect(pagesNear(1, 3)).toEqual([1, 2, 3]);
  expect(pagesNear(1, 9)).toEqual([1, 2, "gap", 9]);
  expect(pagesNear(4, 9)).toEqual([1, 2, 3, 4, 5, "gap", 9]);
  expect(pagesNear(5, 9)).toEqual([1, "gap", 4, 5, 6, "gap", 9]);
  expect(pagesNear(9, 9)).toEqual([1, "gap", 8, 9]);
});
