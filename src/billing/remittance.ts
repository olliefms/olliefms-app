import type { Result } from "@olliefms/sdk";
import { money } from "../loads/model.js";
import { cents, NO_SHARE, type Share } from "./model.js";

export interface RemittanceLine {
  /** The line as it was pasted, for whoever has to look at it. */
  text: string;
  /** What on it may name an invoice, by its own number or by another that it goes by. */
  references: string[];
  /** Less than nothing when it was taken back. Left out when the line gives none. */
  amount?: number;
  /** It has numbers, and nothing says for sure which is the amount. */
  unclear?: boolean;
}
type Matched = Result<"payments.match">["items"][number];

const MONTH =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const DAY = "(?:0?[1-9]|[12]\\d|3[01])";
const NUMBERED = "(?:0?[1-9]|1[0-2])";
const YEAR = "(?:\\d{4}|\\d{2})";
/** Days say nothing of what was paid, and their numbers would pass for sums. */
const DATES = new RegExp(
  `(?<![\\w/.$-])(?:${[
    `\\d{4}-${NUMBERED}-${DAY}`,
    `${NUMBERED}([/-])${DAY}\\1${YEAR}`,
    `${NUMBERED}/${DAY}`,
    `${MONTH}[\\s-]${DAY}(?:(?:,\\s*|[\\s-])\\d{4}|-\\d{2})?`,
    `${DAY}[\\s-]${MONTH}(?:[\\s-]${YEAR})?`,
  ].join("|")})(?![\\w/-]|[.,]\\d)`,
  "gi",
);
const SUM = /^(\()?(-)?(\$)?(-)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?(-)?(\))?(CR)?$/i;
const TOTAL = /^\W*(?:(?:grand|sub|check|payment)[ -]?)?total(?:\s+(?:paid|amount|payment))?\W*$/i;
/** Beside one of these an amount may be what was kept back, whatever its sign. */
const KEPT_BACK =
  /\b(credit(ed)?|deduct\w*|less|short(ed)?|charge-?backs?|claims?|disc(ount)?|adj(ust\w*)?|refund\w*|disputed?|balance|minus)\b/i;

interface Token {
  text: string;
  /** Comes straight after a word, as in "ACH 4471" or "Net 30". */
  named: boolean;
  /** A number written as money is, and how much. */
  sum?: number;
  /** A whole number, which can be anything. */
  bare?: number;
  /** Looks like a number, and can't be read as one. */
  odd?: boolean;
}

