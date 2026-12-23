import type { OllieClient } from "@olliefms/sdk";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dropPush, keepPush, PUSH_KEY, sweepPush, turnOn } from "../src/notices/push.js";

const KEY = "AQID";
let held: { endpoint: string } | null;
let server: { id: string; endpoint: string }[];
let made: number;
let line: Promise<unknown>;

const subscription = (endpoint: string) => ({
  endpoint,
  options: { applicationServerKey: Uint8Array.from([1, 2, 3]).buffer },
  toJSON: () => ({ endpoint, keys: { p256dh: "p", auth: "a" } }),
  unsubscribe: async () => {
    if (held?.endpoint === endpoint) held = null;
    return true;
  },
});
const client = {
  push: {
    key: vi.fn(async () => ({ publicKey: KEY })),
    list: vi.fn(async () => ({ items: [...server] })),
    subscribe: vi.fn(async ({ endpoint }: { endpoint: string }) => {
      const row = { id: `id-${endpoint}`, endpoint };
      server.push(row);
      return row;
    }),
    unsubscribe: vi.fn(async (id: string) => {
      server = server.filter((row) => row.id !== id);
    }),
  },
};
const ollie = client as unknown as OllieClient;

beforeEach(() => {
  held = null;
  server = [];
  made = 0;
  line = Promise.resolve();
  localStorage.clear();
  const worker = {
    active: {},
    getNotifications: async () => [],
    pushManager: {
      getSubscription: async () => held,
      subscribe: async () => {
        held = subscription(`e${++made}`);
        return held;
      },
    },
  };
  vi.stubGlobal("Notification", { permission: "granted", requestPermission: async () => "granted" });
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("navigator", {
    userAgent: "Chrome",
    maxTouchPoints: 0,
    serviceWorker: { ready: Promise.resolve(worker), getRegistration: async () => worker },
    locks: {
      request: (_: string, work: () => Promise<unknown>) => {
        const mine = line.then(work);
        line = mine.catch(() => {});
        return mine;
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

it("registers again a browser that the server dropped", async () => {
  expect(await turnOn(ollie, "me", KEY)).toBe("on");
  server = [];
  await keepPush(ollie, "me");
  expect(server.map(({ endpoint }) => endpoint)).toEqual(["e2"]);
  await keepPush(ollie, "me");
  expect(made).toBe(2);
});

it("gives another person nothing of the last one's", async () => {
  await turnOn(ollie, "me", KEY);
  await keepPush(ollie, "you");
  expect(held).toBeNull();
  expect(localStorage.getItem(PUSH_KEY)).toBeNull();
});

it("stays off when the app comes into view while signing out", async () => {
  await turnOn(ollie, "me", KEY);
  await Promise.all([dropPush(ollie), keepPush(ollie, "me")]);
  expect(held).toBeNull();
  expect(server).toEqual([]);
});

it("undoes a registration that was under way when the person signed out", async () => {
  await turnOn(ollie, "me", KEY);
  server = [];
  let answer = () => {};
  client.push.subscribe.mockImplementationOnce(async ({ endpoint }) => {
    const row = { id: `id-${endpoint}`, endpoint };
    server.push(row);
    await new Promise<void>((resolve) => {
      answer = resolve;
    });
    return row;
  });
  const keeping = keepPush(ollie, "me");
  await vi.waitFor(() => expect(server).toHaveLength(1));
  await dropPush();
  // At once, though the other still holds the lock.
  expect(held).toBeNull();
  answer();
  await keeping;
  expect(held).toBeNull();
  expect(server).toEqual([]);
});

it("remembers nobody when turning on fails", async () => {
  client.push.subscribe.mockRejectedValueOnce(new Error("no"));
  await expect(turnOn(ollie, "me", KEY)).rejects.toThrow("no");
  expect(held).toBeNull();
  expect(localStorage.getItem(PUSH_KEY)).toBeNull();
});

it("sweeps a signed-out browser, but not one whose sign-in ended by itself", async () => {
  await turnOn(ollie, "me", KEY);
  await sweepPush();
  expect(held).not.toBeNull();
  localStorage.removeItem(PUSH_KEY);
  await sweepPush();
  expect(held).toBeNull();
});
