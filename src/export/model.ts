import { can, type Result } from "@olliefms/sdk";
import type { Me } from "../auth/session.js";
import { DAY, dayFull, dayOf, here } from "../time.js";

export type Plan = Result<"export.get">;
type Told = NonNullable<Me["company"]>;
/** The SDK doesn't know of a planned deletion yet, and older servers don't either. */
type Closing = NonNullable<Told["closing"]> & { deletion?: { after: string } | null };
type Company = Omit<Told, "closing"> & { closing: Closing | null };

/** How long before a company closes every page says so. */
const SOON = 14 * DAY;

/** A size as a person reads it, in the units a computer's file list uses. */
export function size(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 999.5 && unit < 4) {
    value /= 1000;
    unit += 1;
  }
  const shown = unit && value < 9.95 ? value.toFixed(1) : value.toFixed(0);
  return `${shown} ${["bytes", "KB", "MB", "GB", "TB"][unit]}`;
}

/** The range a part of the files covers, out of the address the server gives for it. */
export function rangeOf(url: string): { from: string; through: string } {
  const { searchParams } = new URL(url, "https://server.invalid");
  return { from: searchParams.get("from") ?? "", through: searchParams.get("through") ?? "" };
}

/** An administrator whose sign-in is from before the export, which only a new sign-in brings. */
export const mustSignInAgain = (me: Me) =>
  me.company !== undefined && !can(me, "export.get") && can(me, "brand.update");

export const seesExport = (me: Me) => can(me, "export.get") || mustSignInAgain(me);

const day = (iso: string, now: number) => dayFull(dayOf(iso, here), dayOf(now, here));

const WHY = { canceled: "Canceled.", paused: "Paused.", unpaid: "Payment overdue." };

/** Why and since when a company is closed, or will be, for somebody the server tells. */
export function closingSays(company: Company, now = Date.now()): string | undefined {
  const { closing, status } = company;
  if (!closing) return undefined;
  const { from, reason, recordsKeptUntil, deletion } = closing;
  return [
    WHY[reason],
    status === "closed" ? `Closed since ${day(from, now)}.` : `The account closes ${day(from, now)}.`,
    deletion
      ? `Everything is deleted for good on or after ${day(deletion.after, now)}, unless the account is reactivated first.`
      : recordsKeptUntil && `Records are kept until ${day(recordsKeptUntil, now)}.`,
  ]
    .filter(Boolean)
    .join(" ");
}

export const closesSoon = (company: Company | undefined, now = Date.now()) =>
  !!company?.closing && company.status !== "closed" && Date.parse(company.closing.from) - now < SOON;

/** Where the account is switched back on. Only an address a browser may open. */
export const accountLink = (company: Company): string | undefined =>
  company.accountUrl && /^https?:\/\//i.test(company.accountUrl) ? company.accountUrl : undefined;

export const deletionPlanned = (company: Company) => !!company.closing?.deletion;
