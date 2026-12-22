import { describe, expect, it } from "vitest";
import { lookOf } from "../src/ui/Glyph.js";

describe("a button's icon", () => {
  it("goes by how its words begin, the longest match first", () => {
    expect(lookOf("Change")).toBe("edit");
    expect(lookOf("Change rates")).toBe("edit");
    expect(lookOf("Change roles")).toBe("key");
    expect(lookOf("Record a payment")).toBe("money");
    expect(lookOf("Record it done")).toBe("check");
    expect(lookOf("Arrived in Dallas, TX")).toBe("pin");
  });
  it("is left out where the words say more than an icon could", () => {
    expect(lookOf("Match the 4 ticked")).toBeUndefined();
    expect(lookOf("Usual papers")).toBeUndefined();
    expect(lookOf("Records for an audit")).toBeUndefined();
    expect(lookOf("Close September 2026")).toBeUndefined();
    expect(lookOf("Open the books")).toBeUndefined();
    expect(lookOf("Record its filing")).toBeUndefined();
  });
  it.each([
    [["New trip", "Change drivers", "Change trailers", "Edit", "Take out of service", "Archive"]],
    [["Change truck", "Edit", "Link a sign-in", "Archive"]],
    [["Put in a truck", "Edit", "Unlink the sign-in", "Archive"]],
    [["Use what is left", "Pay some back", "Void"]],
    [["Approve", "Add an adjustment", "Dates and notes", "Download", "Delete"]],
    [["Fill in what is missing", "Hold for the next one"]],
  ])("differs between neighbours: %j", (words) => {
    const icons = words.map(lookOf).filter(Boolean);
    expect(new Set(icons).size).toBe(icons.length);
  });
});
