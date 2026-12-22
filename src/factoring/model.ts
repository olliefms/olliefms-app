import type { Result } from "@olliefms/sdk";
import { cents, type Invoice, isOwed } from "../billing/model.js";
import type { Tone } from "../trips/model.js";

export type Factor = Result<"factors.get">;
export type Schedule = Result<"factoringSchedules.get">;
export type Entry = Result<"factors.ledger">["items"][number];
export type CustomerFactoring = Result<"customers.factoring">;

export const KINDS: Record<Entry["kind"], string> = {
  advance: "Advance",
  fee: "Fee",
  reserve_held: "Reserve held",
  reserve_release: "Reserve released",
  chargeback: "Charged back",
  chargeback_fee: "Chargeback fee",
  repurchase: "Bought back",
  other_fee: "Other fee",
};
/** What is entered by hand from the factor's report. The rest is written when a schedule is paid. */
export const BY_HAND = {
  reserve_release: "It released reserve",
  chargeback: "It charged an invoice back",
  chargeback_fee: "It took a chargeback fee",
  repurchase: "We bought an invoice back",
  other_fee: "It took another fee",
} as const;

export const SENDS: Record<Factor["sends"], string> = {
  factor_sends: "The factor sends them",
  carrier_sends: "We send them",
};
export const MODES: Record<CustomerFactoring["mode"], string> = {
  factored: "Sold to a factor",
  no_buy: "The factor won't buy them",
  direct: "Paid to us",
};

export const onIt = (schedule: Schedule) => schedule.invoices.filter((entry) => !entry.rejected);

export function scheduleSays(schedule: Schedule): { title: string; tone: Tone } {
  switch (schedule.status) {
    case "draft":
      return schedule.submitError
        ? { title: "Couldn't be sent", tone: "bad" }
        : { title: "Not sent yet", tone: "watch" };
    case "submitting":
      return { title: "On its way", tone: "quiet" };
    case "submitted":
      return onIt(schedule).length
        ? { title: "Waiting for the money", tone: "watch" }
        : { title: "All turned down", tone: "quiet" };
    default:
      return { title: "Paid", tone: "good" };
  }
}

/** Invoices assigned to each factor that no schedule has yet, by the factor. */
export function toOffer(invoices: Invoice[], schedules: Schedule[]): Map<string, Invoice[]> {
  const taken = new Set(schedules.flatMap((schedule) => onIt(schedule).map((entry) => entry.invoiceId)));
  const offer = new Map<string, Invoice[]>();
  for (const invoice of invoices) {
    if (!invoice.factorId || !isOwed(invoice) || taken.has(invoice.id)) continue;
    offer.set(invoice.factorId, [...(offer.get(invoice.factorId) ?? []), invoice]);
  }
  return offer;
}

type Terms = Pick<Factor, "advanceRate" | "feePercent" | "reservePercent">;

/** Terms that come to more than 100 take the fee out of the advance, as the server reads them. */
export const feeFromAdvance = (terms: Terms) =>
  terms.advanceRate + terms.feePercent + terms.reservePercent - 100 > 1e-6;

/** What a factor's terms say it will pay for these invoices. */
export function expected(terms: Terms, amounts: number[]) {
  const of = (amount: number, percent: number) => Math.round((cents(amount) * percent) / 100);
  const before = feeFromAdvance(terms);
  return (
    amounts.reduce(
      (sum, amount) => sum + of(amount, terms.advanceRate) - (before ? of(amount, terms.feePercent) : 0),
      0,
    ) / 100
  );
}

/** One invoice's figures from the factor's purchase report, as typed. Empty: as its terms say. */
export interface Figures {
  invoiceId: string;
  advance: string;
  fee: string;
  reserve: string;
}
export const figuresSent = (lines: Figures[]) =>
  lines.flatMap(({ invoiceId, ...typed }) => {
    const given = Object.entries(typed).filter(([, value]) => value.trim());
    return given.length
      ? [{ invoiceId, ...Object.fromEntries(given.map(([name, value]) => [name, Number(value)])) }]
      : [];
  });

/** The figures the server worked out, from its refusal of a deposit that doesn't fit them. */
export function figuresOf(lines: unknown): Figures[] {
  if (!Array.isArray(lines)) return [];
  return lines.flatMap((line) =>
    typeof line?.invoiceId === "string"
      ? [
          {
            invoiceId: line.invoiceId,
            advance: Number(line.advance).toFixed(2),
            fee: Number(line.fee).toFixed(2),
            reserve: Number(line.reserve).toFixed(2),
          },
        ]
      : [],
  );
}
