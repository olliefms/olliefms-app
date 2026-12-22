import type { Result } from "@olliefms/sdk";
import { money } from "../loads/model.js";
import { cents, NO_SHARE, type Share } from "./model.js";

export interface RemittanceLine {
  reference: string;
  amount?: number;
}
type Matched = Result<"payments.match">["items"][number];

// The last sum on a line, with something before it that parts it from the reference.
const SUM = /(^|[\s,;"'])(\(|-)?\$?\s?(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\)?["']?[\s,;]*$/;

/**
 * Reads what a customer sent with its money, as it was pasted from an email or a spreadsheet: the
 * first thing on each line names the invoice, and the last sum on it is what it was paid.
 */
export function remittanceLines(text: string): { lines: RemittanceLine[]; left: string[] } {
  const lines: RemittanceLine[] = [];
  const left: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const row = raw.trim();
    // Headings and totals name nothing.
    if (!row || !/\d/.test(row)) continue;
    const sum = SUM.exec(row);
    let before = sum ? row.slice(0, sum.index) : row;
    let amount = sum ? Number((sum[3] ?? "").replaceAll(",", "")) : undefined;
    if (sum?.[2]) amount = -(amount ?? 0);
    if (!before.replace(/[\s,;"']/g, "")) {
      // A number alone is a reference, and so is what comes before the only comma of "447,200.00".
      const [first = "", rest] = row.split(/[,;](.*)/s);
      before = first;
      amount = rest === undefined ? undefined : Number(rest.replace(/[$,\s"']/g, ""));
    }
    const reference = (before.split(/[\t,;]|\s{2,}/).find((cell) => cell.trim()) ?? "")
      .replace(/^["'\s]+|["'\s]+$/g, "")
      .slice(0, 200);
    if (/^(grand |sub)?-?\s?total\b/i.test(reference) || !/\d/.test(reference)) continue;
    if (amount !== undefined && !(amount >= 0)) left.push(`${reference} takes ${money(-amount)} back.`);
    else lines.push({ reference, ...(amount === undefined ? {} : { amount }) });
  }
  return { lines, left };
}

/** What each invoice gets by a remittance, what it all comes to, and the lines somebody has to look at. */
export function byRemittance(items: Matched[]) {
  const paid = new Map<string, { amount: number; balance: number; number: string }>();
  const left: string[] = [];
  let total = 0;
  for (const { reference, amount, matches, suggestion } of items) {
    total += cents(amount);
    const match = matches.find(({ invoiceId }) => invoiceId === suggestion.invoiceId);
    if (!match || suggestion.kind === "none" || suggestion.kind === "ambiguous") {
      const sum = amount === undefined ? "" : `, ${money(amount)},`;
      left.push(
        matches.length
          ? `${reference}${sum} could be ${matches.map((m) => m.invoiceNumber).join(" or ")}.`
          : `${reference}${sum} names no invoice that is still owed.`,
      );
      continue;
    }
    if (amount === undefined) total += cents(match.balance);
    const known = paid.get(match.invoiceId);
    paid.set(match.invoiceId, {
      amount: (known?.amount ?? 0) + cents(amount ?? match.balance),
      balance: cents(match.balance),
      number: match.invoiceNumber,
    });
  }
  const shares: Record<string, Share> = {};
  for (const [id, { amount, balance, number }] of paid) {
    if (amount > balance)
      left.push(
        `${number} is paid ${money((amount - balance) / 100)} more than it owes, which stays on account.`,
      );
    shares[id] = { ...NO_SHARE, amount: (Math.min(amount, balance) / 100).toFixed(2) };
  }
  const customers = new Map(
    items.flatMap(({ matches, suggestion }) =>
      matches
        .filter(({ invoiceId }) => invoiceId === suggestion.invoiceId)
        .map((m) => [m.customerId, m.customerName] as const),
    ),
  );
  return { shares, left, total: total / 100, customers };
}
