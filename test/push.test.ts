import type { OllieClient } from "@olliefms/sdk";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Notice } from "../src/notices/model.js";
import {
  dropPush,
  keepPush,
  PUSH_KEY,
  pushProblem,
  pushState,
  showOpen,
  sweepPush,
  turnOn,
} from "../src/notices/push.js";

const KEY = "AQID";
let held: { endpoint: string } | null;
let server: { id: string; endpoint: string }[];
let made: number;
let shown: string[];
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
  shown = [];
  line = Promise.resolve();
  localStorage.clear();
  const worker = {
    active: {},
    getNotifications: async () => [],
    showNotification: async (title: string) => void shown.push(title),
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
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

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

const refuse = async (name: string, message = "Registration failed - push service error") => {
  const worker = await navigator.serviceWorker.ready;
  const works = worker.pushManager.subscribe;
  worker.pushManager.subscribe = async () => {
    throw new DOMException(message, name);
  };
  return () => {
    worker.pushManager.subscribe = works;
  };
};
const notice = { id: 7, title: "Unsafe defect", body: "Truck 9", urgency: "high", payload: {} } as Notice;

it("says why the browser refused", async () => {
  const no = async (name: string, message?: string) => {
    await refuse(name, message);
    return turnOn(ollie, "me", KEY).then(String, pushProblem);
  };
  expect(await no("NotAllowedError")).toContain("Allow notifications for this site");
  expect(await no("InvalidAccessError", "Bad key")).toBe("The browser couldn't turn on push: Bad key");
  expect(localStorage.length).toBe(0);
});

it("shows them itself where only push is refused, until push works", async () => {
  const again = await refuse("AbortError");
  expect(await turnOn(ollie, "me", KEY)).toBe("open");
  expect(server).toEqual([]);
  await showOpen("me", notice);
  await showOpen("you", notice);
  expect(shown).toEqual(["Unsafe defect"]);
  await keepPush(ollie, "me");
  expect(await pushState("me")).toBe("open");
  again();
  await keepPush(ollie, "me");
  expect(await pushState("me")).toBe("on");
  await showOpen("me", notice);
  expect(shown).toHaveLength(1);
  expect(server).toHaveLength(1);
});

it("shows them itself where the push service never answers, and not without permission", async () => {
  vi.useFakeTimers();
  const worker = await navigator.serviceWorker.ready;
  worker.pushManager.subscribe = () => new Promise(() => {});
  const turning = turnOn(ollie, "me", KEY);
  await vi.advanceTimersByTimeAsync(21_000);
  expect(await turning).toBe("open");
  vi.useRealTimers();
  Object.assign(Notification, { permission: "default" });
  expect(await pushState("me")).toBe("off");
});

it("shows nothing itself once turned off, or for another person", async () => {
  await refuse("AbortError");
  await turnOn(ollie, "me", KEY);
  await dropPush(ollie);
  await showOpen("me", notice);
  await turnOn(ollie, "me", KEY);
  await keepPush(ollie, "you");
  await showOpen("me", notice);
  expect(shown).toEqual([]);
  expect(localStorage.length).toBe(0);
});

it("sweeps a signed-out browser, but not one whose sign-in ended by itself", async () => {
  await turnOn(ollie, "me", KEY);
  await sweepPush();
  expect(held).not.toBeNull();
  localStorage.removeItem(PUSH_KEY);
  await sweepPush();
  expect(held).toBeNull();
});
