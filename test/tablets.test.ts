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
  const report = {
    batteryPercent: 62 as number | null,
    onPower: true as boolean | null,
    appVersion: "1.4.0",
    osVersion: "15",
    unsent: 0 as number | null,
    reportedAt: past(4),
  };
  const says = (seen: number | null, given: Partial<typeof report> | null, paired: number | null = null) =>
    healthSays(
      {
        lastSeenAt: seen === null ? null : past(seen),
        health: given && { ...report, ...given },
        secretRotatedAt: paired === null ? null : past(paired),
      },
      now,
    );

  it("gives the last call, power, app and what is unsent", () => {
    expect(says(3, {})).toBe("Seen 3 min ago · Battery 62% · On power · App 1.4.0");
    expect(says(3, { onPower: false, unsent: 2 })).toBe(
      "Seen 3 min ago · Battery 62% · Not on power · App 1.4.0 · 2 unsent",
    );
  });
  it("counts a report as a call", () => expect(says(9, {})).toMatch(/^Seen 4 min ago/));
  it("says how old a report is once it may no longer hold", () => {
    expect(says(3, { reportedAt: past(20) })).not.toContain("Reported");
    expect(says(3, { reportedAt: past(21), batteryPercent: null, onPower: null, unsent: 3 })).toBe(
      "Seen 3 min ago · App 1.4.0 · 3 unsent · Reported 21 min ago",
    );
  });
  it("leaves out what the tablet can't tell", () => {
    expect(says(null, null)).toBe("Not seen yet");
    expect(says(3, null)).toBe("Seen 3 min ago");
    expect(says(3, { batteryPercent: null, unsent: null })).toBe("Seen 3 min ago · On power · App 1.4.0");
  });
  it("forgets the tablet that was there before it was paired again", () => {
    expect(says(3, {}, 2)).toBe("Not seen yet");
    expect(says(1, {}, 2)).toBe("Seen 1 min ago");
    expect(says(3, {}, 5)).toContain("Battery 62%");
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
