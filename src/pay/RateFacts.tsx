import { METHODS, RATES, type Rates, rateSays, USED } from "./model.js";

/** Rates as they count, each with where it comes from when it isn't one's own. */
export function RateFacts(props: { own: Rates; under?: Rates | undefined; whose?: "terminal" | "plan" }) {
  const { own, under, whose = "terminal" } = props;
  const method = own.payMethod ?? under?.payMethod ?? "per_mile";
  return (
    <dl className="facts">
      <div>
        <dt>Paid</dt>
        <dd>
          {METHODS[method]}
          {own.payMethod === null && under?.payMethod && ` (${whose}'s)`}
        </dd>
      </div>
      {USED[method].map((rate) => {
        const value = own[rate] ?? under?.[rate];
        return (
          <div key={rate}>
            <dt>{RATES[rate].label}</dt>
            <dd>
              {typeof value === "number" ? rateSays(rate, value) : "Not set"}
              {own[rate] === null && typeof value === "number" && ` (${whose}'s)`}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
