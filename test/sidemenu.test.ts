import { describe, expect, it } from "vitest";
import { itemFor } from "../src/ui/SideMenu.js";

describe("the menu down the side", () => {
  const items = ["/a", "/a/bills", "/a/bills/vendors", "/a/bank"].map((to) => ({
    to,
    label: to,
    end: to === "/a",
  }));
  it("marks the page that is open, or the one it was opened from", () => {
    expect(itemFor(items, "/a")?.to).toBe("/a");
    expect(itemFor(items, "/a/bills/7")?.to).toBe("/a/bills");
    expect(itemFor(items, "/a/bills/vendors/7")?.to).toBe("/a/bills/vendors");
    expect(itemFor(items, "/a/bankers")).toBeUndefined();
    expect(itemFor(items, "/b")).toBeUndefined();
  });
});
