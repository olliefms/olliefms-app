import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { parseConfig } from "../src/config.js";
import { answers, type Host, TALLEST } from "../src/extensions/bridge.js";
import { canRead, extensionsFor, parseExtensions } from "../src/extensions/extensions.js";

const AT = "https://fleet.example.com/extensions/list.json";
const one = {
  id: "weather",
  name: "Weather",
  publisher: "Acme",
  version: "1.2",
  url: "https://widgets.example.com/weather",
  places: ["menu", "trip"],
  reads: ["trips.get"],
};
const list = (...extensions: unknown[]) => ({ format: 1, extensions });

describe("the list of extensions", () => {
  it("takes the example and one on another host", () => {
    const example = JSON.parse(readFileSync("examples/extensions/detention/extensions.json", "utf8"));
    expect(parseExtensions(example, AT)[0]?.url).toBe(
      "https://fleet.example.com/extensions/detention/index.html",
    );
    expect(parseExtensions(list(one), AT)).toEqual([one]);
  });
  it.each([
    [{ ...one, url: "http://widgets.example.com/" }, "https://"],
    [{ ...one, url: "javascript:alert(1)" }, "https://"],
    [{ ...one, url: "data:text/html,x" }, "https://"],
    [{ ...one, url: "/index.html" }, "under /extensions/"],
    [{ ...one, url: "/extensions/../index.html" }, "under /extensions/"],
    [{ ...one, reads: ["trips.update"] }, "not a server read"],
    [{ ...one, reads: ["events.stream", "toString"] }, "not a server read"],
    [{ ...one, places: ["everywhere"] }, "menu, trip, load"],
    [{ ...one, places: [] }, "empty"],
    [{ ...one, id: "../x" }, "lowercase"],
    [{ ...one, publisher: undefined }, "publisher"],
    [{ ...one, token: "yes" }, "unknown entry"],
    [null, "lowercase"],
  ])("refuses %j", (bad, why) => {
    expect(() => parseExtensions(list(bad), AT)).toThrow(why);
  });
  it("refuses two with one id, and another format", () => {
    expect(() => parseExtensions(list(one, one), AT)).toThrow("twice");
    expect(() => parseExtensions({ format: 2, extensions: [] }, AT)).toThrow("format");
  });
  it("must be on the app's own address", () => {
    const origin = "https://fleet.example.com";
    expect(parseConfig({ extensions: "/extensions/list.json" }, origin).extensions).toBe(AT);
    expect(() => parseConfig({ extensions: "https://evil.example.com/x.json" }, origin)).toThrow(
      "own address",
    );
  });
  it("shows one only where it belongs, to somebody who may do all of its reads", () => {
    const all = parseExtensions(list({ ...one, reads: ["trips.get", "loads.get"] }), AT);
    const me = (...scopes: string[]) => ({
      scopePrefix: "olliefms:",
      scopes: scopes.map((s) => `olliefms:${s}`),
    });
    expect(extensionsFor(all, "trip", me("trips:read", "loads:read"))).toHaveLength(1);
    expect(extensionsFor(all, "load", me("trips:read", "loads:read"))).toHaveLength(0);
    expect(extensionsFor(all, "trip", me("trips:read"))).toHaveLength(0);
  });
  it("asks for the scopes that the server wants beside the operation's own", () => {
    const all = parseExtensions(list({ ...one, reads: ["maintenance.costs"] }), AT);
    const me = (...scopes: string[]) => ({
      scopePrefix: "olliefms:",
      scopes: scopes.map((s) => `olliefms:${s}`),
    });
    expect(extensionsFor(all, "trip", me("maintenance:read"))).toHaveLength(0);
    expect(extensionsFor(all, "trip", me("maintenance:read", "expenses:read"))).toHaveLength(1);
  });
  it("counts only signed-in reads of data as reads", () => {
    expect(canRead("trips.list")).toBe(true);
    const secret = ["idp.users.list", "tracking.get", "push.list", "webhooks.get", "devices.getPairingCode"];
    for (const not of ["trips.create", "events.stream", "system.version", "constructor", ...secret])
      expect([not, canRead(not)]).toEqual([not, false]);
  });
});

