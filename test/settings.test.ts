import { describe, expect, it } from "vitest";
import { fitting } from "../src/settings/logo.js";
import {
  areaGroups,
  areaSays,
  areasOf,
  covers,
  kindSays,
  privileges,
  programIn,
  rulesOf,
  type Setting,
  ticked,
  valueSays,
} from "../src/settings/model.js";

const PREFIX = "olliefms:";
const scopes = (...names: string[]) => names.map((name) => PREFIX + name);

describe("access in plain words", () => {
  it("makes one line for each kind of record", () => {
    const areas = areasOf(
      scopes("me:read", "trips:read:self", "loads:read", "loads:write", "loads:read:self", "loads:cancel"),
      PREFIX,
    );
    expect(areas.map((area) => [area.label, areaSays(area)])).toEqual([
      ["Loads", "View, edit, cancel"],
      ["Trips", "View (own only)"],
    ]);
  });
  it("still shows a scope it has no words for", () => {
    const areas = areasOf(scopes("parking:reserve", "loads:audit", "users:read"), PREFIX);
    expect(areas.map((area) => [area.label, areaSays(area)])).toEqual([
      ["Users and access", "View"],
      ["parking:reserve", "Allowed"],
      ["loads:audit", "Allowed"],
    ]);
  });
  it("puts them under the menu's headings, and a module's own last", () => {
    const areas = areasOf(
      scopes("parking:reserve", "users:read", "pay:read", "assets:read", "trips:read", "loads:read"),
      PREFIX,
    );
    expect(areaGroups(areas).map((group) => [group.title, group.areas.map((area) => area.key)])).toEqual([
      ["Operations", ["loads", "trips"]],
      ["Fleet", ["assets"]],
      ["Finance", ["pay"]],
      ["Administration", ["users", "olliefms:parking:reserve"]],
    ]);
  });
  it("tells what is for one's own records from what is for all", () => {
    const [trips] = areasOf(scopes("trips:read", "trips:read:self", "trips:write:self"), PREFIX);
    expect(trips && areaSays(trips)).toBe("View; own only: edit");
  });
  it("never gives changing without seeing", () => {
    const [see, change] = scopes("loads:read", "loads:write");
    const [area] = areasOf([see ?? "", change ?? ""], PREFIX);
    if (!area?.can[0] || !area.can[1]) throw new Error("no loads");
    expect(ticked([], area, area.can[1], true).sort()).toEqual([see, change]);
    expect(ticked([see ?? "", change ?? "", "other"], area, area.can[0], false)).toEqual(["other"]);
    expect(ticked([see ?? "", change ?? ""], area, area.can[1], false)).toEqual([see]);
  });
  it("names the two that move all of a company's records, and warns about them", () => {
    const both = scopes("company:import", "company:export");
    const [area] = areasOf(both, PREFIX);
    expect(area && [area.label, areaSays(area)]).toEqual([
      "All company records",
      "Import from OllieFMS v2, export",
    ]);
    expect(
      privileges([...both, ...scopes("trips:write", "system:admin", "users:write")], PREFIX),
    ).toHaveLength(4);
    expect(privileges(scopes("company:import"), PREFIX)).toEqual(["replace the company's records"]);
    expect(privileges(scopes("trips:write", "users:read"), PREFIX)).toEqual([]);
  });
  it("covers a scope for one's own records with the one for all", () => {
    expect(covers(scopes("trips:read"), scopes("trips:read:self", "trips:read"))).toBe(true);
    expect(covers(scopes("trips:read:self"), scopes("trips:read"))).toBe(false);
    expect(covers(scopes("trips:read"), scopes("system:admin"))).toBe(false);
  });
});

describe("the fleet's settings", () => {
  const setting = (name: string, effective: string): Setting => ({
    name: name as Setting["name"],
    summary: `about ${name}`,
    own: null,
    server: effective,
    effective,
  });
  const says = (name: string, value: string) => {
    const [row] = rulesOf([setting(name, value)])[0]?.rows ?? [];
    return valueSays(row?.rule, value);
  };
  it("says a value as people do", () => {
    expect(says("HOS_CYCLE", "70_8")).toBe("70 hours in 8 days");
    expect(says("MAINTENANCE_DUE_SOON_MILES", "1500")).toBe("1,500 miles");
    expect(says("MAINTENANCE_DUE_SOON_DAYS", "1")).toBe("1 day");
    expect(says("COMPLIANCE_NOTICE_DAYS", "30,7,0")).toBe("30, 7 and 0 days");
    expect(says("COMPLIANCE_NOTICE_DAYS", "14")).toBe("14 days");
  });
  it("keeps the ones it doesn't know, in the server's words", () => {
    const groups = rulesOf([setting("HOS_CYCLE", "70_8"), setting("NEW_ONE", "5")]);
    expect(groups.map(({ title }) => title)).toEqual(["Hours of service", "Other settings"]);
    expect(says("NEW_ONE", "5")).toBe("5");
  });
});

it("makes a logo smaller and keeps its shape", () => {
  expect(fitting(3000, 1500)).toEqual({ width: 1024, height: 512 });
  expect(fitting(200, 80)).toEqual({ width: 200, height: 80 });
  expect(fitting(9000, 2)).toEqual({ width: 1024, height: 1 });
});

it("names an agent by the host it comes from, since it chose its own name", () => {
  const says = (kind: Parameters<typeof kindSays>[0]["kind"], clientId: string) =>
    kindSays({ kind, clientId });
  expect(says("metadata", "https://claude.ai/oauth/client")).toBe("Agent from claude.ai");
  expect(says("metadata", "not an address")).toBe("Agent");
  expect(says("service", "https://claude.ai/oauth/client")).toBe("Service account");
});

it("finds the program a page is about, whatever its address holds", () => {
  for (const id of ["olliefms-app", "https://a.example/b%2Fc?d=%2F&e=1", "https://a.example/b/c.json"])
    expect(programIn(`/settings/programs/${encodeURIComponent(id)}`)).toBe(id);
  expect(programIn("/settings/programs/%zz")).toBe("");
});
