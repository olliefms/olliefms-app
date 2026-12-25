import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { answers, type Host } from "../src/chrome/bridge.js";
import { parseChrome } from "../src/chrome/chrome.js";
import { readLine, trailOf } from "../src/chrome/page.js";
import { searchAll } from "../src/chrome/search.js";
import { parseConfig } from "../src/config.js";

const AT = "https://fleet.example.com/extensions/acme/chrome.json";
const line = { url: "bar.html", height: 44 };
const one = { format: 1, id: "acme", name: "Acme bar", publisher: "Acme", version: "1", areas: { line } };

describe("the description of a chrome module", () => {
  it("takes the example", () => {
    const example = JSON.parse(readFileSync("examples/chrome/one-line/chrome.json", "utf8"));
    const { areas, settings } = parseChrome(example, AT);
    expect(areas.line).toMatchObject({ size: 44, phoneSize: 48, takes: ["tabs", "buttons"], phoneTakes: [] });
    expect(settings.apps).toHaveLength(2);
  });
  it("fills in what may be left out", () => {
    expect(parseChrome(one, AT)).toEqual({
      at: AT,
      id: "acme",
      name: "Acme bar",
      publisher: "Acme",
      version: "1",
      areas: {
        line: {
          url: "https://fleet.example.com/extensions/acme/bar.html",
          size: 44,
          phoneSize: 44,
          takes: [],
          phoneTakes: [],
          slash: false,
        },
      },
      reads: [],
      links: [],
      settings: {},
    });
  });
  it.each([
    [{ ...one, format: 2 }, '"format": 1'],
    [{ ...one, areas: {} }, "at least one of"],
    [{ ...one, areas: { footer: line } }, 'unknown entry, "footer"'],
    [{ ...one, areas: { line: { ...line, url: "https://cdn.example.com/bar.html" } } }, "under /extensions/"],
    [{ ...one, areas: { line: { ...line, url: "/index.html" } } }, "under /extensions/"],
    [{ ...one, areas: { line: { ...line, url: "../../index.html" } } }, "under /extensions/"],
    [{ ...one, areas: { line: { ...line, url: "javascript:alert(1)" } } }, "under /extensions/"],
    [{ ...one, areas: { line: { ...line, height: 4000 } } }, "from 24 to 120"],
    [{ ...one, areas: { menu: { url: "menu.html" } } }, "from 40 to 360"],
    [{ ...one, areas: { line: { ...line, takes: ["title"] } } }, "tabs or buttons"],
    [{ ...one, reads: ["trips.update"] }, "not a server read"],
    [{ ...one, reads: ["idp.users.list"] }, "not a server read"],
    [{ ...one, links: ["http://a.example.com"] }, "not a site"],
    [{ ...one, links: ["https://a.example.com/x"] }, "not a site"],
    [{ ...one, links: ["https://*.example.com"] }, "not a site"],
    [{ ...one, settings: [] }, '"settings" must be an object'],
    [{ ...one, settings: { a: "x".repeat(20_000) } }, "20,000"],
    [{ ...one, publisher: "" }, "publisher"],
    [{ ...one, script: "x" }, 'unknown entry, "script"'],
  ])("refuses %j", (bad, why) => {
    expect(() => parseChrome(bad, AT)).toThrow(why);
  });
  it("must be on the app's own address", () => {
    const origin = "https://fleet.example.com";
    expect(parseConfig({ chrome: "/extensions/acme/chrome.json" }, origin).chrome).toBe(AT);
    expect(() => parseConfig({ chrome: "https://evil.example.com/x.json" }, origin)).toThrow("own address");
  });
});

