import type { Body, Result } from "@olliefms/sdk";
import { type DocumentType, money } from "../loads/model.js";
import { daysBetween } from "../time.js";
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

/** That in words, for whoever decides. */
export function payWords(change: number, driver: string | undefined): string {
  if (!change) return driver ? `${driver}'s pay doesn't change.` : "Nobody's pay changes.";
  if (!driver) return "No driver is named, so nobody's pay changes.";
  return change > 0
    ? `${driver} is paid back ${money(change)} on their next statement.`
    : `${money(-change)} is taken off ${driver}'s next statement.`;
}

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

const pad = (n: number) => String(n).padStart(2, "0");
const timeOf = (iso: string) => {
  const at = new Date(iso);
  return `${pad(at.getHours())}:${pad(at.getMinutes())}`;
};

export const draftOf = (expense: Expense): Draft => ({
  category: expense.category,
  amount: String(expense.amount),
  paidBy: expense.paidBy,
  chargeTo: expense.chargeTo,
  billable: expense.billable ? "yes" : "",
  incurredOn: expense.incurredOn,
  time: expense.incurredAt ? timeOf(expense.incurredAt) : "",
  ...Object.fromEntries(
    [...TEXTS, ...NUMBERS, ...LINKS].map((name) => [name, String(expense[name] ?? "")] as const),
  ),
});

/** What a form holds, as the server takes it: everything filled in, or against `was` only what changed. */
export function bodyOf(now: Draft, was: Draft | undefined, office: boolean): Record<string, unknown> {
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
    body.incurredAt = said("time") ? new Date(`${said("incurredOn")}T${said("time")}`).toISOString() : null;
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
  [...a.documentIds].sort().join() === [...b.documentIds].sort().join() &&
  !touched({ ...draftOf(a), incurredAt: "", time: "" }, a, b);

/** Whether a decision that was asked for is how an expense stands. */
export const isDecided = (expense: Expense, asked: Review): boolean =>
  (asked.chargeTo ?? expense.chargeTo) === expense.chargeTo &&
  (asked.decision === "reject"
    ? expense.status === "rejected"
    : expense.status === "approved" &&
      cents(expense.approvedAmount ?? 0) === cents(asked.approvedAmount ?? expense.amount));

/** An expense in a few words: what for and how much. */
export const nameSays = ({ category, amount }: Expense): string =>
  `${CATEGORIES[category]}, ${money(amount)}`;
