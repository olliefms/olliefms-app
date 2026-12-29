import { Fact, FactGroup, FactGroups } from "../ui/Facts.js";
import { METHODS, RATES, type Rate, type Rates, rateSays, USED } from "./model.js";

/** What is paid beside the trip itself. Many pay none of it, so what isn't set is named together. */
const EXTRAS: Rate[] = [
  "extraStopFee",
  "detentionRatePerHour",
  "freeDwellMinutes",
  "lateGraceMinutes",
  "tonuPay",
];

/** Rates as they count, each with where it comes from when it isn't one's own. */
export function RateFacts(props: { own: Rates; under?: Rates | undefined; whose?: "terminal" | "plan" }) {
  const { own, under, whose = "terminal" } = props;
  const method = own.payMethod ?? under?.payMethod ?? "per_mile";
  const rateOf = (rate: Rate) => own[rate] ?? under?.[rate];
  const extras = USED[method].filter((rate) => EXTRAS.includes(rate));
  const unset = extras.filter((rate) => typeof rateOf(rate) !== "number");
  const row = (rate: Rate) => {
    const value = rateOf(rate);
    return (
      <Fact key={rate} name={RATES[rate].label}>
        {typeof value === "number" ? rateSays(rate, value) : "Not set"}
        {own[rate] === null && typeof value === "number" && ` (${whose}'s)`}
      </Fact>
    );
  };
  return (
    <>
      <FactGroups>
        <FactGroup title="Trips">
          <Fact name="Paid">
            {METHODS[method]}
            {own.payMethod === null && under?.payMethod && ` (${whose}'s)`}
          </Fact>
          {USED[method].filter((rate) => !extras.includes(rate)).map(row)}
        </FactGroup>
        <FactGroup title="Extras">{extras.filter((rate) => !unset.includes(rate)).map(row)}</FactGroup>
      </FactGroups>
      {unset.length > 0 && (
        <p className="muted">
          Not set: {unset.map((rate, i) => (i ? low(RATES[rate].label) : RATES[rate].label)).join("; ")}
        </p>
      )}
    </>
  );
}

const low = (label: string) => (label === "TONU" ? label : label.charAt(0).toLowerCase() + label.slice(1));
