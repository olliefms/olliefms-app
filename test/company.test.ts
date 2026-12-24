import { describe, expect, it } from "vitest";
import { companyOf, dress } from "../src/company.js";
import { contrast } from "../src/theme/theme.js";

const server = "https://api.example.com";
const logoUrl = `/brand/logo/${"0a".repeat(32)}.png`;

describe("the company shown before sign-in", () => {
  it("is what the server says", () => {
    const brand = { name: "Summit Freight", mainColor: "#b23a1e", logoUrl };
    expect(companyOf({ brand }, server)).toEqual({
      name: "Summit Freight",
      color: "#b23a1e",
      logo: server + logoUrl,
    });
  });

  it("is nobody until it has a name", () => {
    for (const answer of [{ brand: null }, null, {}, "no", { brand: { name: " " } }, { brand: { name: 3 } }])
      expect(companyOf(answer, server)).toBeNull();
  });

  it("leaves out a color or logo that is none", () => {
    const odd = { name: "Acme", mainColor: "red;}", logoUrl: "//elsewhere.example/a.png" };
    expect(companyOf({ brand: odd }, server)).toEqual({ name: "Acme" });
  });

  it("has a menu color of its own where it chose one", () => {
    const brand = { name: "Red Mesa", mainColor: "#d3202f", menuColor: "#1d2f66", logoUrl: null };
    expect(companyOf({ brand }, server)).toEqual({ name: "Red Mesa", color: "#d3202f", menu: "#1d2f66" });
    expect(dress("#d3202f", "#1d2f66")).toMatchObject({ "--band": "#1d2f66", "--button": "#d3202f" });
    expect(dress("#d3202f")).toMatchObject({ "--band": "#d3202f" });
  });

  it("has words that can be read on any color", () => {
    for (let n = 0; n < 16 ** 3; n++) {
      const color = `#${n.toString(16).padStart(3, "0").replace(/./g, "$&$&")}`;
      const words = (dress(color) as Record<string, string>)["--on-button"] ?? "";
      if (contrast(words, color) < 4.5) expect.fail(color);
    }
  });
});
