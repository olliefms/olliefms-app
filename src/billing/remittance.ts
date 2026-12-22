import type { Result } from "@olliefms/sdk";
import { money } from "../loads/model.js";
import { cents, NO_SHARE, type Share } from "./model.js";

export interface RemittanceLine {
  reference: string;
  amount?: number;
}
type Matched = Result<"payments.match">["items"][number];

// Days say nothing of what was paid, and their numbers would pass for sums.
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const DATES = new RegExp(
  [
    "\\b\\d{4}-\\d{1,2}-\\d{1,2}\\b",
    "\\b\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?\\b",
    "\\b\\d{1,2}-\\d{1,2}-\\d{4}\\b",
    `\\b${MONTH}\\s+\\d{1,2}(?:,?\\s+\\d{4})?\\b`,
    `\\b\\d{1,2}[\\s-]${MONTH}(?:[\\s-]\\d{2,4})?\\b`,
  ].join("|"),
  "gi",
);
// A number that stands alone, with whatever says that it was taken back.
const NUMBER =
  /(?<![\w.-])(\(|-)?\s?(\$)?\s?(-)?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\w|\.\d|,\d{3}(?!\d))(\s?\)|-(?![\w-])|\s?CR\b)?/gi;

const tidy = (cell: string) => cell.replace(/^["'\s]+|["'\s]+$/g, "");

/**
 * Reads what a customer sent with its money, as it was pasted from an email or a spreadsheet. The
 * first thing on a line names the invoice. Its amount has to look like money, or be the only other
 * number there: what can't be told is left to a person, and never guessed.
 */
export function remittanceLines(text: string): {
  lines: RemittanceLine[];
  /** What was taken back, for all of it. */
  taken: number;
  left: string[];
} {
  const found: (RemittanceLine & { reference: string })[] = [];
  const left: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const row = raw
      .trim()
      .replace(DATES, "\t")
      .replace(/(\d)\s?US[D$](?!\w)/gi, "$1 ");
    // Headings and totals name nothing.
    if (!/\d/.test(row) || /^["'\s]*(grand |sub[ -]?)?total\b/i.test(row)) continue;
    const numbers = [...row.matchAll(NUMBER)].map((match) => {
      const value = Number((match[4] ?? "").replaceAll(",", ""));
      return {
        text: match[0],
        at: match.index,
        money: !!match[2] || /[,.]/.test(match[4] ?? ""),
        amount: match[1] || match[3] || match[5] ? -value : value,
      };
    });
    const sums = numbers.filter(({ money }) => money);
    let rest = row;
    for (const { text: sum, at } of sums)
      rest = `${rest.slice(0, at)}${"\t".repeat(sum.length)}${rest.slice(at + sum.length)}`;
    let reference =
      rest
        .split(/[\t,;]|\s{2,}/)
        .map(tidy)
        .find((cell) => /\d/.test(cell)) ?? "";
    if (!reference) continue;
    let amount = sums.at(-1)?.amount;
    if (sums.length > 1)
      left.push(`${reference} has more than one sum. The last, ${money(Math.abs(amount ?? 0))}, was used.`);
    if (!sums.length) {
      // Whole numbers with nothing to say what they are: "8812 300" is plain, and more of them aren't.
      const start = row.indexOf(reference);
      const first = reference.split(/\s/)[0] ?? "";
      const others = numbers.filter(({ at }) => at >= start + first.length);
      if (others.length > 1) {
        left.push(`${reference} has several numbers, and nothing says which is its amount.`);
        continue;
      }
      if (others[0]) {
        amount = others[0].amount;
        reference = first;
      }
    }
    found.push({ reference: reference.slice(0, 200), ...(amount === undefined ? {} : { amount }) });
  }
  const priced = found.some(({ amount }) => amount !== undefined);
  const lines: RemittanceLine[] = [];
  for (const line of found) {
    if (line.amount === undefined && priced)
      left.push(`${line.reference} has no amount, so nothing is put against it.`);
    else if (!(line.amount !== undefined && line.amount < 0)) lines.push(line);
  }
  if (lines.length && !priced) left.push("It gives no amounts, so each invoice is paid in full.");
  let taken = 0;
  for (const { reference, amount } of found) {
    if (amount === undefined || amount >= 0) continue;
    // Taken from what the same invoice was paid, or from the payment as a whole.
    const own = lines.find((line) => line.reference === reference && (line.amount ?? 0) >= -amount);
    if (own) own.amount = (cents(own.amount) + cents(amount)) / 100;
    else {
      taken += cents(-amount);
      left.push(
        `${reference} takes ${money(-amount)} back. Put that much less against the invoice it is for.`,
      );
    }
  }
  return { lines, taken: taken / 100, left };
}

/** What each invoice gets by a remittance, what it all comes to, and the lines somebody has to look at. */
export function byRemittance(items: Matched[], taken = 0) {
  const paid = new Map<string, { amount: number; balance: number; number: string }>();
  const left: string[] = [];
  let total = cents(-taken);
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
    // One invoice for several loads is named by each of them, and is paid once.
    if (amount === undefined && paid.has(match.invoiceId)) continue;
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
  return { shares, left, total: Math.max(0, total) / 100, customers };
}
