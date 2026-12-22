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
  });
});
