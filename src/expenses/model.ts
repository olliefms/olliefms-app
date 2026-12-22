import type { Body, Result } from "@olliefms/sdk";
import { type DocumentType, money } from "../loads/model.js";
import { boxValue, daysBetween, momentOf } from "../time.js";
import type { Tone } from "../trips/model.js";

export type Expense = Result<"expenses.get">;
export type Category = Expense["category"];
export type Review = Body<"expenses.review">;

export const CATEGORIES: Record<Category, string> = {
  fuel: "Fuel",
  toll: "Toll",
  scale: "Scale",
  lumper: "Lumper",
  parking: "Parking",
  repair: "Repair",
  parts: "Parts",
  supplies: "Supplies",
  permit: "Permit",
  insurance: "Insurance",
  wash: "Wash",
  fuel_tax: "Fuel tax",
  other: "Something else",
};
export const STATUS: Record<Expense["status"], string> = {
  submitted: "Waiting for review",
  approved: "Approved",
  rejected: "Rejected",
  voided: "Voided",
};
export const PAID: Record<Expense["paidBy"], string> = {
  company: "The company",
  driver: "The driver, with their own money",
};
export const CARRIES: Record<Expense["chargeTo"], string> = { fleet: "The company", driver: "The driver" };
export const FUELS: Record<NonNullable<Expense["fuelType"]>, string> = {
  diesel: "Diesel",
  def: "DEF",
  reefer: "Reefer fuel",
  gasoline: "Gasoline",
};
export const UNITS: Record<NonNullable<Expense["unit"]>, string> = { gal: "Gallons", l: "Liters" };

/** What kind of paper backs an expense, as documents are filed. */
export const receiptType = (category: string): DocumentType =>
  (
    ({
      fuel: "fuel_receipt",
      toll: "toll_receipt",
      parking: "parking_receipt",
      lumper: "lumper_receipt",
      scale: "scale_ticket",
    }) as Partial<Record<string, DocumentType>>
  )[category] ?? "receipt";

const cents = (dollars: number): number => Math.round(dollars * 100);

type Judged = Pick<Expense, "paidBy" | "chargeTo" | "amount">;
/**
 * What a review does to the driver's pay: above zero they are paid back, below it they are charged.
 * `approved` is null when it is rejected.
 */
export function payChange({ paidBy, chargeTo, amount }: Judged, approved: number | null): number {
  const total = cents(amount);
  const allowed = approved === null ? 0 : cents(approved);
  if (paidBy === "driver") return chargeTo === "fleet" ? allowed / 100 : 0;
  // `|| 0` keeps a minus sign off nothing.
  return (chargeTo === "driver" ? -total : allowed - total) / 100 || 0;
}

/** That in words, for whoever decides. `before` is what an earlier decision did already. */
export function payWords(change: number, driver: string | undefined, before = 0): string {
  if (!driver) return "No driver is named, so nobody's pay changes.";
  if (!change)
    return before > 0
      ? `${driver} is no longer paid back ${money(before)}.`
      : before < 0
        ? `${money(-before)} is no longer taken off ${driver}'s pay.`
        : `${driver}'s pay doesn't change.`;
  const was = !before
    ? ""
    : before === change
      ? ", as before"
      : before > 0
        ? `, not paid back ${money(before)} as before`
        : `, not charged ${money(-before)} as before`;
  return change > 0
    ? `${driver} is paid back ${money(change)} on their next statement${was}.`
    : `${money(-change)} is taken off ${driver}'s next statement${was}.`;
}

/** What the decision an expense has now does to the driver's pay. */
export const payNow = (expense: Expense): number =>
  expense.status === "approved" || expense.status === "rejected"
    ? payChange(expense, expense.approvedAmount)
    : 0;

export function expenseSays(expense: Expense): { title: string; tone: Tone } {
  const { status, disposition, approvedAmount } = expense;
  if (status === "submitted") return { title: STATUS.submitted, tone: "watch" };
  if (status === "voided") return { title: STATUS.voided, tone: "quiet" };
  if (status === "rejected") return { title: STATUS.rejected, tone: "bad" };
  return disposition === "partial"
    ? { title: `${money(approvedAmount ?? 0)} approved`, tone: "watch" }
    : { title: STATUS.approved, tone: "good" };
}

/** The same toll or scale is paid twice a day by anybody who drives there and back. */
const REPEATS = new Set<Category>(["toll", "scale"]);
const same = (a: string | null, b: string | null): boolean =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Others that look like the same spending entered again: as much, within a day, and by the same driver or truck. */
export const lookalikes = (expense: Expense, among: Expense[]): Expense[] =>
  expense.status === "voided"
    ? []
    : among.filter(
        (other) =>
          other.id !== expense.id &&
          other.status !== "voided" &&
          other.status !== "rejected" &&
          other.category === expense.category &&
          cents(other.amount) === cents(expense.amount) &&
          Math.abs(daysBetween(other.incurredOn, expense.incurredOn)) <= 1 &&
          (same(other.paymentRef, expense.paymentRef)
            ? same(other.vendor, expense.vendor) || !REPEATS.has(expense.category)
            : !REPEATS.has(expense.category) &&
              ((!!other.driverId && other.driverId === expense.driverId) ||
                (!!other.truckId && other.truckId === expense.truckId) ||
                (!!other.trailerId && other.trailerId === expense.trailerId) ||
                same(other.vendor, expense.vendor))),
      );