describe("a page's own line", () => {
  const page = (html: string) => {
    document.body.innerHTML = `<main>${html}</main>`;
    return readLine(document.querySelector("main") as HTMLElement, "T-1, On time");
  };
  it("is its title, tabs, and the buttons that open something", () => {
    const { line, buttons } = page(`
      <header class="top"><h1>Loads</h1><div class="actions">
        <nav class="views"><a href="/loads">Today</a><a href="/loads/all" aria-current="page">All loads</a></nav>
        <a class="button" href="/loads/new"><span class="glyph"><svg><path d="M1 1"/></svg><span>New load</span></span></a>
        <button class="button quiet" data-opens disabled>Default documents</button>
        <button class="button quiet">Mark all read</button>
      </div></header>`);
    expect(line).toEqual({
      title: "Loads",
      path: [],
      tabs: [
        { id: "0:Today", label: "Today", current: false },
        { id: "1:All loads", label: "All loads", current: true },
      ],
      buttons: [
        { id: "0:New load", label: "New load", icon: "M1 1", main: true, disabled: false },
        { id: "1:Default documents", label: "Default documents", icon: null, main: false, disabled: true },
      ],
    });
    expect(buttons.get("0:New load")?.tagName).toBe("A");
  });
  it("leaves a record its headline and buttons, and names the record", () => {
    const { line } = page(`<p><a href="/trips">Trips</a></p>
      <header class="top"><div><p>T-1, Ann.</p><h1>On time</h1></div><div><a class="button" href="/x">Edit</a></div></header>`);
    expect(line).toEqual({ title: "T-1", path: [{ label: "Trips", path: "/trips" }], tabs: [], buttons: [] });
  });
  it.each([
    ["Acme Freight, Inc.", "Acme Freight, Inc.", "Acme Freight, Inc."],
    ["Acme, Inc., Two bills", "Two bills", "Acme, Inc."],
    ["T-1, Late", "Late by 2h", "T-1"],
    ["Brakes, front axle, Truck 101", "Brakes, front axle", "Brakes, front axle"],
  ])("finds which record %j is, under %j", (title, headline, record) => {
    document.body.innerHTML = `<main><header class="top"><div><h1>${headline}</h1></div></header></main>`;
    expect(readLine(document.body, title).line.title).toBe(record);
  });
  it("is only the title on a form", () => {
    expect(page("<h1>New load</h1><form></form>").line).toMatchObject({ title: "New load", buttons: [] });
  });
});

describe("the way to a page", () => {
  const settings = { id: "settings", label: "Settings" };
  const users = { label: "Users", path: "/settings/people" };
  const line = { title: "Ann", path: [users], tabs: [], buttons: [] };
  it("begins at its section, whatever the page itself links back to", () => {
    expect(trailOf(line, settings, "/settings/people/7")).toEqual([
      { label: "Settings", path: "/settings" },
      users,
    ]);
    const trips = { id: "trips", label: "Trips" };
    const back = [{ label: "Trips", path: "/trips" }];
    expect(trailOf({ ...line, path: back }, trips, "/trips/7")).toEqual(back);
    const miles = { label: "Miles by truck", path: "/fuel-tax/miles?quarter=2026-Q4" };
    const tax = { id: "fuel-tax", label: "Fuel tax" };
    expect(trailOf({ ...line, path: [miles] }, tax, "/fuel-tax/miles/7")).toEqual([
      { label: "Fuel tax", path: "/fuel-tax" },
      miles,
    ]);
    expect(trailOf({ ...line, title: "Miles by truck", path: [] }, tax, "/fuel-tax/miles")).toEqual([
      { label: "Fuel tax", path: "/fuel-tax" },
    ]);
  });
  it("is nothing for a section's own pages, and only the page's own link outside any section", () => {
    expect(trailOf({ ...line, title: "Settings", path: [] }, settings, "/settings")).toEqual([]);
    const tabs = [{ id: "0:All", label: "All", current: true }];
    expect(trailOf({ ...line, title: "Trips", path: [], tabs }, settings, "/settings/all")).toEqual([]);
    expect(trailOf(line, undefined, "/x/scores")).toEqual([users]);
  });
  it("never leads from a page to one beside it", () => {
    const leads = { ...settings, leadsOn: true as const };
    expect(trailOf({ ...line, title: "Users", path: [] }, leads, "/settings/people")).toEqual([]);
    expect(trailOf(line, leads, "/settings/people/7")).toHaveLength(2);
  });
});

