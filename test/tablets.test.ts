import { encode } from "uqr";
import { describe, expect, it } from "vitest";
import {
  followCompany,
  healthSays,
  ownSays,
  qrPath,
  tabletBoxes,
  tabletPatch,
} from "../src/settings/tablets.js";

describe("how a tablet is doing", () => {
  const now = Date.parse("2026-12-23T15:00:00Z");
  const past = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const health = {
    batteryPercent: 62,
    onPower: true,
    appVersion: "1.4.0",
    osVersion: "15",
    unsent: 0,
    reportedAt: past(4),
  };
  const says = (lastSeen: number | null, given: Partial<typeof health> | null) =>
    healthSays(
      {
        lastSeenAt: lastSeen === null ? null : past(lastSeen),
        health: given && { ...health, ...given },
      },
      now,
    );

  it("gives the last call, power, app and what is unsent", () => {
    expect(says(3, {})).toBe("Seen 3 min ago · 62%, on power · App 1.4.0");
    expect(says(3, { onPower: false, unsent: 2 })).toBe(
      "Seen 3 min ago · 62%, on battery · App 1.4.0 · 2 unsent",
    );
  });
  it("says how old a battery reading is once it may no longer hold", () =>
    expect(says(180, { reportedAt: past(185) })).toBe("Seen 3h ago · 62%, on power (3h 5m ago) · App 1.4.0"));
  it("leaves out what the tablet can't tell", () => {
    expect(says(null, null)).toBe("Not seen yet");
    expect(says(3, null)).toBe("Seen 3 min ago");
    const unknown = { batteryPercent: null, onPower: null } as unknown as Partial<typeof health>;
    expect(says(3, unknown)).toBe("Seen 3 min ago · App 1.4.0");
  });
});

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
