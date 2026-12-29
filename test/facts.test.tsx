// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { RATES, type Rates } from "../src/pay/model.js";
import { RateFacts } from "../src/pay/RateFacts.js";
import { Fact, FactGroup } from "../src/ui/Facts.js";

afterEach(cleanup);

const fact = (name: string) => screen.queryByText(name)?.nextElementSibling?.textContent;

it("leaves out what isn't known, but not a zero", () => {
  render(
    <FactGroup title="Miles">
      <Fact name="Loaded">{null}</Fact>
      <Fact name="Empty">{0}</Fact>
    </FactGroup>,
  );
  expect(fact("Loaded")).toBeUndefined();
  expect(fact("Empty")).toBe("0");
});

const none = Object.fromEntries(["payMethod", ...Object.keys(RATES)].map((name) => [name, null])) as Rates;

it("names the extras nobody set on one line, and still says a mile rate isn't set", () => {
  render(
    <RateFacts own={{ ...none, payMethod: "per_mile", extraStopFee: 0 }} under={{ ...none, tonuPay: 150 }} />,
  );
  expect(fact("Per loaded mile")).toBe("Not set");
  expect(fact("Extra stop (after two)")).toContain("$0.00");
  expect(fact("TONU")).toContain("(terminal's)");
  expect(screen.getByText(/^Not set: /).textContent).not.toMatch(/extra stop|TONU/i);
});