/** What the gallons and their price come to, where that isn't what was paid. */
export function fuelGap(amount: number, quantity: number, unitPrice: number): number | undefined {
  const worked = Math.round(quantity * unitPrice * 100) / 100;
  if (!worked || !amount) return undefined;
  return Math.abs(worked - amount) > Math.max(1, amount * 0.02) ? worked : undefined;
}

export type Draft = Record<string, string>;
const TEXTS = ["vendor", "notes", "paymentRef", "jurisdiction", "fuelType", "unit"] as const;
const NUMBERS = ["quantity", "unitPrice", "odometer"] as const;
const LINKS = ["driverId", "truckId", "trailerId", "tripId", "loadId"] as const;
/** What only the office sets. */
const OFFICE = ["driverId", "loadId", "chargeTo", "billable"];
const FUEL = ["fuelType", "quantity", "unit", "unitPrice"];

export const draftOf = (expense: Expense, zone: string): Draft => ({
  category: expense.category,
  amount: String(expense.amount),
  paidBy: expense.paidBy,
  chargeTo: expense.chargeTo,
  billable: expense.billable ? "yes" : "",
  incurredOn: expense.incurredOn,
  time: expense.incurredAt ? boxValue(Date.parse(expense.incurredAt), zone).slice(11) : "",
  ...Object.fromEntries(
    [...TEXTS, ...NUMBERS, ...LINKS].map((name) => [name, String(expense[name] ?? "")] as const),
  ),
});

/**
 * What a form holds, as the server takes it: everything filled in, or against `was` only what changed.
 * The time of day is read on the fleet's clock, as the server reads the day.
 */
export function bodyOf(
  now: Draft,
  was: Draft | undefined,
  office: boolean,
  zone: string,
): Record<string, unknown> {
  const said = (name: string) => (now[name] ?? "").trim();
  // Fuel's own details go when it turns out not to be fuel.
  const held = (name: string) => (FUEL.includes(name) && said("category") !== "fuel" ? "" : said(name));
  const changed = (name: string) =>
    was ? held(name) !== (was[name] ?? "").trim() : !!held(name) || name === "billable";
  const body: Record<string, unknown> = {};
  for (const name of ["category", "paidBy", "incurredOn", "chargeTo"])
    if (changed(name) && said(name)) body[name] = said(name);
  if (changed("amount")) body.amount = Number(said("amount"));
  for (const name of [...TEXTS, ...LINKS]) if (changed(name)) body[name] = held(name) || null;
  for (const name of NUMBERS) if (changed(name)) body[name] = held(name) ? Number(held(name)) : null;
  if (changed("billable") && (was || said("billable"))) body.billable = !!said("billable");
  if (changed("time") || (was && changed("incurredOn") && said("time")))
    body.incurredAt = said("time")
      ? new Date(momentOf(said("incurredOn"), said("time"), zone)).toISOString()
      : null;
  // As the server keeps it, so that what comes back can be told from what others wrote.
  if (typeof body.jurisdiction === "string") body.jurisdiction = body.jurisdiction.toUpperCase();
  if (!office) for (const name of OFFICE) delete body[name];
  return body;
}

/** The parts of an expense that a patch would write over, to see whether others changed them meanwhile. */
export const touched = (body: Record<string, unknown>, a: Expense, b: Expense): boolean =>
  Object.keys(body).some(
    (name) =>
      JSON.stringify((a as Record<string, unknown>)[name]) !==
      JSON.stringify((b as Record<string, unknown>)[name]),
  );

/** Whether two readings are the same to somebody deciding on it. */
export const sameToDecide = (a: Expense, b: Expense): boolean =>
  a.status === b.status &&
  a.review?.reviewedAt === b.review?.reviewedAt &&
  a.resubmission?.resubmittedAt === b.resubmission?.resubmittedAt &&
  [...a.documentIds].sort().join() === [...b.documentIds].sort().join() &&
  !touched({ ...draftOf(a, "UTC"), incurredAt: "" }, a, b);

/** Whether an expense stands as this person's decision on what they were shown would leave it. */
export const isDecided = (expense: Expense, asked: Review, shown: Expense, by: string): boolean =>
  expense.review?.reviewedBy === by &&
  expense.amount === shown.amount &&
  expense.paidBy === shown.paidBy &&
  expense.driverId === shown.driverId &&
  expense.chargeTo === (asked.chargeTo ?? shown.chargeTo) &&
  expense.billable === (asked.billable ?? shown.billable) &&
  expense.review.note === (asked.note ?? null) &&
  (asked.decision === "reject"
    ? expense.status === "rejected"
    : expense.status === "approved" &&
      cents(expense.approvedAmount ?? 0) === cents(asked.approvedAmount ?? shown.amount));

/** An expense in a few words: what for and how much. */
export const nameSays = ({ category, amount }: Expense): string =>
  `${CATEGORIES[category]}, ${money(amount)}`;
