import { describe, expect, it } from "vitest";
import { lookOf } from "../src/ui/Glyph.js";

describe("a button's icon", () => {
  it("goes by how its words begin, the longest match first", () => {
    expect(lookOf("Edit")).toBe("edit");
    expect(lookOf("Edit rates")).toBe("edit");
    expect(lookOf("Edit roles")).toBe("key");
    expect(lookOf("Record payment")).toBe("money");
    expect(lookOf("Mark done")).toBe("check");
    expect(lookOf("Arrived in Dallas, TX")).toBe("pin");
  });
  it("is left out where the words say more than an icon could", () => {
    expect(lookOf("Default documents")).toBeUndefined();
    expect(lookOf("Audit records")).toBeUndefined();
    expect(lookOf("Close September 2026")).toBeUndefined();
    expect(lookOf("Set up accounting")).toBeUndefined();
    expect(lookOf("Record filing")).toBeUndefined();
  });
  it.each([
    [["New trip", "Change drivers", "Change trailers", "Edit", "Take out of service", "Archive"]],
    [["Change truck", "Edit", "Link user account", "Archive"]],
    [["Assign truck", "Edit", "Unlink user account", "Archive"]],
    [["Apply payment", "Refund", "Void"]],
    [["Approve", "Add adjustment", "Dates and notes", "Download", "Delete"]],
    [
      [
        "Record arrival",
        "Edit times and notes",
        "Edit number and internal notes",
        "Add document",
        "Skip stop",
      ],
    ],
    [["Complete pay details", "Hold for next statement"]],
  ])("differs between neighbours: %j", (words) => {
    const icons = words.map(lookOf).filter(Boolean);
    expect(new Set(icons).size).toBe(icons.length);
  });
});
