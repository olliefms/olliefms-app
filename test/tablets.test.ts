import { encode } from "uqr";
import { describe, expect, it } from "vitest";
import { followCompany, ownSays, qrPath, tabletBoxes, tabletPatch } from "../src/settings/tablets.js";

describe("a tablet's features", () => {
  it("sends only what was changed, and null to follow the level above", () => {
    const before = tabletBoxes({ photos: true, locationSeconds: 20, defects: false });
    expect(tabletPatch(before, before)).toEqual({});
    expect(
      tabletPatch(before, { ...before, photos: "", defects: "true", locationSeconds: "45", trip: "false" }),
    ).toEqual({ photos: null, defects: true, locationSeconds: 45, trip: false });
    expect(tabletPatch(before, { ...before, locationOffCharger: "paused", locationSeconds: " " })).toEqual({
      locationOffCharger: "paused",
      locationSeconds: null,
    });
  });
  it("says what a truck has of its own", () => {
    expect(ownSays({ photos: true, trip: false, locationOffCharger: "paused", locationSeconds: 30 })).toBe(
      "Trips off, Photos and documents on, Seconds between locations: 30, Location off charger: paused",
    );
  });
  it("gives up everything a truck has of its own", () => {
    expect(followCompany({ photos: true, trip: false })).toEqual({ photos: null, trip: null });
  });
});

describe("a QR code", () => {
  it("draws one square for each dark one", () => {
    expect(
      qrPath([
        [true, false],
        [false, true],
      ]),
    ).toBe("M0 0h1v1h-1zM1 1h1v1h-1z");
    const { data } = encode("olliefms-cab://pair?server=https%3A%2F%2Ffms.example.com&code=7KQ4MX2B9T");
    expect(qrPath(data).match(/M/g)).toHaveLength(data.flat().filter(Boolean).length);
  });
});
