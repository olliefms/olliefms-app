import { afterEach, describe, expect, it } from "vitest";
import { arrived, type Choice, kindsOf, type Notice, noticePage, pageOf } from "../src/notices/model.js";
import { deviceName } from "../src/notices/push.js";
import { clock, dayOf, device, here, midnight, setHere } from "../src/time.js";

const PREFIX = "olliefms:";
const who = (...scopes: string[]) => ({ scopePrefix: PREFIX, scopes: scopes.map((s) => PREFIX + s) });

describe("the page a notification opens", () => {
  const billing = who("loads:invoice", "revenue-settlements:read", "maintenance:read");
  it.each([
    [{ path: "/invoices/i1" }, "/billing/invoices/i1"],
    [{ path: "/factoring/schedules/s1" }, "/billing/factoring/s1"],
    [{ path: "/maintenance/due?unit=t1", entityKind: "truck", entityId: "t1" }, "/maintenance/trucks/t1"],
    [{ path: "/maintenance/due?unit=t1", entityKind: "truck", entityId: "../../x" }, undefined],
    [{ path: "/scale-tickets/s1" }, undefined],
    [{ path: "/invoices/i1/../../account" }, undefined],
    [{ path: "https://evil.example/invoices/i1" }, undefined],
    [{ path: "//evil.example" }, undefined],
    [{ path: null }, undefined],
  ])("%j opens %j", (about, page) => {
    expect(pageOf(about, billing)).toBe(page);
  });
  it("is a driver's own where the server names one, for somebody who drives", () => {
    const notice = { path: "/drivers/d1", payload: { selfPath: "/me/driver" } } as unknown as Notice;
    const office = who("drivers:read", "me:read");
    expect(noticePage(notice, { ...office, driverProfileId: "d1" })).toBe("/me/driver");
    expect(noticePage(notice, { ...office, driverProfileId: null })).toBe("/fleet/drivers/d1");
    expect(noticePage({ ...notice, payload: { selfPath: "/me/x/../../y" } }, office)).toBe(
      "/fleet/drivers/d1",
    );
    expect(noticePage({ ...notice, payload: { selfPath: 7 } }, office)).toBe("/fleet/drivers/d1");
  });
  it("is the list where a payment covered several expenses, and the one where it covered one", () => {
    const driver = { ...who("expenses:read:self"), driverProfileId: "d1" };
    expect(pageOf({ path: "/expenses" }, driver)).toBe("/expenses");
    expect(pageOf({ path: "/expenses/e1" }, driver)).toBe("/expenses/e1");
    expect(pageOf({ path: "/expenses" }, who("trips:read"))).toBeUndefined();
  });
  it("is none for somebody without that section", () => {
    expect(pageOf({ path: "/invoices/i1" }, who("trips:read"))).toBeUndefined();
  });
});

it("groups what there is to hear about, and shows a type it doesn't know", () => {
  const choice = (type: string): Choice => ({
    type,
    inApp: true,
    push: true,
    webhook: true,
    webhookOffered: true,
  });
  const groups = kindsOf(
    ["webhook.disabled", "ifta.due", "expense.reimbursed", "parking.spot_lost", "stop.running_late"].map(
      choice,
    ),
  );
  expect(groups.map(([group, kinds]) => [group, kinds.map(({ label }) => label)])).toEqual([
    ["Trips", ["Trip running late"]],
    ["Billing and pay", ["Expenses paid back", "Fuel tax return due"]],
    ["Other", ["Webhook turned off", "Parking spot lost"]],
  ]);
});

it("names a device by what its browser says", () => {
  expect(
    deviceName(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36 Edg/143.0",
    ),
  ).toBe("Edge on Windows");
  expect(
    deviceName(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 Version/19.1 Mobile/15E148 Safari/604.1",
    ),
  ).toBe("Safari on iPhone");
  expect(
    deviceName(
      "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36",
    ),
  ).toBe("Chrome on Android");
  expect(deviceName(null)).toBe("A device");
});

describe("the reader's own time zone", () => {
  afterEach(() => setHere(null));
  it("is what times and days go by", () => {
    setHere("Pacific/Honolulu");
    expect(clock("2026-12-22T05:00:00Z")).toBe("7:00 pm");
    expect(dayOf("2026-12-22T05:00:00Z")).toBe("2026-12-21");
    expect(midnight("2026-12-22")).toBe(Date.parse("2026-12-22T10:00:00Z"));
  });
  it("is the device's where none was chosen, or one nobody knows", () => {
    setHere("Mars/Olympus");
    expect(here).toBe(device);
  });
});

it("counts as arrived what is unread and later than the last one dealt with", () => {
  const list = [
    { id: 9, readAt: null },
    { id: 8, readAt: "2026-12-23T17:00:00Z" },
    { id: 7, readAt: null },
    { id: 5, readAt: null },
  ] as Notice[];
  expect(arrived(list, 5).map(({ id }) => id)).toEqual([9, 7]);
  expect(arrived(undefined, 5)).toEqual([]);
});
