import { describe, expect, it } from "vitest";
import type { Me } from "../src/auth/session.js";
import {
  blockedBy,
  failureSays,
  importNeedsSignIn,
  importWarning,
  joinsOf,
  owed,
  paySays,
  type Run,
  remarks,
  type State,
  sendCommand,
  unknownTables,
  v2Names,
} from "../src/v2import/model.js";

const trial = (more: object = {}) =>
  ({
    id: "t",
    kind: "trial",
    status: "succeeded",
    createdAt: "2026-12-24T01:00:00.000Z",
    options: { payFrom: "none" },
    summary: { unsettled: { count: 3, amount: 10 } },
    ...more,
  }) as Run;
const state = (more: object = {}) =>
  ({
    imported: false,
    upload: { complete: true, startedAt: "2026-12-24T00:00:00.000Z" },
    runs: [trial()],
    ...more,
  }) as State;

describe("a trial run that worked", () => {
  it("can be imported as it is", () => {
    expect(blockedBy(trial(), state())).toBeUndefined();
  });
  it("waits for the choice about driver pay, if there is any", () => {
    expect(blockedBy(trial({ options: { payFrom: null } }), state())).toMatch(
      /^First choose which driver pay/,
    );
    const none = { options: { payFrom: null }, summary: { unsettled: { count: 0, amount: 0 } } };
    expect(blockedBy(trial(none), state())).toBeUndefined();
  });
  it("is out of date once an import went through after it", () => {
    const later = trial({ kind: "import", createdAt: "2026-12-24T02:00:00.000Z" });
    expect(blockedBy(trial(), state({ runs: [later, trial()] }))).toMatch(/after this trial run/);
    expect(blockedBy(trial(), state({ runs: [{ ...later, status: "failed" }, trial()] }))).toBeUndefined();
    const earlier = { ...later, createdAt: "2026-12-24T00:00:00.000Z" };
    expect(blockedBy(trial(), state({ runs: [trial(), earlier] }))).toBeUndefined();
  });
  it("needs the export, all of it, and no other run", () => {
    expect(blockedBy(trial(), state({ upload: null }))).toMatch(/deleted/);
    expect(blockedBy(trial(), state({ upload: { complete: false } }))).toMatch(/isn't complete/);
    expect(blockedBy(trial(), state({ runs: [trial({ status: "queued" })] }))).toMatch(/in progress/);
    const sentLater = { complete: true, startedAt: "2026-12-24T01:30:00.000Z" };
    expect(blockedBy(trial(), state({ upload: sentLater }))).toMatch(/^Another export was sent/);
  });
});

it("says why a run failed in the page's words", () => {
  const says = (reason: string, detail: string) => failureSays({ failure: { reason, detail } });
  expect(says("already-imported", "x; replace takes it out")).toMatch(/“Replace the earlier import”/);
  expect(
    says("changed-since-import", "imported records have been changed since (load, trip); discardChanges"),
  ).toBe(
    "Imported records were changed since (load, trip). To import anyway, start a trial run with “Discard changes made since” selected.",
  );
  expect(says("not-empty", "this company already has records")).toBe("This company already has records.");
  expect(failureSays({ failure: null })).toBe("");
});

it("says which driver pay is still owed", () => {
  const today = "2026-12-24";
  expect([null, "none", "all", "2026-12-13"].map((from) => paySays(from, today))).toEqual([
    "Not chosen",
    "None still owed",
    "All still owed",
    "Still owed from Sun, Dec 13",
  ]);
});

it("joins customers, leaving out empty lines", () => {
  expect(
    joinsOf([
      { from: " ACME Inc ", to: "Acme,  Inc." },
      { from: "", to: "" },
      { from: "acme  inc", to: "Acme" },
    ]),
  ).toEqual([{ from: "acme  inc", to: "Acme" }]);
});

it("suggests the names v2 has, not the ones an earlier run gave them", () => {
  const run = { options: { customerMap: [{ from: "ACME", to: "Acme Inc" }] } } as Run;
  const customers = [
    { name: "Acme Inc", loads: 2 },
    { name: "Lake Foods", loads: 1 },
  ];
  expect(v2Names(run, { customers })).toEqual(["ACME", "Lake Foods"]);
});

it("tells which driver pay is owed by the day chosen", () => {
  const days = ["2026-12-12", "2026-12-13"].map((on) => ({ on }));
  expect(days.map((pay) => owed(pay, "2026-12-13"))).toEqual([false, true]);
  expect(days.map((pay) => owed(pay, "none"))).toEqual([false, false]);
  expect(days.map((pay) => owed(pay, "all"))).toEqual([true, true]);
});

it("warns of changes that an import discards, whoever chose that", () => {
  const says = (replace: boolean, discardChanges: boolean) =>
    importWarning({ options: { replace, discardChanges } } as Run);
  expect(says(false, false)).toMatch(/^This can't be undone/);
  expect(says(true, false)).toMatch(/^The earlier import is taken out first\. This can't/);
  expect(says(true, true)).toContain("including changes made after this trial run");
});

it("finds the tables the export left out in the report's text", () => {
  const line = "v2 tables this tool does not know, not exported: fuel_cards, tolls";
  expect(unknownTables({ text: `Records\n\n${line}\n\nNever moved` })).toBe("fuel_cards, tolls");
  expect(unknownTables({ text: "Records" })).toBeUndefined();
});

it("puts the report's remarks together by what they are about", () => {
  const issue = (severity: "check" | "changed", code: string) => ({
    severity,
    code,
    what: "",
    record: "",
    v2Id: null,
  });
  const all = [issue("check", "address"), issue("changed", "text_file"), issue("check", "address")];
  expect(remarks(all, "check").map(([code, items]) => [code, items.length])).toEqual([["address", 2]]);
});

it("sends to the server's own address", () => {
  expect(sendCommand("https://acme.example.com/")).toBe(
    "npm start -- send ~/v2-export --to https://acme.example.com --no-trial",
  );
});

it("offers a new sign-in only where the server has the import and the person may be an owner", () => {
  const me = (...scopes: string[]) =>
    ({ scopePrefix: "olliefms:", scopes: scopes.map((s) => `olliefms:${s}`) }) as unknown as Me;
  const offered = ["olliefms:company:import"];
  expect(importNeedsSignIn(me("system:admin"), offered)).toBe(true);
  expect(importNeedsSignIn(me("system:admin"), undefined)).toBe(false);
  expect(importNeedsSignIn(me("system:admin"), ["olliefms:loads:read"])).toBe(false);
  expect(importNeedsSignIn(me("system:admin", "company:import"), offered)).toBe(false);
  expect(importNeedsSignIn(me("trips:read"), offered)).toBe(false);
});
