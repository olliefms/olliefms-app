import type { Result } from "@olliefms/sdk";
import { OllieApiError } from "@olliefms/sdk";
import type { QueryClient } from "@tanstack/react-query";
import { featureSays } from "./model.js";

export type Feature = Result<"settings.features.get">["features"][number];

/**
 * What has to change along with a feature: going off, whatever is on and needs it; going on, whatever it
 * needs and is off. The feature itself is not in it.
 */
export function along(features: Feature[], feature: Feature): Feature[] {
  const on = feature.on;
  const found = new Set<Feature>();
  const follow = (one: Feature) => {
    for (const name of on ? one.neededBy : one.needs) {
      const other = features.find((f) => f.name === name);
      if (!other || other.on !== on || other === feature || found.has(other)) continue;
      found.add(other);
      follow(other);
    }
  };
  follow(feature);
  return features.filter((one) => found.has(one));
}

/** "Factoring and Accounting", "A, B and C". */
export const listOf = (names: string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const LEFT: Record<string, [one: string, more: string]> = {
  invoices_unpaid: ["unpaid invoice", "unpaid invoices"],
  invoices_factored: ["open invoice with a factor", "open invoices with a factor"],
  schedules_not_funded: ["schedule not funded", "schedules not funded"],
  expenses_to_review: ["expense to review", "expenses to review"],
  settlements_draft: ["draft pay statement", "draft pay statements"],
  settlements_unpaid: ["unpaid pay statement", "unpaid pay statements"],
  escrow_held: ["escrow account with a balance", "escrow accounts with a balance"],
  bills_unpaid: ["unpaid bill", "unpaid bills"],
  returns_not_filed: ["return not filed", "returns not filed"],
  defects_open: ["open defect", "open defects"],
  maintenance_open: ["open work order", "open work orders"],
  compliance_records: ["active record", "active records"],
  loads_shared: ["load being tracked", "loads being tracked"],
};
/** What is unfinished in some features, each thing once: "3 unpaid invoices, 1 draft pay statement". */
export function leftIn(features: Feature[]): string[] {
  const counts = new Map(features.flatMap(({ unfinished }) => unfinished.map((u) => [u.what, u.count])));
  return [...counts].map(([what, count]) => {
    const words = LEFT[what]?.[count === 1 ? 0 : 1] ?? what.replace(/_/g, " ");
    return `${count.toLocaleString("en-US")} ${words}`;
  });
}

/** What else to know before turning one off, where it isn't plain from what it is. */
const THEN: Record<string, string> = {
  compliance:
    "Permits and insurance no longer hold back a dispatch. Licenses, medical cards, registrations and annual inspections still do.",
  maintenance:
    "Overdue service no longer warns at dispatch. The law still requires maintenance records: keep them elsewhere.",
  hours_of_service: "Dispatch no longer warns when a driver is short of hours.",
  tracking: "Customers' links show tracking as paused, and work again when it's back on.",
  driver_pay: "Return any escrow first.",
};
export const thenSays = (features: Feature[]): string[] =>
  features.flatMap(({ name }) => (Object.hasOwn(THEN, name) ? [THEN[name] as string] : []));

/** Why the server turned a switch down, in the app's words. */
export function whyNot(e: Error, asked: Feature[]): string {
  if (!(e instanceof OllieApiError)) return e.message;
  if (e.code === "feature-in-use")
    return "Factoring is in use. Set factored customers to direct billing, then collect their open invoices or remove the factor from them.";
  if (e.code === "feature-needed") {
    // Somebody else switched one meanwhile. The page has just been read again.
    const names = asked.map(({ name }) => featureSays(name));
    return `${listOf(names)} ${names.length > 1 ? "depend" : "depends"} on another feature that was just changed. Close this and try again.`;
  }
  return e.message;
}

/** After a refusal because a feature was switched off since: reads what is on again, and the pages follow. */
export function noteSwitched(queries: QueryClient, e: unknown) {
  if (e instanceof OllieApiError && e.code === "feature-off")
    void queries.invalidateQueries({ queryKey: ["me"] }, { cancelRefetch: false });
}
