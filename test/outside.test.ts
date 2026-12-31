import { describe, expect, it } from "vitest";
import { entryOf } from "../src/history/model.js";
import { mismatch, webLink } from "../src/pay/outside.js";

describe("a payment outside a statement", () => {
  it("has to come to what its expenses do, to the cent", () => {
    expect(mismatch(822.1, 822.1)).toBe("");
    expect(mismatch(0.3, 0.1 + 0.2)).toBe("");
    expect(mismatch(822.1, 790.1)).toBe("Selected expenses come to $790.10, $32.00 less than was paid.");
    expect(mismatch(790.1, 822.1)).toBe("Selected expenses come to $822.10, $32.00 more than was paid.");
  });
  it("links its reference only where that is a web address", () => {
    expect(webLink("https://app.mercury.com/transactions/1")?.host).toBe("app.mercury.com");
    expect(webLink("Trace 0912")).toBeUndefined();
    expect(webLink("javascript:alert(1)")).toBeUndefined();
    expect(webLink("see https://bank.example")).toBeUndefined();
    expect(webLink("https://")).toBeUndefined();
    expect(webLink(null)).toBeUndefined();
  });
});

describe("the history of an expense paid back", () => {
  const paid = { id: "r", paidOn: "2026-09-16", method: "ach", reference: null, amount: 5 };
  const said = (before: object, after: object) =>
    entryOf(
      {
        id: "e",
        type: "expense.updated",
        entityKind: "expense",
        entityId: "x",
        occurredAt: "2026-12-31T12:00:00Z",
        payload: { category: "lodging", changed: ["reimbursement"], before, after },
      } as never,
      { kind: "trip", clientId: "app", invoices: false, billing: false } as never,
    );
  it("says so, both ways", () => {
    expect(said({ reimbursement: null }, { reimbursement: paid })?.title).toMatch(
      /paid back outside a statement$/,
    );
    expect(said({ reimbursement: paid }, { reimbursement: null })?.title).toMatch(
      /no longer marked paid back$/,
    );
    expect(said({ reimbursement: null }, { reimbursement: paid })?.lines).toEqual([]);
  });
  it("says only that it changed to whoever isn't shown the pay", () => {
    expect(said({}, {})?.lines).toEqual([{ label: "Reimbursement changed" }]);
  });
});
