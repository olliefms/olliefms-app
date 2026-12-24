import { expect, it, vi } from "vitest";
import { readMore } from "../src/ui/more.js";

const pages = (n: number) => ({ pages: Array(n).fill(0) });
const asks = (...answers: object[]) => {
  const fetchNextPage = vi.fn();
  for (const answer of answers)
    fetchNextPage.mockResolvedValueOnce({ error: null, hasNextPage: true, ...answer });
  return fetchNextPage;
};
const list = (fetchNextPage: ReturnType<typeof asks>) =>
  ({ data: pages(1), error: null, hasNextPage: true, fetchNextPage }) as unknown as Parameters<
    typeof readMore
  >[0];

it("asks again when a page was dropped, and stops once it came", async () => {
  const ask = asks({ data: pages(1) }, { data: pages(2) });
  await readMore(list(ask));
  expect(ask).toHaveBeenCalledTimes(2);
});

it("stops at an error, at the end, and in time", async () => {
  const failed = asks({ data: pages(1), error: new Error("no") });
  await readMore(list(failed));
  expect(failed).toHaveBeenCalledTimes(1);
  const ended = asks({ data: pages(1), hasNextPage: false });
  await readMore(list(ended));
  expect(ended).toHaveBeenCalledTimes(1);
  const never = asks(...Array(9).fill({ data: pages(1) }));
  await readMore(list(never));
  expect(never).toHaveBeenCalledTimes(5);
});
