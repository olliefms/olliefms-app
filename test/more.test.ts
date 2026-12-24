import { InfiniteQueryObserver, QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { readMore } from "../src/ui/more.js";

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** A list of three pages that each take a moment, and which were asked for. */
async function list() {
  const queries = new QueryClient();
  const asked: string[] = [];
  const options = (name: string) => ({
    queryKey: ["list", name],
    initialPageParam: 0,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async ({ pageParam, signal }: { pageParam: number; signal: AbortSignal }) => {
      asked.push(`${name}${pageParam}`);
      await wait(20);
      signal.throwIfAborted();
      return pageParam;
    },
    getNextPageParam: (page: number) => (page < 2 ? page + 1 : undefined),
  });
  await queries.fetchInfiniteQuery(options("b"));
  const observer = new InfiniteQueryObserver(queries, options("a"));
  const leave = observer.subscribe(() => {});
  await wait(40);
  asked.length = 0;
  const press = () => readMore(observer.getCurrentResult() as unknown as Parameters<typeof readMore>[0]);
  const pages = (name: string) => queries.getQueryData<{ pages: number[] }>(["list", name])?.pages ?? [];
  return { queries, observer, options, asked, press, pages, leave };
}

it("brings the page although the list is read again meanwhile", async () => {
  const { queries, asked, press, pages } = await list();
  const pressed = press();
  await wait(5);
  queries.invalidateQueries({ queryKey: ["list", "a"] });
  await pressed;
  expect(pages("a")).toEqual([0, 1]);
  expect(asked).toEqual(["a1", "a0", "a1"]);
});

it("waits for a list that is being read already", async () => {
  const { queries, press, pages } = await list();
  queries.invalidateQueries({ queryKey: ["list", "a"] });
  await press();
  expect(pages("a")).toEqual([0, 1]);
});

it("asks for nothing more once the page is left, or another list chosen", async () => {
  const left = await list();
  const pressed = left.press();
  await wait(5);
  left.leave();
  await pressed;
  expect(left.asked).toEqual(["a1"]);

  const other = await list();
  const again = other.press();
  await wait(5);
  other.observer.setOptions(other.options("b"));
  await again;
  await wait(40);
  expect(other.asked).toEqual(["a1"]);
  expect(other.pages("b")).toEqual([0]);
});
