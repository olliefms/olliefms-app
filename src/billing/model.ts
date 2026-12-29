import type { Body, Result } from "@olliefms/sdk";
import type { Item } from "../attention/attention.js";
import { money } from "../loads/model.js";
import { dayFull, days, daysBetween, when } from "../time.js";
import type { Tone } from "../trips/model.js";

export type Invoice = Result<"invoices.get">;
export type Payment = Result<"payments.get">;
type Entry = Body<"payments.create">;
export type Method = Entry["method"];
export type Reason = NonNullable<Entry["adjustments"]>[number]["reason"];
export type Lowering = NonNullable<Entry["adjustments"]>[number]["kind"];

export const METHODS: Record<Method, string> = {
  check: "Check",
  ach: "ACH",
  wire: "Wire",
  card: "Card",
  cash: "Cash",
  other: "Other",
  paid_to_factor: "Paid to factor",
};
export const REASONS: Record<Reason, string> = {
  rate_dispute: "Rate disputed",
  accessorial_denied: "Accessorial denied",
  detention_denied: "Detention denied",
  lumper_not_reimbursed: "Lumper not reimbursed",
  late_delivery: "Late delivery",
  damage_claim: "Damage claim",
  quick_pay_discount: "Quick pay discount",
  missing_documents: "Missing documents",
  other: "Other",
};
export const LOWERINGS: Record<Lowering, string> = {
  short_pay: "Short pay",
  discount: "Discount",
  write_off: "Write-off",
  bad_debt: "Bad debt",
};
export const STATUS: Record<Invoice["status"], string> = {
  issued: "Not paid",
  partial: "Partly paid",
  paid: "Paid",
  void: "Void",
};

/** Sums of money are worked out in cents, where they are whole. */
export const cents = (amount: number | string | undefined): number => Math.round(Number(amount ?? 0) * 100);

export const isOwed = (invoice: Invoice): boolean =>
  invoice.status === "issued" || invoice.status === "partial";

/** How an invoice stands, in a few words. */
export function invoiceSays(invoice: Invoice, today: string): { title: string; tone: Tone } {
  if (invoice.status === "void") return { title: "Void", tone: "quiet" };
  if (invoice.status === "paid") {
    // It counts as paid once nothing is owed, also where no money came.
    const how =
      invoice.amountPaid === undefined ? "Settled" : invoice.amountPaid > 0 ? "Paid" : "Written off";
    return {
      title: invoice.payment ? `${how} ${dayFull(invoice.payment.paidOn, today)}` : how,
      tone: how === "Written off" ? "quiet" : "good",
    };
  }
  const part = invoice.status === "partial" ? ", partly paid" : "";
  if (invoice.overdue)
    return { title: `${days(Math.max(1, daysBetween(invoice.dueOn, today)))} late${part}`, tone: "bad" };
  return { title: `Due ${dayFull(invoice.dueOn, today)}${part}`, tone: "quiet" };
}

/** The same where a column has the due date already. */
export const standing = (invoice: Invoice, today: string): { title: string; tone: Tone } =>
  isOwed(invoice) && !invoice.overdue
    ? { title: STATUS[invoice.status], tone: "quiet" }
    : invoiceSays(invoice, today);

/** An item about money, in the office's words. */
export function billingWords(
  item: Item,
  today: string,
  now = Date.now(),
): { title: string; tone: Tone; more: string } {
  const { facts, subject } = item;
  const sum = (amount: number | undefined) => (amount === undefined ? "" : `, ${money(amount)}`);
  const said = facts.promisedOn
    ? `Payment promised ${dayFull(facts.promisedOn, today)}.`
    : facts.followUpOn
      ? `Follow-up due ${dayFull(facts.followUpOn, today)}.`
      : "";
  switch (item.kind) {
    case "load_ready_to_invoice":
      return {
        title: `${subject.label} ready to invoice${sum(facts.amount)}`,
        tone: "watch",
        more: facts.deliveredAt ? `Delivered ${when(facts.deliveredAt, undefined, now)}.` : "",
      };
    case "invoice_short_paid":
      return {
        title: `${subject.label} was paid short${facts.balance === undefined ? "" : `, ${money(facts.balance)} still owed`}`,
        tone: "watch",
        more: [facts.amountPaid !== undefined && `${money(facts.amountPaid)} came in.`, said]
          .filter(Boolean)
          .join(" "),
      };
    case "invoice_unsent":
      return {
        title: `${subject.label} not sent${sum(facts.balance)}`,
        tone: "watch",
        more: facts.dueOn ? `Due ${dayFull(facts.dueOn, today)}.` : "",
      };
    case "invoice_overdue": {
      const late = facts.dueOn ? daysBetween(facts.dueOn, today) : 0;
      return {
        title: `${subject.label} is ${late > 0 ? `${days(late)} late` : "late"}${sum(facts.balance)}`,
        tone: "bad",
        more: said,
      };
    }
    case "load_not_on_statement":
      return {
        title: `${subject.label} isn't on a carrier statement${sum(facts.amount)}`,
        tone: "watch",
        more: facts.deliveredAt ? `Delivered ${when(facts.deliveredAt, undefined, now)}.` : "",
      };
    default:
      return { title: `${subject.label} needs a look`, tone: "watch", more: "" };
  }
}

/** What one invoice gets of a payment, as typed. */
export interface Share {
  amount: string;
  /** Why the rest isn't owed any more. Empty: it still is. */
  reason: Reason | "";
  note: string;
}
export const NO_SHARE: Share = { amount: "", reason: "", note: "" };

/** Puts a payment against the oldest invoices first, as far as it goes. */
export function spread(amount: number, invoices: Pick<Invoice, "id" | "balance">[]): Record<string, Share> {
  let left = cents(amount);
  const shares: Record<string, Share> = {};
  for (const { id, balance } of invoices) {
    const part = Math.min(left, cents(balance));
    if (part <= 0) continue;
    left -= part;
    shares[id] = { ...NO_SHARE, amount: (part / 100).toFixed(2) };
  }
  return shares;
}

/** What the server is told of the shares, and what is left on account. */
export function putAgainst(
  amount: number,
  shares: Record<string, Share>,
  invoices: Pick<Invoice, "id" | "balance">[],
) {
  const applications: NonNullable<Entry["applications"]> = [];
  const adjustments: NonNullable<Entry["adjustments"]> = [];
  let left = cents(amount);
  for (const { id, balance } of invoices) {
    const { amount: typed, reason, note } = shares[id] ?? NO_SHARE;
    const part = cents(typed);
    if (part <= 0) continue;
    left -= part;
    applications.push({ invoiceId: id, amount: part / 100 });
    const rest = cents(balance) - part;
    if (reason && rest > 0)
      adjustments.push({
        invoiceId: id,
        kind: reason === "quick_pay_discount" ? "discount" : "short_pay",
        reason,
        amount: rest / 100,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
  }
  return { applications, adjustments, left: left / 100 };
}
