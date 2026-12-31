import type { Result } from "@olliefms/sdk";
import { type Asker, type Section, sectionsWithPast } from "../sections.js";

export type Notice = Result<"notifications.list">["items"][number];
export type Choice = Result<"notifications.settings">["items"][number];

/** Where the server's own paths are in this app. What isn't here has no page, and opens the list instead. */
const PLACES: [RegExp, string][] = [
  [/^\/(trips|expenses)\/([\w-]+)$/, "/$1/$2"],
  [/^\/expenses$/, "/expenses"],
  [/^\/bonuses$/, "/driver-pay/bonuses"],
  [/^\/drivers\/([\w-]+)\/bonuses$/, "/driver-pay/drivers/$1"],
  [/^\/(drivers|trucks|trailers)\/([\w-]+)$/, "/fleet/$1/$2"],
  [/^\/facilities\/([\w-]+)$/, "/facilities/$1"],
  [/^\/compliance\/records\/([\w-]+)$/, "/compliance/records/$1"],
  [/^\/compliance\/leases\/([\w-]+)$/, "/compliance/leases/$1"],
  [/^\/maintenance\/(defects|inspections)\/([\w-]+)$/, "/maintenance/$1/$2"],
  [/^\/invoices\/([\w-]+)$/, "/billing/invoices/$1"],
  [/^\/factoring\/schedules\/([\w-]+)$/, "/billing/factoring/$1"],
  [/^\/settlements\/([\w-]+)$/, "/driver-pay/statements/$1"],
  [/^\/escrow-accounts\/[\w-]+$/, "/driver-pay"],
  [/^\/settings\/webhooks\/([\w-]+)$/, "/notifications/webhooks/$1"],
  [/^\/me\/(driver|permit-book)$/, "/me/$1"],
  [/^\/ifta\/returns\/(\d{4}-Q[1-4])$/, "/fuel-tax/returns/$1"],
];

/** The driver's own page where the server names one: it does for the driver a reminder is about, and nobody else. */
export function noticePage(notice: Notice, me: Asker): string | undefined {
  const { selfPath } = notice.payload;
  return (typeof selfPath === "string" && pageOf({ path: selfPath }, me)) || pageOf(notice, me);
}

/** The page to open for a notification, among those this person has. The path is never followed as it is. */
export function pageOf(
  about: { path?: string | null; entityKind?: string | null; entityId?: string | null },
  me: Asker,
): string | undefined {
  const { path, entityKind, entityId } = about;
  let page: string | undefined;
  if (
    /^\/maintenance\/due/.test(path ?? "") &&
    /^(truck|trailer)$/.test(entityKind ?? "") &&
    /^[\w-]+$/.test(entityId ?? "")
  )
    page = `/maintenance/${entityKind}s/${entityId}`;
  for (const [theirs, ours] of PLACES)
    if (!page && path && theirs.test(path)) page = path.replace(theirs, ours);
  const has = (section: Section) => page?.startsWith(`/${section.id}`);
  return page && (page.startsWith("/notifications/") || sectionsWithPast(me).some(has)) ? page : undefined;
}

const TYPES: [string, Record<string, string>][] = [
  [
    "Trips",
    {
      "stop.running_late": "Trip running late",
      "check_call.delayed": "Driver delay",
      "check_call.issue": "Driver problem",
      "trip.dispatched": "Trip assigned",
      "trip.changed": "Trip changed",
      "facility_tip.hazard": "Hazard at a stop ahead",
      "facility_tip.review": "Driver tip to review",
    },
  ],
  [
    "Trucks and trailers",
    {
      "maintenance.defect_reported": "Defect reported",
      "maintenance.inspection_defects": "Inspection defects",
      "maintenance.due": "Service due or overdue",
      "tablet.silent": "Truck tablet silent",
      "scale_ticket.overweight": "Overweight truck",
      "trailer.added_by_driver": "Trailer added by driver",
      "trailer.moved_by_driver": "Trailer taken from another truck",
    },
  ],
  ["Compliance", { "compliance.expiring": "Expiring licenses, permits, policies and leases" }],
  [
    "Billing and pay",
    {
      "invoice.delivery_failed": "Invoice email failed",
      "receivables.follow_up": "Invoice follow-up due",
      "factoring.recourse_due": "Factoring recourse due",
      "factoring.submit_failed": "Factoring schedule failed",
      "expense.reviewed": "Expense reviewed",
      "expense.reimbursed": "Expenses paid back",
      "settlement.approved": "Pay statement ready",
      "settlement.pay_due": "Leased driver pay due",
      "bonus.review_ready": "Bonuses to review",
      "bonus.approved": "Bonus approved",
      "escrow.interest_due": "Escrow interest due",
      "escrow.return_due": "Escrow return due",
      "ifta.due": "Fuel tax return due",
    },
  ],
];
/** The feature a type tells of, by the longest start of its name. What isn't here is never switched off. */
const TELLS: Record<string, string> = {
  "maintenance.": "maintenance",
  "maintenance.inspection_defects": "inspections",
  "scale_ticket.": "scale_tickets",
  "invoice.": "invoicing",
  "receivables.": "receivables",
  "factoring.": "factoring",
  "expense.": "expenses",
  "settlement.": "driver_pay",
  "escrow.": "driver_pay",
  "bonus.": "driver_pay",
  "ifta.": "ifta",
  "facility_tip.": "driver_tips",
};
const featureOf = (type: string): string | undefined => {
  const [start = ""] = Object.keys(TELLS)
    .filter((one) => type.startsWith(one))
    .sort((a, b) => b.length - a.length);
  return TELLS[start];
};
const KNOWN = TYPES.flatMap(([, types]) => Object.keys(types));
const OTHER: Record<string, string> = { "webhook.disabled": "Webhook turned off" };

export interface Kind {
  type: string;
  label: string;
  choice: Choice;
}
/** What a person can hear about, in groups. A module's own types come last, in the server's words. */
export function kindsOf(
  all: Choice[],
  on: (feature?: string) => boolean = () => true,
): [group: string, kinds: Kind[]][] {
  const choices = all.filter(({ type }) => on(featureOf(type)));
  const by = new Map(choices.map((choice) => [choice.type, choice]));
  const groups = TYPES.map(([group, types]): [string, Kind[]] => [
    group,
    Object.entries(types).flatMap(([type, label]) => {
      const choice = by.get(type);
      return choice ? [{ type, label, choice }] : [];
    }),
  ]);
  const rest = choices
    .filter(({ type }) => !KNOWN.includes(type))
    .map((choice) => ({ type: choice.type, label: kindSays(choice.type), choice }));
  return [...groups, ["Other", rest] as [string, Kind[]]].filter(([, kinds]) => kinds.length);
}
const inWords = (type: string) => {
  const words = type.replace(/[._]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};
/** A type in the words the choices use for it. */
export const kindSays = (type: string): string =>
  TYPES.map(([, types]) => types[type]).find(Boolean) ?? OTHER[type] ?? inWords(type);

/** The unread ones, newest first, that came after the last one dealt with. */
export const arrived = (list: Notice[] | undefined, upTo = 0): Notice[] =>
  (list ?? []).filter(({ id, readAt }) => id > upTo && !readAt);
