import { expect, it } from "vitest";
import { parseConfig } from "../src/config.js";

const origin = "https://fleet.example.com";
const map = {
  mapStyle: "https://tiles.openfreemap.org/styles/positron",
  mapStyleDark: "https://tiles.openfreemap.org/styles/dark",
  mapStyleAerial: `${origin}/aerial.json`,
};
const parse = (raw: unknown) => parseConfig(raw, origin);

it("needs nothing when the server shares the app's address", () => {
  expect(parse({})).toEqual({ server: origin, clientId: "olliefms-app", ...map });
});

it("takes every setting, and drops a slash after the server", () => {
  expect(
    parse({ server: "https://api.example.com/", clientId: "web", theme: "/themes/a/theme.json", scope: "x" }),
  ).toEqual({
    server: "https://api.example.com",
    clientId: "web",
    theme: `${origin}/themes/a/theme.json`,
    scope: "x",
    ...map,
  });
});

it.each([
  [null, "one object"],
  [[], "one object"],
  [{ server: 4 }, '"server" must be text'],
  [{ server: "api.example.com" }, "not a web address"],
  [{ server: "http://api.example.com" }, "https://"],
  [{ server: "https://api.example.com?x=1" }, "plain address"],
  [{ theme: "https://elsewhere.example/theme.json" }, "own address"],
  [{ mapStyle: "http://maps.example.com/style.json" }, '"mapStyle" must start with https://'],
])("refuses %j", (raw, reason) => {
  expect(() => parse(raw)).toThrow(reason);
});

it("knows the driver app's address, unless this address has no company in it", () => {
  expect(parse({ driverApp: "https://acme.driver.example.com" }).driverApp).toBe(
    "https://acme.driver.example.com/",
  );
  expect(parse({ driverApp: "" })).not.toHaveProperty("driverApp");
  expect(parse({ driverApp: origin })).not.toHaveProperty("driverApp");
  expect(parse({ driverApp: "https://.driver.example.com" })).not.toHaveProperty("driverApp");
});

it.each([
  ["driver.example.com", '"driverApp" must start with https://'],
  ["http://driver.example.com", '"driverApp" must start with https://'],
  ["javascript:alert(1)", '"driverApp" must start with https://'],
  ["https://{tenant}.driver.example.com", "has to fill in https://{tenant}"],
])("opens without the driver app at %s, and says what is wrong", (driverApp, reason) => {
  const config = parse({ driverApp });
  expect(config).not.toHaveProperty("driverApp");
  expect(config.problem).toContain(reason);
});

it("opens with a setting it doesn't know, and names it", () => {
  expect(parse({ sever: "https://a.example" }).unknown).toEqual(["sever"]);
});

it("allows http for a server on this computer", () => {
  expect(parse({ server: "http://localhost:3000" }).server).toBe("http://localhost:3000");
});

it("uses an install's one map style in light and dark, from anywhere or from beside the app", () => {
  const own = `${origin}/themes/map.json`;
  expect(parse({ mapStyle: "/themes/map.json" })).toMatchObject({ mapStyle: own, mapStyleDark: own });
  expect(parse({ mapStyle: "", mapStyleDark: "https://m.example/dark" })).toMatchObject({
    mapStyle: map.mapStyle,
    mapStyleDark: "https://m.example/dark",
  });
});

it("offers the built-in aerial photos only beside the built-in map, unless told", () => {
  expect(parse({ mapStyle: "https://m.example/style" }).mapStyleAerial).toBeUndefined();
  expect(parse({ mapStyleAerial: "none" }).mapStyleAerial).toBeUndefined();
  expect(parse({ mapStyle: "https://m.example/style", mapStyleAerial: "/aerial.json" })).toMatchObject({
    mapStyleAerial: map.mapStyleAerial,
  });
});