describe("what a frame can ask for", () => {
  const talk = (more: Partial<Host> = {}) => {
    const sent: Record<string, unknown>[] = [];
    const host = {
      extension: { reads: ["trips.get" as const] },
      call: vi.fn(async () => ({ id: "t" })),
      height: vi.fn(),
      open: vi.fn(),
      heard: vi.fn(),
      spent: { running: 0, lately: [] },
      ...more,
    };
    return { host, sent, say: answers(host, (m) => sent.push(m as Record<string, unknown>)) };
  };
  it("does a read that the list allows, with only its path and query", async () => {
    const { host, sent, say } = talk();
    await say({
      type: "read",
      id: 1,
      operation: "trips.get",
      input: { path: { id: "t" }, body: 1, headers: {} },
    });
    expect(host.call).toHaveBeenCalledWith("trips.get", { path: { id: "t" } });
    expect(sent).toEqual([{ type: "answer", id: 1, ok: true, value: { id: "t" } }]);
  });
  it("refuses every other one", async () => {
    const { host, sent, say } = talk();
    for (const operation of ["trips.update", "loads.get", "me.get", undefined, { a: 1 }])
      await say({ type: "read", id: 1, operation });
    expect(host.call).not.toHaveBeenCalled();
    expect(sent.every(({ error }) => (error as { code: string }).code === "not-allowed")).toBe(true);
  });
  it("refuses an id that could be a path", async () => {
    const { host, sent, say } = talk();
    for (const id of ["../drivers", "a/b", "a%2fb", "a\\b", "", "..", null, {}])
      await say({ type: "read", id: 1, operation: "trips.get", input: { path: { id } } });
    expect(host.call).not.toHaveBeenCalled();
    expect(sent.every(({ error }) => (error as { code: string }).code === "bad-input")).toBe(true);
  });
  it("tells it why a read failed", async () => {
    const { sent, say } = talk({ call: async () => Promise.reject(new Error("no luck")) });
    await say({ type: "read", id: "a", operation: "trips.get" });
    expect(sent).toEqual([
      { type: "answer", id: "a", ok: false, error: { code: "failed", message: "no luck" } },
    ]);
  });
  it("holds back one that asks too much", async () => {
    let at = 0;
    const { host, sent, say } = talk({ now: () => at });
    for (let i = 0; i < 125; i++) await say({ type: "read", id: i, operation: "trips.get" });
    expect(host.call).toHaveBeenCalledTimes(120);
    expect(sent.at(-1)).toMatchObject({ ok: false, error: { code: "too-many" } });
    at = 61_000;
    await say({ type: "read", id: 0, operation: "trips.get" });
    expect(sent.at(-1)).toMatchObject({ ok: true });

    const slow = talk({ call: () => new Promise(() => {}) });
    for (let i = 0; i < 7; i++) void slow.say({ type: "read", id: i, operation: "trips.get" });
    await Promise.resolve();
    expect(slow.host.extension && slow.sent).toHaveLength(1);
  });
  it("opens only the app's own pages, and keeps its height within bounds", async () => {
    const { host, say } = talk();
    for (const path of [
      "https://evil.example.com",
      "//evil.example.com",
      "/\\evil.example.com",
      "/%5cextensions/a.html",
      "/\\extensions/a.html",
      "/extensions/a.html",
      "/trips/../extensions/a.html",
      "/trips#x",
      "/\t/evil.example.com",
      5,
    ])
      await say({ type: "open", path });
    expect(host.open).not.toHaveBeenCalled();
    for (const path of ["/", "/trips", "/trips/0193-ab/x", "/map?truck=0193-ab"]) {
      await say({ type: "open", path });
      expect(host.open).toHaveBeenLastCalledWith(path);
    }
    for (const height of [-5, 1e9, 41.2, Number.NaN, "9"]) await say({ type: "height", height });
    expect(vi.mocked(host.height).mock.calls).toEqual([[0], [TALLEST], [42]]);
  });
  it("shrugs at nonsense", async () => {
    const { sent, say } = talk();
    for (const words of [null, "x", 5, [], {}, { type: "read" }]) await say(words);
    expect(sent).toEqual([]);
  });
});
