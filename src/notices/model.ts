import type { Result } from "@olliefms/sdk";
import type { Me } from "../auth/session.js";
import { type Section, sectionsFor } from "../sections.js";

export type Notice = Result<"notifications.list">["items"][number];
export type Choice = Result<"notifications.settings">["items"][number];

/** Where the server's own paths are in this app. What isn't here has no page, and opens the list instead. */
const PLACES: [RegExp, string][] = [
  [/^\/(trips|expenses)\/([\w-]+)$/, "/$1/$2"],
  [/^\/(drivers|trucks|trailers)\/([\w-]+)$/, "/fleet/$1/$2"],
  [/^\/compliance\/records\/([\w-]+)$/, "/compliance/records/$1"],
  [/^\/maintenance\/defects\/([\w-]+)$/, "/maintenance/defects/$1"],
  [/^\/invoices\/([\w-]+)$/, "/billing/invoices/$1"],
  [/^\/factoring\/schedules\/([\w-]+)$/, "/billing/factoring/$1"],
  [/^\/settlements\/([\w-]+)$/, "/driver-pay/statements/$1"],
  [/^\/escrow-accounts\/[\w-]+$/, "/driver-pay"],
  [/^\/settings\/webhooks\/([\w-]+)$/, "/notifications/webhooks/$1"],
  [/^\/ifta\/returns\/(\d{4}-Q[1-4])$/, "/fuel-tax/returns/$1"],
];

/** The page to open for a notification, among those this person has. The path is never followed as it is. */
export function pageOf(
  about: { path?: string | null; entityKind?: string | null; entityId?: string | null },
  me: Pick<Me, "scopes" | "scopePrefix">,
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
  return page && (page.startsWith("/notifications/") || sectionsFor(me).some(has)) ? page : undefined;
}

const TYPES: [string, Record<string, string>][] = [
  [
    "Trips",
    {
      "stop.running_late": "A trip is running late",
      "check_call.delayed": "A driver reports a delay",
      "check_call.issue": "A driver reports a problem",
      "trip.dispatched": "You are given a trip",
      "trip.changed": "Your trip changes",
    },
  ],
  [
    "Trucks and trailers",
    {
      "maintenance.defect_reported": "A driver reports a defect",
      "maintenance.due": "Service is due soon or overdue",
      "scale_ticket.overweight": "A truck weighs over a limit",
      "trailer.added_by_driver": "A driver adds a trailer you had no record of",
      "trailer.moved_by_driver": "A driver hooks a trailer that was on another truck",
    },
  ],
  ["Compliance", { "compliance.expiring": "A licence, permit, inspection or policy runs out soon" }],
  [
    "Money",
    {
      "invoice.delivery_failed": "An invoice couldn't be emailed",
      "receivables.follow_up": "It is time to follow up on an unpaid invoice",
      "factoring.recourse_due": "A factor may soon charge an invoice back",
      "factoring.submit_failed": "A schedule didn't reach the factor",
      "expense.reviewed": "An expense you entered is reviewed",
      "settlement.approved": "Your pay statement is ready",
      "settlement.pay_due": "A leased driver's pay is due",
      "escrow.interest_due": "Escrow interest is to be posted",
      "escrow.return_due": "A former driver's escrow is to be returned",
      "ifta.due": "A fuel tax return is due",
    },
  ],
];
const KNOWN = TYPES.flatMap(([, types]) => Object.keys(types));
const OTHER: Record<string, string> = { "webhook.disabled": "A webhook of yours is turned off" };

export interface Kind {
  type: string;
  label: string;
  choice: Choice;
}
/** What a person can hear about, in groups. A module's own types come last, in the server's words. */
export function kindsOf(choices: Choice[]): [group: string, kinds: Kind[]][] {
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
