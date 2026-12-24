import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { useNow } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { readMore } from "../ui/more.js";
import { Reading } from "../ui/Reading.js";
import type { Load } from "./model.js";
import { LoadRows } from "./Rows.js";

const STATUS: Record<NonNullable<Load["status"]>, string> = {
  open: "Open",
  invoiced: "Invoiced",
  cancelled: "Canceled",
};

/** Loads a page at a time, newest first. */
export function useLoadPages(filter: { customerId?: string; q?: string; status?: string; order?: string }) {
  const { client } = useInstall().session;
  const status =
    filter.status && filter.status in STATUS ? (filter.status as keyof typeof STATUS) : undefined;
  const order = filter.order === "oldest" ? "oldest" : "newest";
  return useInfiniteQuery({
    queryKey: ["loads", "all", filter.customerId ?? "", status ?? "", order, filter.q ?? ""],
    initialPageParam: "",
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam, signal }) =>
      client.loads.list(
        {
          limit: 50,
          order,
          ...(status ? { status: [status] } : {}),
          ...(filter.customerId ? { customerId: filter.customerId } : {}),
          ...(filter.q ? { q: filter.q } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        },
        { signal },
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
}

export function LoadPages(props: {
  pages: ReturnType<typeof useLoadPages>;
  title: string;
  customer?: boolean;
}) {
  const { pages, title, customer } = props;
  const now = useNow();
  return (
    <Reading query={pages} what="Loads">
      <LoadRows
        title={title}
        loads={pages.data?.pages.flatMap((page) => page.items) ?? []}
        now={now}
        empty="No loads found."
        {...(customer === undefined ? {} : { customer })}
      />
      {pages.hasNextPage && (
        <button
          type="button"
          className="button quiet"
          disabled={pages.isFetchingNextPage}
          onClick={() => readMore(pages)}
        >
          {pages.isFetchingNextPage ? "Loading…" : "Show more"}
        </button>
      )}
    </Reading>
  );
}

/** Every load there has been, to search and narrow. The address keeps what was asked. */
export function AllLoads() {
  const { params, q, set, box } = useAsked();
  const status = params.get("status") ?? "";
  const order = params.get("order") ?? "";
  const pages = useLoadPages({ q, status, order });
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input
            type="search"
            maxLength={200}
            placeholder="Load, reference, customer, trip or place"
            {...box}
          />
        </label>
        <label className="field">
          Status
          <select value={status in STATUS ? status : ""} onChange={(e) => set("status", e.target.value)}>
            <option value="">Any</option>
            {Object.entries(STATUS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Order
          <select
            value={order === "oldest" ? "oldest" : "newest"}
            onChange={(e) => set("order", e.target.value === "oldest" ? "oldest" : "")}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>
      </search>
      <LoadPages pages={pages} title="Loads shown" />
    </>
  );
}
