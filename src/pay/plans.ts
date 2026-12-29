import type { Body, Result } from "@olliefms/sdk";
import type { FleetGroup } from "../fleet/groups.js";
import type { Driver } from "../fleet/model.js";
import { minimumSays } from "./minimumPay.js";
import { METHODS, RATES, type Rates, rateSays, type Schedule, scheduleSays, USED } from "./model.js";
import { fundingSays, termsSay } from "./perDiem.js";

export type PayPlan = Result<"payPlans.get">;
export type Preview = Body<"payPlans.preview">;
export type Effect = Result<"payPlans.preview">["drivers"][number];
type Sums = Effect["before"];

/** The plan that pays a driver: their own, else their fleet's, else the company's. */
export function planOf(
  driver: Partial<Pick<Driver, "payPlanId" | "fleetId">>,
  fleets: FleetGroup[] | null | undefined,
  plans: PayPlan[] | null | undefined,
): PayPlan | undefined {
  // Who may not see it is sent none, which isn't the same as null.
  if (driver.payPlanId === undefined) return undefined;
  const fleet = driver.fleetId ? fleets?.find(({ id }) => id === driver.fleetId) : undefined;
  // Without their fleet nobody can say that it has no plan.
  if (!driver.payPlanId && driver.fleetId && !fleet) return undefined;
  const id = driver.payPlanId ?? fleet?.payPlanId;
  return plans?.find((plan) => (id ? plan.id === id : plan.isDefault));
}

/** How a plan pays, in a few words: "Per mile, $0.60". */
export function paidSays(rates: Rates | undefined): string {
  if (!rates) return "";
  const method = rates.payMethod ?? "per_mile";
  const [first] = USED[method];
  const value = first && rates[first];
  return first && typeof value === "number"
    ? `${METHODS[method]}, ${rateSays(first, value)}`
    : `${METHODS[method]}, no rate set`;
}
export const paysWhen = (schedule: Schedule | null): string =>
  schedule ? scheduleSays(schedule) : "Not set";

const changed = (label: string, was: string, now: string) =>
  was === now ? label : `${label}: ${was} → ${now}`;

/** What trips pay beside per diem. */
const tripsPay = ({ perDiem }: Sums): string =>
  !perDiem || perDiem.method === "none" || perDiem.funding === "on_top" ? "Full rates" : fundingSays(perDiem);

/** What a change does to one driver's pay, a line for each part of it. */
export function effectSays({ changed: parts, before, after }: Effect): string[] {
  const rates = () => {
    const method = (sums: Sums) => sums.payRates.payMethod ?? "per_mile";
    if (method(before) !== method(after))
      return [`Paid: ${paidSays(before.payRates)} → ${paidSays(after.payRates)}`];
    const says = (sums: Sums, rate: keyof typeof RATES) => {
      const value = sums.payRates[rate];
      return typeof value === "number" ? rateSays(rate, value) : "not set";
    };
    const lines = USED[method(after)].flatMap((rate) => {
      const [was, now] = [says(before, rate), says(after, rate)];
      return was === now ? [] : [changed(RATES[rate].label, was, now)];
    });
    // One that doesn't count for how they are paid.
    return lines.length ? lines : ["Rates not in use"];
  };
  const says = {
    payRates: rates,
    paySchedule: () => [changed("Pay schedule", paysWhen(before.paySchedule), paysWhen(after.paySchedule))],
    perDiem: () => {
      const [was, now] = [termsSay(before.perDiem ?? {}), termsSay(after.perDiem ?? {})];
      const [tripsWere, tripsAre] = [tripsPay(before), tripsPay(after)];
      return [
        ...(was !== now ? [changed("Per diem", was, now)] : []),
        ...(tripsWere !== tripsAre ? [changed("Trip pay", tripsWere, tripsAre)] : []),
        ...(was === now && tripsWere === tripsAre ? ["Per diem terms"] : []),
      ];
    },
    minimumPay: () => [changed("Minimum pay", minimumSays(before.minimumPay), minimumSays(after.minimumPay))],
  };
  return parts.flatMap((part) => says[part]());
}

/** Whether somebody would lose days away that aren't paid yet. */
export const losesDays = (effects: Effect[]): boolean =>
  effects.some(
    ({ before, after }) =>
      (before.perDiem?.method ?? "none") !== "none" && (after.perDiem?.method ?? "none") === "none",
  );