/** One line in pieces, with the days taken out, and every way of writing a sum made the same. */
function tokens(line: string): Token[] {
  const row = line
    .replace(/\u2212/g, "-")
    .replace(/(^|[\s$(])[\u2013\u2014](?=[$\d])/g, "$1-")
    .replace(/"([^"]*)"/g, "\t$1\t")
    .replace(DATES, "\t")
    .replace(/US\$/gi, "$")
    .replace(/(?<![\w-])USD\s*(?=[\d$(-])/gi, "")
    .replace(/(\d-?)\s*USD(?!\w)/gi, "$1 ")
    .replace(/\$\s+(?=[\d-])/g, "$")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(/(\d-?\)?)\s+CR(?!\w)/g, "$1CR");
  const found: Token[] = [];
  let word = false;
  const take = (piece: string, split: boolean) => {
    const text = piece.replace(/^[;:,'"]+|[;:,.'"]+$/g, "");
    if (!text) return;
    let match = SUM.exec(text);
    // One bracket belongs to words around the number, and says nothing of it.
    if (match && !match[1] && match[8]) match = SUM.exec(text.slice(0, -1));
    const comma = text.indexOf(",");
    if (!match && comma > 0) {
      take(text.slice(0, comma), true);
      take(text.slice(comma + 1), true);
      return;
    }
    if (!/\d/.test(text)) {
      word = /[a-z#]/i.test(text);
      if (word) found.push({ text, named: false });
      return;
    }
    const named = word;
    word = false;
    if (/^[(-]?[\d.,]+%\)?$/.test(text)) return;
    if (!match) {
      found.push({ text, named, ...(/^[$(.,\d-]*[$.,][\d.,)-]*$/.test(text) ? { odd: true } : {}) });
      return;
    }
    const [, open, minus, dollar, inner, whole = "", part = "", after, shut, credit] = match;
    const value = Number(whole.replaceAll(",", "") + part);
    const back = !!(minus || inner || after || credit || shut);
    // "1,250.00" out of a row held together by commas can be two of its columns.
    if ((open && !shut) || (split && whole.includes(","))) found.push({ text, named, odd: true });
    else if (dollar || part || back || whole.includes(","))
      found.push({ text, named, sum: back ? -value : value });
    else found.push({ text, named, bare: value });
  };
  for (const cell of row.split("\t")) {
    // What stands in one column says nothing of the next.
    word = false;
    for (const piece of cell.split(/\s+/)) take(piece, false);
  }
  return found;
}

/** The one amount among a line's numbers, or that it can't be told. */
function amountOf(numbers: Token[], first: Token | undefined): Pick<RemittanceLine, "amount" | "unclear"> {
  if (numbers.some(({ odd }) => odd)) return { unclear: true };
  const sums = numbers.filter(({ sum }) => sum !== undefined);
  const at = first ? numbers.indexOf(first) : -1;
  const bare = numbers.filter((token, i) => token.bare !== undefined && !token.named && i !== at);
  if (!sums.length) {
    const [only] = bare;
    // "8812 300" is plain, and with more of them nothing is.
    if (!only) return {};
    return bare.length === 1 && numbers.indexOf(only) > at ? { amount: only.bare ?? 0 } : { unclear: true };
  }
  const last = numbers.indexOf(sums.at(-1) as Token);
  if (bare.some((token) => numbers.indexOf(token) > last)) return { unclear: true };
  const values = sums.map(({ sum }) => sum ?? 0).filter((sum) => sum !== 0);
  const [amount] = values;
  // Owed, discount and paid with no discount: 1,250.00, 0.00, 1,250.00.
  const same = values.every((sum) => sum === amount);
  if (amount === undefined || !same || (values.length === 1 && sums.length > 1)) return { unclear: true };
  // In whole dollars a number beside it could be the sum as well.
  const plain = sums.some(({ text }) => /[$.]/.test(text));
  return !plain && bare.length ? { unclear: true } : { amount };
}

/**
 * Reads what a customer sent with its money, as it was pasted from an email or a spreadsheet. An
 * amount is only taken where nothing else on the line could be it: this is money, so what can't be
 * told is left to a person, and never guessed.
 */
export function remittanceLines(text: string): {
  lines: RemittanceLine[];
  /** What the customer says it comes to. */
  total?: number;
  left: string[];
} {
  const lines: RemittanceLine[] = [];
  const left: string[] = [];
  let total: number | undefined;
  for (const raw of text.split(/\r?\n/)) {
    if (!/\d/.test(raw)) continue;
    const says = raw.trim().replace(/\s+/g, " ").slice(0, 80);
    const all = tokens(raw);
    const numbers = all.filter(({ text }) => /\d/.test(text));
    const words = all.filter(({ text }) => !/\d/.test(text)).map(({ text }) => text);
    const names = numbers.filter(({ sum, odd }) => sum === undefined && !odd);
    const sum = numbers.find((token) => token.sum !== undefined)?.sum;
    if (numbers.length === 1 && TOTAL.test(words.join(" "))) {
      total = sum ?? numbers[0]?.bare ?? total;
      continue;
    }
    if (!names.length) {
      if (sum !== undefined) left.push(`"${says}" has a sum and names no invoice.`);
      continue;
    }
    let { amount, unclear } = amountOf(numbers, names[0]);
    if (amount !== undefined && amount > 0 && words.some((word) => KEPT_BACK.test(word))) {
      amount = undefined;
      unclear = true;
    }
    const references = names
      .filter(({ bare }, i) => !i || amount === undefined || bare !== amount || sum !== undefined)
      .slice(0, 5)
      .flatMap(({ text: name, named }) => {
        const before = named && all[all.findIndex((token) => token.text === name) - 1]?.text;
        // "INV 2026-14" can be INV-2026-14, and "Load 1234" is 1234.
        return before && before.length <= 8 ? [`${before}${name}`, name] : [name];
      });
    lines.push({
      text: says,
      references: references.map((name) => name.slice(0, 200)),
      ...(amount === undefined ? {} : { amount }),
      ...(unclear ? { unclear } : {}),
    });
  }
  return { lines, left, ...(total === undefined ? {} : { total }) };
}

/** What each invoice gets by a remittance, what that comes to, and the lines somebody has to look at. */
export function byRemittance(lines: RemittanceLine[], items: Matched[], said?: number) {
  const known = new Map(items.map((item) => [item.reference, item]));
  const left: string[] = [];
  const read = lines.map((line) => {
    const found = line.references.flatMap((reference) => known.get(reference) ?? []);
    const invoices = new Map(
      found.flatMap(({ matches, suggestion }) =>
        matches
          .filter(({ invoiceId }) => suggestion.kind === "ambiguous" || invoiceId === suggestion.invoiceId)
          .map((match) => [match.invoiceId, match] as const),
      ),
    );
    return { line, invoices: [...invoices.values()] };
  });
  const placed = read.filter(({ invoices }) => invoices.length === 1);
  const priced = placed.some(({ line }) => line.amount !== undefined || line.unclear);
  const paid = new Map<string, { amount: number; match: Matched["matches"][number] }>();
  let taken = 0;
  let total = 0;
  for (const { line, invoices } of read) {
    const [match, other] = invoices;
    const { amount, text } = line;
    if (!match || other) {
      left.push(
        other
          ? `"${text}" could be ${invoices.map((m) => m.invoiceNumber).join(" or ")}. Nothing is put against them.`
          : `"${text}" names no invoice that is still owed.`,
      );
      if (amount !== undefined && amount < 0) taken -= cents(amount);
      continue;
    }
    if (line.unclear) {
      left.push(`"${text}": it isn't clear what was paid. Enter it for ${match.invoiceNumber} yourself.`);
      continue;
    }
    if (amount === undefined && priced) {
      left.push(`"${text}" has no amount, so nothing is put against ${match.invoiceNumber}.`);
      continue;
    }
    const before = paid.get(match.invoiceId);
    // One invoice for several loads is named by each of them, and is paid once.
    if (amount === undefined && before) continue;
    const now = cents(amount ?? match.balance);
    paid.set(match.invoiceId, { amount: (before?.amount ?? 0) + now, match });
  }
  const shares: Record<string, Share> = {};
  for (const [id, { amount, match }] of paid) {
    if (amount < 0) {
      taken -= amount;
      left.push(`${match.invoiceNumber}: ${money(-amount / 100)} is taken back.`);
      continue;
    }
    total += amount;
    const balance = cents(match.balance);
    if (amount > balance)
      left.push(
        `${match.invoiceNumber} is paid ${money((amount - balance) / 100)} more than it owes, which stays on account.`,
      );
    shares[id] = { ...NO_SHARE, amount: (Math.min(amount, balance) / 100).toFixed(2) };
  }
  if (taken)
    left.push(
      `${money(taken / 100)} in all was taken back from other invoices. Put that much less against the invoices it is for.`,
    );
  if (placed.length && !priced) left.push("No line gives an amount, so each invoice is paid in full.");
  total = Math.max(0, total - taken);
  if (said !== undefined && cents(said) !== total)
    left.push(
      `The remittance comes to ${money(said)}, and what could be read to ${money(total / 100)}. Go by what reached your bank.`,
    );
  return {
    shares,
    left,
    total: total / 100,
    customers: new Map(placed.flatMap(({ invoices }) => invoices.map((m) => [m.customerId, m.customerName]))),
  };
}
