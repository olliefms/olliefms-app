import { beforeEach, expect, it, vi } from "vitest";
import { createSession, type Me, safePath } from "../src/auth/session.js";

const config = { server: "https://api.example.com", clientId: "olliefms-app" };
const TOKENS = "olliefms.tokens:olliefms-app@https://api.example.com";
const ME = "olliefms.me:olliefms-app@https://api.example.com";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

it.each([
  ["/loads?view=week#a", "/loads?view=week#a"],
  ["https://evil.example/", "/"],
  ["//evil.example/x", "/"],
  ["/\\evil.example", "/"],
  ["javascript:alert(1)", "/"],
  ["/callback?code=x", "/"],
  [undefined, "/"],
])("goes back to %j as %j", (given, expected) => {
  expect(safePath(given)).toBe(expected);
});

it("hears another tab sign in and out, but not a token being renewed", () => {
  const session = createSession(config);
  const changed = vi.fn();
  session.onChange(changed);
  const other = (value: string | null) => {
    if (value === null) localStorage.removeItem(TOKENS);
    else localStorage.setItem(TOKENS, value);
    dispatchEvent(new StorageEvent("storage", { key: TOKENS, newValue: value }));
  };
  other('{"access_token":"a"}');
  expect(changed).toHaveBeenCalledTimes(1);
  expect(session.signedIn()).toBe(true);
  other('{"access_token":"b"}');
  expect(changed).toHaveBeenCalledTimes(1);
  other(null);
  expect(changed).toHaveBeenCalledTimes(2);
  expect(session.signedIn()).toBe(false);
});

it("forgets who was signed in, and keeps nobody after that", () => {
  localStorage.setItem(TOKENS, "{}");
  const session = createSession(config);
  session.keepMe({ id: "u1" } as Me);
  expect(session.lastMe()?.id).toBe("u1");
  session.forget();
  expect(localStorage.getItem(TOKENS)).toBeNull();
  expect(session.lastMe()).toBeUndefined();
  session.keepMe({ id: "u1" } as Me);
  expect(localStorage.getItem(ME)).toBeNull();
});

it("refuses a callback it did not start", async () => {
  await expect(createSession(config).finishSignIn()).rejects.toThrow("another tab");
});
