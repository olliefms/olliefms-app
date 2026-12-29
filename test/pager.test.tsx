// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { Paged, type Paging, usePages } from "../src/ui/Pages.js";
import { Table } from "../src/ui/Table.js";

afterEach(cleanup);

/** A server with so many records, which counts or doesn't. */
const server = { size: 0, counts: true, broken: false };
const read = vi.fn(async (paging: Paging) => {
  const { limit, cursor, offset = 0 } = paging as Paging & { offset?: number };
  if (server.broken) throw new Error("No connection.");
  const from = cursor ? Number(cursor) : server.counts ? offset : 0;
  return {
    items: Array.from({ length: server.size }, (_, i) => i + 1).slice(from, from + limit),
    nextCursor: from + limit < server.size ? String(from + limit) : null,
    ...(server.counts ? { total: server.size } : {}),
  };
});

function List({ of, local }: { of: string; local: boolean }) {
  const list = usePages({ queryKey: ["numbers", of], read, size: 2, local });
  return (
    <Paged list={list} what="Numbers">
      <ul aria-label="numbers">
        {list.rows.map((n) => (
          <li key={n}>{`${of}${n}`}</li>
        ))}
      </ul>
    </Paged>
  );
}
const Address = () => <output>{useLocation().search}</output>;

function show(at: string, size: number, { counts = true, local = false } = {}) {
  Object.assign(server, { size, counts, broken: false });
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = (of: string) => (
    <QueryClientProvider client={queries}>
      <MemoryRouter initialEntries={[at]}>
        <List of={of} local={local} />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender } = render(page("a"));
  return { queries, of: (name: string) => rerender(page(name)) };
}
const rows = () => screen.queryAllByRole("listitem").map((li) => li.textContent);
const address = () => document.querySelector("output")?.textContent;
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

it("turns to the next page, says which part it is, and starts it from the top", async () => {
  show("/", 5);
  await screen.findByText("1–2 of 5");
  fireEvent.click(button("Next"));
  await screen.findByText("3–4 of 5");
  expect(rows()).toEqual(["a3", "a4"]);
  expect(address()).toBe("?page=2");
  expect(document.activeElement).toBe(screen.getByRole("list"));
});

it("goes to the last page there is when the address names a later one", async () => {
  show("/?page=9", 5);
  await screen.findByText("5–5 of 5");
  expect(rows()).toEqual(["a5"]);
  await waitFor(() => expect(address()).toBe("?page=3"));
});

it("can turn to a page again that was gone for a while", async () => {
  const { queries } = show("/?page=3", 5);
  await screen.findByText("5–5 of 5");
  server.size = 4;
  await queries.invalidateQueries();
  await screen.findByText("3–4 of 4");
  server.size = 6;
  await queries.invalidateQueries();
  await screen.findByText("3–4 of 6");
  fireEvent.click(button("Next"));
  await screen.findByText("5–6 of 6");
  expect(address()).toBe("?page=3");
});

it("leaves the way back when a page can't be read", async () => {
  show("/", 5, { counts: false });
  await screen.findByText("Page 1");
  server.broken = true;
  fireEvent.click(button("Next"));
  await screen.findByRole("alert");
  expect(button("Previous").disabled).toBe(false);
  fireEvent.click(button("Previous"));
  await waitFor(() => expect(rows()).toEqual(["a1", "a2"]));
});

it("starts another record's list on its first page, without the rows of the one before", async () => {
  const { of } = show("/", 5, { local: true });
  await screen.findByText("1–2 of 5");
  fireEvent.click(button("Next"));
  await screen.findByText("3–4 of 5");
  of("b");
  expect(rows()).toEqual([]);
  await waitFor(() => expect(rows()).toEqual(["b1", "b2"]));
  expect(address()).toBe("");
});

interface Names {
  read: (paging: Paging) => Promise<{ items: { id: string }[]; nextCursor: null; total: number }>;
  usual?: string;
}
function Sorted({ read, usual }: Names) {
  const list = usePages({ queryKey: ["names"], read, sorts: ["name"], ...(usual ? { usual } : {}) });
  return (
    <Paged list={list} what="Names">
      <Table
        title="Names"
        columns={[
          { name: "Name", sort: "name", cell: ({ id }) => id },
          { name: "Due", sort: "dueOn", cell: () => "today" },
        ]}
        rows={list.rows}
        sorting={list.sorting}
        empty="None."
      />
    </Paged>
  );
}

/** A server that sorts names, or one that overlooks being asked. */
function sorting(sorts: boolean, props: { usual?: string }, at = "/") {
  const names = ["b", "c", "a"];
  const ask = vi.fn(async (paging: Paging) => {
    const { sort } = paging as Paging & { sort?: string };
    const order = [...names];
    if (sorts && sort) order.sort((a, b) => (sort.startsWith("-") ? b.localeCompare(a) : a.localeCompare(b)));
    const items = order.map((id) => ({ id }));
    return { items, nextCursor: null, total: 3, ...(sorts && sort ? { sort } : {}) };
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[at]}>
        <Sorted read={ask} {...props} />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const names = () => screen.getAllByRole("rowheader").map((th) => th.textContent);
const heading = () => screen.getByRole("columnheader", { name: "Name" });

it("sorts by a heading: up, down, and back to the usual order", async () => {
  sorting(true, {}, "/?page=1");
  const press = await screen.findByRole("button", { name: "Name" });
  press.focus();
  fireEvent.click(press);
  // While it is read the heading stays, and so does the place on the page.
  expect(document.activeElement).toBe(press);
  await waitFor(() => expect(names()).toEqual(["a", "b", "c"]));
  expect(document.activeElement).toBe(press);
  expect(heading().getAttribute("aria-sort")).toBe("ascending");
  expect(address()).toBe("?sort=name");
  fireEvent.click(press);
  await waitFor(() => expect(names()).toEqual(["c", "b", "a"]));
  fireEvent.click(press);
  await waitFor(() => expect(names()).toEqual(["b", "c", "a"]));
  expect(heading().getAttribute("aria-sort")).toBeNull();
  expect(address()).toBe("");
});

it("turns a list around whose usual order is down", async () => {
  sorting(true, { usual: "-name" });
  await waitFor(() => expect(names()).toEqual(["c", "b", "a"]));
  fireEvent.click(button("Name"));
  await waitFor(() => expect(names()).toEqual(["a", "b", "c"]));
});

it("offers no order that the server or this person's access doesn't have", async () => {
  sorting(true, {});
  await screen.findByRole("button", { name: "Name" });
  expect(screen.queryByRole("button", { name: "Due" })).toBeNull();
  expect(screen.queryByRole("option", { name: /Due/ })).toBeNull();
  cleanup();
  sorting(false, {});
  await waitFor(() => expect(names()).toEqual(["b", "c", "a"]));
  // Long enough for the question whether it sorts.
  await new Promise((done) => setTimeout(done, 50));
  expect(screen.queryByRole("button", { name: "Name" })).toBeNull();
  cleanup();
  sorting(false, { usual: "name" });
  await waitFor(() => expect(names()).toEqual(["b", "c", "a"]));
  expect(screen.queryByRole("button", { name: "Name" })).toBeNull();
});
