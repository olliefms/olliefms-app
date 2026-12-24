import type { UseInfiniteQueryResult } from "@tanstack/react-query";

/** As much as asking for more needs of a list read page by page. */
type Paged = Pick<UseInfiniteQueryResult<{ pages: unknown[] }>, "data" | "fetchNextPage">;

/**
 * Asks for a list's next page until it is there. When something changes meanwhile the list is read
 * again, which drops the page that was on its way, and what the person pressed would come to nothing.
 */
export async function readMore({ data, fetchNextPage }: Paged) {
  const had = data?.pages.length ?? 0;
  for (let tries = 0; tries < 5; tries += 1) {
    const asked = Date.now();
    const now = await fetchNextPage({ cancelRefetch: false });
    if (now.error || !now.hasNextPage || (now.data?.pages.length ?? 0) !== had) return;
    // Not read again since: the person has left the page or chosen another list.
    if (now.dataUpdatedAt < asked) return;
  }
}
