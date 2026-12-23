import { describe, expect, it } from "vitest";
import { recorded, zonesOf } from "../src/time.js";

const now = Date.parse("2026-12-23T18:00:00Z");
const at = "2026-12-23T10:24:00Z";

describe("a recorded time", () => {
  it("names the reader's zone beside times on another clock", () => {
    expect(recorded(at, ["America/New_York", "America/Chicago"], now)).toBe("5:24 am EST");
    expect(recorded("2026-12-22T10:24:00Z", ["America/Chicago"], now)).toBe("Tue, Dec 22, 5:24 am EST");
  });
  it("doesn't where every clock on the page shows the same", () => {
    expect(recorded(at, [], now)).toBe("5:24 am");
    expect(recorded(at, ["America/New_York", "America/Detroit"], now)).toBe("5:24 am");
  });
  it("lists each stop's zone once", () => {
    const stop = (timezone: string) => ({ timezone });
    expect(zonesOf([stop("America/Chicago"), stop("America/Denver"), stop("America/Chicago")])).toEqual([
      "America/Chicago",
      "America/Denver",
    ]);
    expect(zonesOf([null, undefined, { timezone: null }])).toEqual([]);
    expect(zonesOf(undefined)).toEqual([]);
  });
});
