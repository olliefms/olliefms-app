import { OllieApiError } from "@olliefms/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../src/auth/session.js";
import { type Archive, createDownloads } from "../src/export/downloads.js";
import { accountLink, closesSoon, closingSays, mustSignInAgain, rangeOf, size } from "../src/export/model.js";
import { setHere } from "../src/time.js";

const NOW = Date.parse("2026-12-23T18:00:00Z");
const company = (
  status: "active" | "closed",
  closing: NonNullable<Me["company"]>["closing"],
  accountUrl: string | null = null,
) => ({ status, closing, accountUrl });

describe("what a closed company's page says", () => {
  afterEach(() => setHere(null));

  it("says why, since when and until when the records are kept", () => {
    setHere("America/Chicago");
    const closing = {
      from: "2026-12-20T18:00:00Z",
      reason: "canceled" as const,
      recordsKeptUntil: "2027-12-20T18:00:00Z",
      deletion: null,
    };
    expect(closingSays(company("closed", closing), NOW)).toBe(
      "Canceled. Closed since Sun, Dec 20. Records are kept until Mon, Dec 20 2027.",
    );
    expect(
      closingSays(
        company("active", {
          ...closing,
          from: "2026-12-30T18:00:00Z",
          reason: "unpaid",
          recordsKeptUntil: null,
          deletion: null,
        }),
        NOW,
      ),
    ).toBe("Payment overdue. The account closes Wed, Dec 30.");
    const going = { ...closing, deletion: { after: "2027-01-05T18:00:00Z", reason: "requested" as const } };
    expect(closingSays({ ...company("closed", null), closing: going }, NOW)).toBe(
      "Canceled. Closed since Sun, Dec 20. Everything is deleted for good on or after Tue, Jan 5 2027, unless the account is reactivated first.",
    );
    expect(closingSays(company("closed", null), NOW)).toBeUndefined();
  });

  it("warns on every page only in the last two weeks", () => {
    const from = (at: string) => ({
      from: at,
      reason: "paused" as const,
      recordsKeptUntil: null,
      deletion: null,
    });
    expect(closesSoon(company("active", from("2027-01-05T00:00:00Z")), NOW)).toBe(true);
    expect(closesSoon(company("active", from("2027-01-08T00:00:00Z")), NOW)).toBe(false);
    expect(closesSoon(company("active", null), NOW)).toBe(false);
    expect(closesSoon(undefined, NOW)).toBe(false);
  });

  it("links only to a web address", () => {
    expect(accountLink(company("closed", null, "https://olliefms.com/account"))).toBe(
      "https://olliefms.com/account",
    );
    expect(accountLink(company("closed", null, "javascript:alert(1)"))).toBeUndefined();
    expect(accountLink(company("closed", null))).toBeUndefined();
  });

  it("asks an administrator without the scope to sign in again, where the server has the export", () => {
    const me = (scopes: string[], known = true) =>
      ({
        scopePrefix: "olliefms:",
        scopes: scopes.map((scope) => `olliefms:${scope}`),
        ...(known ? { company: company("active", null) } : {}),
      }) as unknown as Me;
    expect(mustSignInAgain(me(["system:admin"]))).toBe(true);
    expect(mustSignInAgain(me(["system:admin", "company:export"]))).toBe(false);
    expect(mustSignInAgain(me(["loads:read"]))).toBe(false);
    expect(mustSignInAgain(me(["system:admin"], false))).toBe(false);
  });
});

it("says sizes as a computer's list of files does", () => {
  expect([0, 999, 1_000, 45_300, 999_600, 249_900_000, 1_250_000_000].map(size)).toEqual([
    "0 bytes",
    "999 bytes",
    "1.0 KB",
    "45 KB",
    "1.0 MB",
    "250 MB",
    "1.3 GB",
  ]);
});

it("reads a part's range out of its address", () => {
  expect(rangeOf("/v1/export/files?from=page%3Aa&through=logo%3Ab")).toEqual({
    from: "page:a",
    through: "logo:b",
  });
});

describe("downloads", () => {
  const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
  const archive = (key: string, get: Archive["get"]): Archive => ({ key, filename: `${key}.zip`, get });
  const fine = async () => new Response("PK..");

  it("saves one after another, and only asks for the next when the last is done", async () => {
    const saved: string[] = [];
    const made = createDownloads((_, name) => saved.push(name));
    let release = () => {};
    const first = new Promise<Response>((resolve) => {
      release = () => resolve(new Response("PK"));
    });
    const second = vi.fn(fine);
    made.start([archive("a", () => first), archive("b", second)]);
    await settled();
    expect(second).not.toHaveBeenCalled();
    expect([...made.get().values()].map(({ state }) => state)).toEqual(["loading", "waiting"]);
    // Asked for again meanwhile, it isn't fetched twice.
    made.start([archive("b", second)]);
    release();
    await settled();
    expect(saved).toEqual(["a.zip", "b.zip"]);
    expect(second).toHaveBeenCalledOnce();
    expect(made.busy()).toBe(false);
  });

  it("never saves half a file, and stops the rest", async () => {
    const save = vi.fn();
    const made = createDownloads(save);
    const broken = async () =>
      new Response(
        new ReadableStream({
          start(out) {
            out.enqueue(new Uint8Array(4));
          },
          pull(out) {
            out.error(new TypeError("network error"));
          },
        }),
      );
    made.start([archive("a", broken), archive("b", fine)]);
    await settled();
    expect(save).not.toHaveBeenCalled();
    expect(made.get().get("a")).toEqual({ state: "failed", why: "The download was interrupted." });
    expect(made.get().has("b")).toBe(false);
    made.start([archive("a", fine)]);
    await settled();
    expect(made.get().get("a")).toEqual({ state: "saved" });
  });

  it("goes on past one that is gone or busy, and knows that some are left", async () => {
    const save = vi.fn();
    const made = createDownloads(save);
    const busy = async () => {
      throw new OllieApiError("export.records", 429, { detail: "Busy." });
    };
    made.start([archive("a", busy), archive("b", fine)]);
    await settled();
    expect(save).toHaveBeenCalledOnce();
    expect(made.get().get("a")).toEqual({ state: "failed", why: "Busy." });
    expect(made.cut()).toBe(true);
    made.start([archive("a", fine)]);
    await settled();
    expect(made.cut()).toBe(false);
  });

  it("stops at once, saving nothing more, and can begin again", async () => {
    const save = vi.fn();
    const made = createDownloads(save);
    let asked: AbortSignal | undefined;
    const slow = (signal: AbortSignal) => {
      asked = signal;
      return new Promise<Response>((resolve) => setTimeout(() => resolve(new Response("PK")), 10));
    };
    made.start([archive("a", slow)]);
    await Promise.resolve();
    made.stop();
    expect(asked?.aborted).toBe(true);
    expect(made.busy()).toBe(false);
    made.start([archive("b", fine)]);
    await settled();
    expect(save).toHaveBeenCalledOnce();
    expect(made.get().has("a")).toBe(false);
    made.stop(true);
    expect(made.get().size).toBe(0);
  });
});