describe("what a chrome frame can ask for", () => {
  const talk = (more: Partial<Host> = {}) => {
    const sent: Record<string, unknown>[] = [];
    const host = {
      chrome: { links: ["https://books.example.com"] },
      apps: () => ["https://fuel.example.com/start?from=fleet"],
      extension: { reads: ["trips.get" as const] },
      call: vi.fn(async () => ({ id: "t" })),
      spent: { running: 0, lately: [] },
      searches: { running: 0, lately: [] },
      here: () => true,
      acted: () => true,
      heard: vi.fn(),
      open: vi.fn(),
      tab: vi.fn(),
      press: vi.fn(),
      link: vi.fn(),
      signOut: vi.fn(),
      grow: vi.fn(),
      search: vi.fn(async () => ({ groups: [], partial: false })),
      ...more,
    };
    return { host, sent, say: answers(host, (m) => sent.push(m as Record<string, unknown>)) };
  };
  const DOES = [
    [{ type: "tab", id: "0:Today" }, "tab", "0:Today"],
    [{ type: "press", id: "0:New load" }, "press", "0:New load"],
    [{ type: "link", url: "https://books.example.com/a?b=1" }, "link", "https://books.example.com/a?b=1"],
    [{ type: "open", path: "/trips" }, "open", "/trips"],
    [{ type: "grow", open: true }, "grow", true],
  ] as const;
  it.each(DOES)("does %j", async (message, what, given) => {
    const { host, say } = talk();
    await say(message);
    expect(host[what]).toHaveBeenCalledWith(given);
  });
  it("does none of it while the person is elsewhere", async () => {
    const { host, sent, say } = talk({ here: () => false });
    for (const [message] of DOES) await say(message);
    await say({ type: "sign-out" });
    for (const what of ["tab", "press", "link", "open", "grow", "signOut"] as const)
      expect(host[what]).not.toHaveBeenCalled();
    expect(sent).toEqual([{ type: "shrunk" }]);
  });
  it("presses, signs out and leaves the app only on a click or a key", async () => {
    const { host, say } = talk({ acted: () => false });
    for (const [message] of DOES) await say(message);
    await say({ type: "sign-out" });
    for (const what of ["tab", "press", "link", "signOut"] as const)
      expect(host[what]).not.toHaveBeenCalled();
  });
  it("opens no site that isn't listed", async () => {
    const { host, say } = talk();
    for (const url of [
      "https://evil.example.com/",
      "http://books.example.com/",
      "https://books.example.com.evil.example/",
      "https://books.example.com@evil.example/",
      "https://a:b@books.example.com/",
      "javascript:alert(1)",
      "/trips",
      7,
    ])
      await say({ type: "link", url });
    expect(host.link).not.toHaveBeenCalled();
  });
  it("opens one of the person's own apps, and nothing else on its site", async () => {
    const { host, say } = talk();
    const url = "https://fuel.example.com/start?from=fleet";
    for (const more of ["#x", "&to=you", " "]) await say({ type: "link", url: url + more });
    await say({ type: "link", url: "https://fuel.example.com/" });
    await say({ type: "link", url: url.replace("https", "HTTPS") });
    expect(host.link).not.toHaveBeenCalled();
    await say({ type: "link", url });
    expect(host.link).toHaveBeenCalledExactlyOnceWith(url);
  });
  it("opens no page by a path that could be something else", async () => {
    const { host, say } = talk();
    for (const path of [
      "/open?id=7",
      "//evil.example",
      "/extensions/acme/bar.html",
      "/a/../v1",
      "trips",
      "/%2e%2e",
    ])
      await say({ type: "open", path });
    expect(host.open).not.toHaveBeenCalled();
  });
  it("reads only what is listed, and never writes", async () => {
    const { host, sent, say } = talk();
    await say({ type: "read", id: 1, operation: "trips.get", input: { path: { id: "t" } } });
    await say({ type: "read", id: 2, operation: "trips.update", input: { path: { id: "t" } } });
    expect(host.call).toHaveBeenCalledOnce();
    expect(sent.map(({ ok }) => ok)).toEqual([true, false]);
  });
  it("answers a search, and drops the one it replaces", async () => {
    const { host, sent, say } = talk({
      search: vi.fn(
        (_: string, signal: AbortSignal) =>
          new Promise<Awaited<ReturnType<Host["search"]>>>((resolve, reject) => {
            signal.addEventListener("abort", () => reject(new Error("aborted")));
            setTimeout(() => resolve({ groups: [], partial: false }), 5);
          }),
      ),
    });
    await Promise.all([say({ type: "search", id: 1, q: "ho" }), say({ type: "search", id: 2, q: "hou" })]);
    expect(host.search).toHaveBeenCalledTimes(2);
    expect(sent).toMatchObject([
      { id: 1, ok: false, error: { code: "replaced" } },
      { id: 2, ok: true },
    ]);
  });
  it("answers so many searches a minute", async () => {
    let now = 0;
    const { sent, say } = talk({ now: () => now });
    for (let i = 0; i < 61; i += 1) await say({ type: "search", id: i, q: "ho" });
    expect(sent.filter(({ ok }) => ok)).toHaveLength(60);
    expect(sent.at(-1)).toMatchObject({ error: { code: "too-many" } });
    now = 61_000;
    await say({ type: "search", id: 99, q: "ho" });
    expect(sent.at(-1)).toMatchObject({ id: 99, ok: true });
  });
  it("shrugs at anything else", async () => {
    const { sent, say } = talk();
    for (const message of [null, 1, "open", [], {}, { type: "write" }, { type: "search", q: "a" }])
      await say(message);
    expect(sent).toEqual([]);
  });
});

