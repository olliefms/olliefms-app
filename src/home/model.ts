import type { Result } from "@olliefms/sdk";
import type { Item } from "../attention/attention.js";
import { tabletWords, tripWords } from "../attention/attention.js";
import { billingWords } from "../billing/model.js";
import { complianceWords, type HolderKind, holderPath } from "../compliance/model.js";
import { CATEGORIES, type Category } from "../expenses/model.js";
import { fleetPath } from "../fleet/model.js";
import { loadWords, money } from "../loads/model.js";
import { maintenanceWords, unitPath } from "../maintenance/model.js";
import { periodSays } from "../pay/model.js";
import { dayFull, dayOf } from "../time.js";
import { crew, currentStop, isAt, isOpen, running, type Tone, type Trip } from "../trips/model.js";

export type Figures = Result<"performance.get">;
export type Part = Figures["current"];

/** What a kind is called when several are said in one line: one, and more of them. */
const KINDS: Record<string, [string, string]> = {
  trip_late: ["late trip", "late trips"],
  trip_hours_short: ["trip short on hours", "trips short on hours"],
  trip_silent: ["trip with no recent contact", "trips with no recent contact"],
  trip_unassigned: ["trip with no truck or driver", "trips with no truck or driver"],
  trip_held: ["truck held at a stop", "trucks held at a stop"],
  trip_unconfirmed: ["trip change not confirmed", "trip changes not confirmed"],
  trip_miles_missing: ["trip missing miles", "trips missing miles"],
  tablet_silent: ["truck tablet with no contact", "truck tablets with no contact"],
  load_uncovered: ["unassigned load", "unassigned loads"],
  load_papers_missing: ["load missing documents", "loads missing documents"],
  load_rate_missing: ["load with no charges", "loads with no charges"],
  load_ready_to_invoice: ["load ready to invoice", "loads ready to invoice"],
  invoice_overdue: ["overdue invoice", "overdue invoices"],
  invoice_short_paid: ["short-paid invoice", "short-paid invoices"],
  load_not_on_statement: ["load not on a carrier statement", "loads not on a carrier statement"],
  maintenance_overdue: ["overdue service", "overdue services"],
  maintenance_due_soon: ["service due soon", "services due soon"],
  defect_open: ["open defect", "open defects"],
  compliance_expired: ["expired document", "expired documents"],
  compliance_expiring: ["document expiring soon", "documents expiring soon"],
  ifta_return_due: ["fuel tax return due", "fuel tax returns due"],
  trip_dispatch_due: ["trip to dispatch", "trips to dispatch"],
  invoice_unsent: ["unsent invoice", "unsent invoices"],
  expense_to_review: ["expense to review", "expenses to review"],
  settlement_to_approve: ["pay statement to review", "pay statements to review"],
  settlement_to_pay: ["pay statement to pay", "pay statements to pay"],
  bonus_to_review: ["bonus to review", "bonuses to review"],
  bill_due: ["bill due", "bills due"],
  bank_lines_to_match: ["bank account to match", "bank accounts to match"],
  trailer_to_check: ["driver-added trailer to review", "driver-added trailers to review"],
  tip_to_review: ["stop tip to review", "stop tips to review"],
};

/** What one comes to, where it isn't what is still owed. */
const SUMS: Record<string, (facts: Item["facts"]) => number | undefined> = {
  load_ready_to_invoice: ({ amount }) => amount,
  expense_to_review: ({ cost }) => cost,
  settlement_to_pay: ({ cost }) => cost,
  bonus_to_review: ({ cost }) => cost,
  bill_due: ({ cost }) => cost,
};

/** The most of one kind that are listed one by one. */
const EACH = 4;

export interface Together {
  kind: string;
  section: Item["section"];
  count: number;
  /** Others of the kind are listed above. */
  more: boolean;
  /** The one there is, where there is just one: its line leads straight to it. */
  only?: Item;
  /** What they come to, where every one of them has a sum. */
  amount?: number;
}

/**
 * What can't wait, one by one, and the rest a line for each kind. Every item is in just one of the two, so
 * together they come to what the menu counts.
 */
export function sorted(items: Item[]): { now: Item[]; rest: Together[] } {
  const now: Item[] = [];
  const rest = new Map<string, Item[]>();
  const listed = new Map<string, number>();
  for (const item of items) {
    const already = listed.get(item.kind) ?? 0;
    if (item.urgency === "now" && already < EACH) {
      now.push(item);
      listed.set(item.kind, already + 1);
    } else rest.set(item.kind, [...(rest.get(item.kind) ?? []), item]);
  }
  return {
    now,
    rest: [...rest].map(([kind, all]) => {
      const sums = all.map(({ facts }) => SUMS[kind]?.(facts) ?? facts.balance);
      const known = sums.filter((sum) => sum !== undefined && sum !== null);
      return {
        kind,
        section: (all[0] as Item).section,
        count: all.length,
        more: listed.has(kind),
        ...(all.length === 1 && { only: all[0] as Item }),
        ...(known.length === all.length && { amount: known.reduce((a, b) => a + b, 0) }),
      };
    }),
  };
}

