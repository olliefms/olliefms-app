import { describe, expect, it } from "vitest";
import type { Trip } from "../src/trips/model.js";
import { originOf } from "../src/trips/model.js";
import { mapsLink, streetOf } from "../src/trips/Site.js";

const address = {
  line1: "1 Dock Road",
  line2: "Gate C",
  city: "Memphis",
  state: "TN",
  postalCode: null,
  country: "US",
};
const facility = {
  id: "f1",
  name: "Northgate Memphis",
  city: "Memphis",
  state: "TN",
  address,
  lat: 35.1,
  lng: -90,
  driverInstructions: null,
  contacts: [],
};

describe("a stop's address", () => {
  it("is written on one line", () => {
    expect(streetOf(facility)).toBe("1 Dock Road, Gate C, Memphis, TN");
  });
  it("opens in the maps app of the device", () => {
    const words = "1%20Dock%20Road%2C%20Memphis%2C%20TN%2C%20US";
    expect(mapsLink(facility, "Mozilla/5.0 (iPhone)")).toBe(`https://maps.apple.com/?q=${words}`);
    expect(mapsLink(facility, "Mozilla/5.0 (Linux; Android 16)")).toBe(`geo:35.1,-90?q=${words}`);
    expect(mapsLink({ ...facility, lat: null, lng: null }, "Android")).toBe(`geo:0,0?q=${words}`);
    expect(mapsLink(facility, "Windows")).toContain(`google.com/maps/search/?api=1&query=${words}`);
  });
});

describe("where a trip starts", () => {
  const origin = {
    tripId: null,
    tripNumber: null,
    facility: { name: "Northgate Memphis", city: "Memphis", state: "TN" },
    timezone: "America/Chicago",
    departedAt: null,
  };
  const trip = (over: object) => ({ stops: [{ facility }], origin, ...over }) as unknown as Trip;
  it("is known to whoever can't open the trip before", () => {
    expect(originOf(trip({}))).toMatchObject({ name: "Northgate Memphis", facilityId: "f1", left: false });
    expect(originOf(trip({ stops: [] }))?.facilityId).toBeNull();
    expect(originOf(trip({ origin: null }))).toBeNull();
  });
});
