import { OllieApiError, OllieNetworkError } from "@olliefms/sdk";
import { describe, expect, it } from "vitest";
import { plain, tell } from "../src/problem.js";

const refusal = (body: object, status = 409) => new OllieApiError("loads.update", status, body);

describe("what a person is told", () => {
  it("is the server's sentence, without the call's name or the number", () => {
    expect(plain(refusal({ detail: "The books are closed through 2026-09-30" }))).toBe(
      "The books are closed through 2026-09-30.",
    );
    const e = refusal({ detail: "Taken.", errors: [{ path: "number", message: "Taken" }] });
    tell(e);
    expect(e.message).toBe("Taken.");
    // Told twice, as a read and the change that caused it both do.
    tell(e);
    expect(e.message).toBe("Taken.");
  });
  it("names the fields only where the sentence doesn't", () => {
    const errors = [{ path: "dueOn", message: "is before the bill" }];
    expect(plain(refusal({ detail: "One or more fields are invalid", errors }, 400))).toBe(
      "Check what you entered. dueOn: is before the bill",
    );
  });
  it("has words where the server had none", () => {
    expect(plain(refusal({}, 502))).toContain("Try again");
    expect(plain(new OllieNetworkError("loads.list", { cause: undefined }))).toContain("can't be reached");
    expect(plain("odd")).toBe("Something went wrong.");
  });
});