export const togetherSays = ({ kind, count, more }: Together): string => {
  const [one, several] = KINDS[kind] ?? ["other to look at", "others to look at"];
  return `${count} ${more ? "more " : ""}${count === 1 ? one : several}`;
};

const sum = ({ facts }: Item) => (facts.cost === undefined ? "" : `, ${money(facts.cost)}`);
const spentOn = ({ facts }: Item) => CATEGORIES[facts.category as Category] ?? "Expense";

/** What the one item of a kind is called beside its line. */
export const labelOf = (item: Item): string => {
  const { subject, related, facts } = item;
  switch (item.kind) {
    case "expense_to_review":
      return facts.vendor ?? spentOn(item);
    case "bonus_to_review":
      return related[0]?.label ?? subject.label;
    case "bill_due":
      return facts.vendor ?? subject.label;
    case "bank_lines_to_match":
      return `${subject.label}, ${facts.lines} line${facts.lines === 1 ? "" : "s"}`;
    default:
      return subject.label;
  }
};

/** An item in its own section's words, and the page it is about. */
export function lineOf(
  item: Item,
  trips: Map<string, Trip>,
  today: string,
  now: number,
): { to: string; title: string; tone: Tone; facts: string[] } {
  const { subject, related } = item;
  if (item.kind === "tablet_silent") {
    const { trip, title, facts } = tabletWords(item, now);
    return {
      to: trip ? `/trips/${trip.id}` : "/settings/tablets",
      title,
      tone: trip ? "watch" : "quiet",
      facts: facts.filter((fact): fact is string => !!fact),
    };
  }
  switch (item.section) {
    case "trips": {
      const trip = trips.get(subject.id);
      const { title, tone, more } = tripWords(item, trip, now);
      // Who drives it is said already where they are what it waits for.
      const who =
        trip && item.kind !== "trip_unconfirmed" && trip.drivers.length ? `, ${crew(trip.drivers)}` : "";
      return { to: `/trips/${subject.id}`, title, tone, facts: [`${subject.label}${who}.`, more] };
    }
    case "loads": {
      const { title, tone, more } = loadWords(item, undefined, now);
      return { to: `/loads/${subject.id}`, title, tone, facts: [more] };
    }
    case "billing": {
      const { title, tone, more } = billingWords(item, today, now);
      const customer = related.find(({ type }) => type === "customer")?.label;
      return {
        to: subject.type === "load" ? `/loads/${subject.id}` : `/billing/invoices/${subject.id}`,
        title,
        tone,
        facts: [customer ? `${customer}.` : "", more],
      };
    }
    case "maintenance": {
      const { title, tone, more } = maintenanceWords(item, today);
      const kind = subject.type === "trailer" ? "trailer" : "truck";
      return {
        to:
          item.kind === "defect_open"
            ? `/maintenance/defects/${subject.id}`
            : unitPath({ kind, id: subject.id }),
        title,
        tone,
        facts: [more],
      };
    }
    case "expenses": {
      const driver = related.find(({ type }) => type === "driver")?.label;
      const { cost, vendor } = item.facts;
      return {
        to: `/expenses/${subject.id}`,
        title: `${spentOn(item)}${cost === undefined ? "" : `, ${money(cost)}`}`,
        tone: "watch",
        facts: [driver ? `${driver}.` : "", vendor ? `${vendor}.` : ""],
      };
    }
    case "driver_pay": {
      const { periodStart, periodEnd, dueOn } = item.facts;
      const bonus = item.kind === "bonus_to_review";
      const draft = item.kind === "settlement_to_approve";
      const past = !!dueOn && dueOn < today;
      return {
        to: bonus ? "/driver-pay/bonuses" : `/driver-pay/statements/${subject.id}`,
        title: `${labelOf(item)}: ${bonus ? "bonus" : "pay statement"} to ${bonus || draft ? "review" : "pay"}${sum(item)}`,
        tone: past ? "bad" : "watch",
        facts: [
          periodStart && periodEnd ? `${periodSays({ periodStart, periodEnd }, today)}.` : "",
          dueOn ? `${past ? "Pay date was" : "Pay date"} ${dayFull(dueOn, today)}.` : "",
        ],
      };
    }
    case "accounting": {
      if (item.kind === "bank_lines_to_match")
        return {
          to: `/accounting/bank/${subject.id}`,
          title: labelOf(item),
          tone: "watch",
          facts: ["To match."],
        };
      const dueOn = item.facts.dueOn ?? today;
      const late = dueOn < today;
      return {
        to: `/accounting/bills/${subject.id}`,
        title: `${labelOf(item)} bill ${late ? "late" : "due"}${sum(item)}`,
        tone: late ? "bad" : "watch",
        facts: [`${subject.label}.`, `${late ? "Was due" : "Due"} ${dayFull(dueOn, today)}.`],
      };
    }
    case "equipment":
      return {
        to: fleetPath("trailer", subject.id),
        title: `Trailer ${subject.label} added by a driver`,
        tone: "watch",
        facts: [],
      };
    case "facilities":
      return { to: "/facilities", title: `Tip for ${subject.label} to review`, tone: "watch", facts: [] };
    default: {
      const { title, tone, more } = complianceWords(item, today);
      return {
        to:
          subject.type === "compliance_record"
            ? `/compliance/records/${subject.id}`
            : subject.type === "ifta_return"
              ? `/fuel-tax/returns/${subject.id}`
              : holderPath({ kind: subject.type as HolderKind, id: subject.id }),
        title,
        tone,
        facts: [more],
      };
    }
  }
}

