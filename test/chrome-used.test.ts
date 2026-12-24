import { beforeEach, describe, expect, it, vi } from "vitest";
import { onChrome, startChrome, usedChrome, wearChrome } from "../src/chrome/used.js";

const description = (name: string) => ({
  format: 1,
  id: "acme",
  name,
  publisher: "Acme",
  version: "1",
  areas: { line: { url: "bar.html", height: 44 } },
});
const AT = "https://fleet.example.com";
/** What the app's host answers for each path. A function answers when the test wants. */
let host: Record<string, () => Promise<Response>>;
const json = (name: string) => async () => Response.json(description(name));
const asked = vi.fn();
beforeEach(() => {
  asked.mockClear();
  host = {
    "/extensions/own/chrome.json": json("The install's"),
    "/extensions/acme/1/chrome.json": json("Acme's"),
    "/extensions/acme/2/chrome.json": json("Acme's second"),
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", (url: string) => {
    asked(url);
    return host[url.replace(AT, "")]?.() ?? Promise.resolve(new Response("", { status: 404 }));
  });
});

describe("which chrome module is used", () => {
  it("is the company's, else the install's, else none", async () => {
    await startChrome(`${AT}/extensions/own/chrome.json`, "/extensions/acme/1/chrome.json");
    expect(usedChrome().chrome?.name).toBe("Acme's");
    await wearChrome(null);
    expect(usedChrome().chrome?.name).toBe("The install's");
    await startChrome(undefined, undefined);
    expect(usedChrome()).toEqual({});
  });
  it("is read again only when another is named", async () => {
    const told = vi.fn();
    await startChrome(undefined, "/extensions/acme/1/chrome.json");
    const stop = onChrome(told);
    await wearChrome("/extensions/acme/1/chrome.json");
    expect(told).not.toHaveBeenCalled();
    expect(asked).toHaveBeenCalledTimes(1);
    await wearChrome("/extensions/acme/2/chrome.json");
    expect(told).toHaveBeenCalledTimes(1);
    expect(usedChrome().chrome?.name).toBe("Acme's second");
    stop();
  });
  it.each([
    "https://evil.example.com/extensions/a/chrome.json",
    "//evil.example.com/extensions/a/chrome.json",
    "/extensions/../config.json",
    "/extensions/a/../../config.json",
    "/extensions\\a/chrome.json",
    "/themes/a/chrome.json",
    "/extensions/chrome.json",
    7,
    {},
  ])("is never at %j", async (path) => {
    await startChrome(undefined, path);
    expect(asked).not.toHaveBeenCalled();
    expect(usedChrome()).toEqual({});
  });
  it("is the one named last, whichever arrives first", async () => {
    let late = (_: Response) => {};
    host["/extensions/acme/1/chrome.json"] = () =>
      new Promise((resolve) => {
        late = resolve;
      });
    const first = startChrome(undefined, "/extensions/acme/1/chrome.json");
    await wearChrome("/extensions/acme/2/chrome.json");
    late(Response.json(description("Acme's")));
    await first;
    expect(usedChrome().chrome?.name).toBe("Acme's second");
  });
  it("doesn't wait for a host that never answers", async () => {
    await startChrome(undefined, undefined);
    vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(
      AbortSignal.abort(new DOMException("", "TimeoutError")),
    );
    vi.stubGlobal("fetch", (_: string, { signal }: RequestInit) => Promise.reject(signal?.reason));
    await startChrome(undefined, "/extensions/acme/1/chrome.json");
    expect(usedChrome().problem).toContain("could not be reached");
  });
  it("says what is wrong with one, and tries again only where that is likely to pass", async () => {
    await startChrome(undefined, "/extensions/gone/chrome.json");
    expect(usedChrome().problem).toContain("404");
    await wearChrome("/extensions/gone/chrome.json");
    expect(asked).toHaveBeenCalledTimes(1);
    host["/extensions/acme/2/chrome.json"] = async () => new Response("", { status: 503 });
    await wearChrome("/extensions/acme/2/chrome.json");
    expect(usedChrome().problem).toContain("503");
    host["/extensions/acme/2/chrome.json"] = json("Acme's second");
    await wearChrome("/extensions/acme/2/chrome.json");
    expect(usedChrome()).toMatchObject({ chrome: { name: "Acme's second" } });
    expect(usedChrome().problem).toBeUndefined();
  });
});
