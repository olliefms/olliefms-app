import { act, cleanup, render, waitFor } from "@testing-library/react";
import { createElement, StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../src/app.js";
import { BUILTIN } from "../src/theme/builtin.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function opened(signInNow: boolean) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ brand: null }))));
  let signedIn = false;
  const listeners = new Set<() => void>();
  const signIn = vi.fn().mockResolvedValue(undefined);
  const session = {
    client: { me: { get: () => new Promise(() => {}) } },
    signedIn: () => signedIn,
    signInId: () => null,
    signIn,
    lastMe: () => undefined,
    readMe: () => new Promise(() => {}),
    onChange: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onEnd: () => () => {},
  };
  const install = {
    config: { server: "https://api.example.com", clientId: "app" },
    theme: BUILTIN,
    extensions: [],
    session,
  } as unknown as Parameters<typeof App>[0]["install"];
  const page = render(createElement(StrictMode, null, createElement(App, { install, signInNow })));
  const turn = (to: boolean) =>
    act(() => {
      signedIn = to;
      for (const listener of listeners) listener();
    });
  return { page, signIn, turn };
}

it("starts a sign-in once when asked to, and not again after a sign-out in another tab", async () => {
  const { page, signIn, turn } = opened(true);
  await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
  expect(signIn).toHaveBeenCalledWith("/");
  turn(true);
  expect(page.queryByRole("button", { name: /^Sign in/ })).toBeNull();
  turn(false);
  await page.findByRole("button", { name: "Sign in" });
  expect(signIn).toHaveBeenCalledTimes(1);
});

it("waits for a press otherwise", async () => {
  const { page, signIn } = opened(false);
  await page.findByRole("button", { name: "Sign in" });
  expect(signIn).not.toHaveBeenCalled();
});