/** How many of what a part's figures lack are not in the list: each item there counts on the day it was delivered. */
export function unlisted(
  lacking: number | undefined,
  kind: Item["kind"],
  items: Item[],
  { from, to }: Pick<Part, "from" | "to">,
  timeZone: string,
): number {
  const listed = items.filter(({ kind: its, facts }) => {
    if (its !== kind || !facts.deliveredAt) return false;
    const day = dayOf(Date.parse(facts.deliveredAt), timeZone);
    return from <= day && day <= to;
  });
  return Math.max(0, (lacking ?? 0) - listed.length);
}

/** What each truck is doing, counted once each. */
export function trucksNow(trucks: { id: string; outOfService: boolean }[], trips: Trip[]) {
  const counts = { moving: 0, stopped: 0, planned: 0, free: 0, out: 0 };
  const byTruck = new Map<string, Trip[]>();
  for (const trip of trips)
    if (trip.truck && isOpen(trip)) byTruck.set(trip.truck.id, [...(byTruck.get(trip.truck.id) ?? []), trip]);
  for (const { id, outOfService } of trucks) {
    const its = byTruck.get(id) ?? [];
    const under = its.filter(running);
    if (outOfService) counts.out++;
    else if (under.some((trip) => isAt(currentStop(trip)))) counts.stopped++;
    else if (under.length) counts.moving++;
    else if (its.length) counts.planned++;
    else counts.free++;
  }
  return counts;
}

const over = (a: number | undefined, b: number | undefined) => (a === undefined || !b ? undefined : a / b);

/** The figures that are worked out from others, each only where what it needs is there. */
export function ratios({ work, revenue, spending }: Part) {
  const miles = work && work.loadedMiles + work.emptyMiles;
  return {
    miles,
    empty: over(work?.emptyMiles, miles),
    pickups: over(work?.pickups.onTime, work?.pickups.of),
    deliveries: over(work?.deliveries.onTime, work?.deliveries.of),
    aMile: over(revenue?.total, miles),
    costAMile: over(spending?.total, miles),
  };
}

const MOST = 500;

/** A share as a percentage. Only all of something is 100%, and only none of it 0%. */
export function share(value: number): string {
  const percent = Math.round(value * 100);
  return `${value > 0 && value < 1 ? Math.min(99, Math.max(1, percent)) : percent}%`;
}

/** How a figure changed, in the fewest words. Nothing where there is nothing to compare with. */
export function changed(
  now: number | undefined,
  before: number | undefined,
  points = false,
): { up: boolean | null; by: string } | undefined {
  if (now === undefined || before === undefined || (!points && before <= 0)) return undefined;
  const by = Math.round((points ? now - before : now / before - 1) * 100);
  // Several times as much says that there was hardly anything before, not how the company did.
  if (!points && by > MOST) return undefined;
  return {
    up: by === 0 ? null : by > 0,
    by: points ? `${Math.abs(by)} pt${Math.abs(by) === 1 ? "" : "s"}` : `${Math.abs(by)}%`,
  };
}

const SHORT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
/** A number with room for only a few digits: 12.4K. */
export const short = (value: number): string => SHORT.format(value);

export const PERIODS = [
  { days: 7, every: 1, label: "7 days" },
  { days: 28, every: 7, label: "4 weeks" },
  { days: 91, every: 7, label: "13 weeks" },
] as const;
export type Period = (typeof PERIODS)[number];
export const periodOf = (asked: string | null): Period =>
  PERIODS.find(({ days }) => String(days) === asked) ?? PERIODS[1];