describe("a search over everything", () => {
  const list = (items: object[]) => vi.fn(async () => ({ items }));
  const client = () => ({
    trips: { list: list([{ id: "t", tripNumber: "T-1", drivers: [], truck: null, stops: [] }]) },
    loads: { list: list([]) },
    customers: { list: vi.fn(async () => Promise.reject(new Error("down"))) },
    invoices: { list: list([{ id: "i", invoiceNumber: "INV-1", billTo: { name: "Acme" } }]) },
  });
  const me = (...scopes: string[]) =>
    ({ scopePrefix: "olliefms:", scopes: scopes.map((s) => `olliefms:${s}`) }) as never;
  const ask = (c: object, who: never, sections: string[], words: string) =>
    searchAll(
      c as never,
      who,
      sections.map((id) => ({ id })),
      words,
      new AbortController().signal,
    );
  it("asks only the lists whose pages this person has", async () => {
    const c = client();
    const found = await ask(c, me("trips:read", "invoices:read"), ["trips"], " T-1 ");
    expect(c.trips.list).toHaveBeenCalledWith({ q: "T-1", limit: 5, order: "newest" }, expect.anything());
    expect(c.invoices.list).not.toHaveBeenCalled();
    expect(found.groups).toMatchObject([{ name: "Trips", items: [{ title: "T-1", path: "/trips/t" }] }]);
  });
  it("shows what it found when one list fails, and says so", async () => {
    const found = await ask(client(), me("trips:read", "customers:read"), ["trips", "customers"], "T-1");
    expect(found).toMatchObject({ partial: true, groups: [{ name: "Trips" }] });
    await expect(ask(client(), me("customers:read"), ["customers"], "T-1")).rejects.toThrow("down");
  });
  it("asks nothing for a single letter", async () => {
    const c = client();
    expect(await ask(c, me("trips:read"), ["trips"], "a ")).toEqual({ groups: [], partial: false });
    expect(c.trips.list).not.toHaveBeenCalled();
  });
});
