import type { Body, Result } from "@olliefms/sdk";
import { CATEGORIES } from "../expenses/model.js";
import { money, RATES } from "../loads/model.js";
import { addDays, dayFull } from "../time.js";
import type { Tone } from "../trips/model.js";
import type { Choice } from "../ui/Pick.js";
import { cents } from "./model.js";

// The statement a carrier sends a company that is leased to it. What each line is, what recording does and
// what looks wrong is all worked out by the server; the app only says it.

export type Statement = Result<"carrierStatements.get">;
export type StatementRow = Result<"carrierStatements.list">["items"][number];
export type StatementLoad = Result<"carrierStatements.loads">["items"][number];
export type Outcome = Statement["loads"][number];
export type Check = Statement["checks"][number];
export type Line = Statement["lines"][number];
type Entry = Body<"carrierStatements.create">;
export type LineIn = NonNullable<Entry["lines"]>[number];
export type LoadIn = NonNullable<Entry["loads"]>[number];
export type Treatment = LoadIn["treatment"];
export type Read = Result<"carrierStatements.preview">["lines"][number];
type Kind = Line["kind"];

/** What the carrier holds or takes back: no cost of the company's. */
const HELD = { escrow: "Escrow", advance: "Advance", loan: "Loan payment" };
const EARNINGS: Record<string, string> = RATES;
const DEDUCTIONS: Record<string, string> = { ...CATEGORIES, ...HELD };
/** A category's name goes by the kind of line: "other" is one of both. */
export const categorySays = (kind: Kind, category: string): string =>
  (kind === "earning" ? EARNINGS : DEDUCTIONS)[category] ?? category.replaceAll("_", " ");
export const CATEGORY_GROUPS = [
  { kind: "earning", label: "Earnings", among: EARNINGS },
  { kind: "deduction", label: "Deductions", among: DEDUCTIONS },
] as const;

export const TREATMENTS: Record<Treatment, { label: string; about: string }> = {
  apply: { label: "Pay invoice", about: "Any shortage stays owed." },
  settle: { label: "Pay invoice, write off the rest", about: "Closes the invoice as a short pay." },
  extra: { label: "Other income", about: "More money, not part of the invoice." },
  counted: { label: "Already recorded", about: "The same money as a payment entered before." },
};

export function statusSays(
  { status, paidOn, netPay, historyOnly }: Pick<StatementRow, "status" | "paidOn" | "netPay" | "historyOnly">,
  today: string,
): { title: string; tone: Tone } {
  if (status === "draft") return { title: "Draft", tone: "watch" };
  if (status === "void") return { title: "Void", tone: "quiet" };
  if (historyOnly) return { title: "History only", tone: "quiet" };
  if (paidOn) return { title: `Paid ${dayFull(paidOn, today)}`, tone: "good" };
  return netPay > 0 ? { title: "Not paid", tone: "watch" } : { title: "Recorded", tone: "good" };
}

export const LOAD_STATES: Record<StatementLoad["state"], { label: string; tone: Tone }> = {
  short: { label: "Short", tone: "bad" },
  over: { label: "Over", tone: "watch" },
  missing: { label: "Not on a statement", tone: "watch" },
  paid: { label: "Paid", tone: "good" },
};

/** A difference, always with its sign: "+$20.00". */
export const signed = (amount: number): string => (amount > 0 ? `+${money(amount)}` : money(amount));

/** The checks nobody has answered yet: a shortage that recording writes off has been decided on. */
export const openChecks = ({ checks, loads }: Pick<Statement, "checks" | "loads">): Check[] =>
  checks.filter(
    ({ code, blocks, loadId }) =>
      blocks ||
      code !== "paid_short" ||
      !loads.some((load) => load.loadId === loadId && load.treatment === "settle" && load.shortPaid > 0),
  );

/** What a check found, in the office's words. */
export function checkSays(check: Check, statement: Pick<Statement, "lines" | "loads">): string {
  const line = statement.lines.find(({ id }) => id === check.lineId);
  const load = statement.loads.find(({ loadId }) => loadId === check.loadId);
  const it = line ? `“${line.description}”` : (load?.loadNumber ?? "A line");
  const sum = money(Math.abs(check.amount ?? 0));
  const down = (check.amount ?? 0) < 0;
  switch (check.code) {
    case "does_not_add_up":
      return `The lines come to ${sum} ${down ? "less" : "more"} than the net pay and balances.`;
    case "category_missing":
      return `${it}: choose a category.`;
    case "not_over_yet":
      return "The last day is in the future.";
    case "treatment_needed":
      return `${it}: an earlier payment may cover this. Choose what this ${sum} is.`;
    case "settle_unclear":
      return `${it}: the shortage isn't certain. Choose Pay invoice, then write off the rest there.`;
    case "load_of_another":
      return `${it} belongs to another customer.`;
    case "expenses_exceed_line":
      return `${it}: its expenses come to ${sum} more than the line.`;
    case "expense_unavailable":
      return `${it}: one of its expenses is void, not approved or already on a bill or statement.`;
    case "opening_balance_differs":
      return `The opening balance is ${sum} ${down ? "less" : "more"} than the last statement closed with.`;
    case "remaining_balance_differs":
      return `${it}: the balance left is ${sum} ${down ? "less" : "more"} than the last statement leads to.`;
    case "share_differs":
      return `${it}: ${sum} ${down ? "less" : "more"} than the printed percentage of gross.`;
    case "load_not_found":
      return `Freight bill ${line?.freightBill ?? it} isn't matched to a load.`;
    case "paid_short":
      return `${it} is ${sum} short.`;
    case "paid_over":
      return `${it} is ${sum} over.`;
    case "not_invoiced":
      return `${it} has no invoice. ${sum} waits on account.`;
    case "payment_maybe_counted":
      return `A payment of ${sum} from this carrier is already entered and unapplied.`;
    case "expense_maybe_counted":
      return `${it}: an expense of ${sum} looks the same.`;
    case "line_repeated":
      return `${it}, ${signed(check.amount ?? 0)}, was on an earlier statement too.`;
    default:
      return `${it} needs a look.`;
  }
}

/** What recording does, in the order somebody would check it. Nothing that comes to nothing. */
export const EFFECTS: [keyof Statement["effects"], string][] = [
  ["applied", "Pays invoices"],
  ["onAccount", "Held on account"],
  ["shortPaid", "Written off as short pay"],
  ["otherIncome", "Other income"],
  ["counted", "Already recorded"],
  ["expensesNamed", "Expenses entered before"],
  ["expensesMade", "New expenses"],
  ["costsRefunded", "Costs refunded"],
  ["escrow", "Into escrow"],
  ["advances", "Advances repaid"],
  ["loans", "Loan payments"],
];

// ---- entering one ----

/** A line as it is typed. What is left empty the server fills in, and `Read` says how. */
export interface Row {
  key: string;
  description: string;
  amount: string;
  freightBill: string;
  /** NO_LOAD is a choice too. */
  load?: Choice | undefined;
  /** It was saved with no load, chosen or not found: that stands until somebody changes it. */
  held?: boolean;
  /** "deduction:fuel" */
  category: string;
  /** What it was read or saved as. It holds for an amount on that side of zero. */
  was?: { kind: Kind; sign: number } | undefined;
  /** Typed only where the statement prints them. */
  extra: Record<Extra, string>;
  /** What the form has no box for, kept as it came. */
  more: Pick<LineIn, "truckId" | "expenseIds">;
}
/** What a statement can print beside a line, to be checked by the server. */
export const EXTRAS = {
  occurredOn: "Date",
  gross: "Gross, $",
  percent: "Your share, %",
  originalBalance: "Balance before, $",
  remainingBalance: "Balance left, $",
};
export type Extra = keyof typeof EXTRAS;
const NO_EXTRA: Record<Extra, string> = {
  occurredOn: "",
  gross: "",
  percent: "",
  originalBalance: "",
  remainingBalance: "",
};
export const NO_LOAD: Choice = { id: "none", label: "No load" };

export const freshLine = (): Row => ({
  key: crypto.randomUUID(),
  description: "",
  amount: "",
  freightBill: "",
  category: "",
  extra: NO_EXTRA,
  more: {},
});
/** Whether a line opens with its other boxes. Most statements date every line, so a date alone doesn't. */
export const hasMore = ({ extra: { occurredOn: _, ...others } }: Pick<Row, "extra">): boolean =>
  Object.values(others).some(Boolean);
export const isBlank = ({ description, amount, freightBill }: Row): boolean =>
  !description.trim() && !amount && !freightBill.trim();
/** Whole enough for the server to read: it refuses a line that comes to nothing. */
export const isWhole = ({ description, amount }: Row): boolean => !!description.trim() && !!cents(amount);

type Printed = Pick<
  Line,
  "kind" | "category" | "categorySource" | "description" | "amount" | "freightBill"
> & {
  loadId: string | null;
  loadNumber: string | null;
  expenses?: Line["expenses"];
  expenseIds?: string[];
} & { [K in Extra | "truckId"]: Line[K] };

/** A line that was read or saved, back in its boxes. What was only guessed stays the server's to guess. */
export function rowOf(line: Printed): Row {
  const { kind, category, amount, freightBill, loadId, loadNumber } = line;
  const given = category && line.categorySource === "given";
  const expenseIds =
    line.expenseIds ?? (line.expenses ?? []).filter(({ made }) => !made).map(({ expenseId }) => expenseId);
  const more: Row["more"] = {};
  if (line.truckId) more.truckId = line.truckId;
  const extra = { ...NO_EXTRA };
  for (const name of Object.keys(EXTRAS) as Extra[]) extra[name] = String(line[name] ?? "");
  if (expenseIds.length) more.expenseIds = expenseIds;
  return {
    key: crypto.randomUUID(),
    description: line.description,
    amount: String(amount),
    freightBill: freightBill ?? "",
    load: loadId ? { id: loadId, label: loadNumber ?? "Load" } : undefined,
    held: false,
    category: given ? `${kind}:${category}` : "",
    was: { kind, sign: Math.sign(amount) },
    extra,
    more,
  };
}

/** A saved line back in its boxes, with no load where it has none: that can have been a choice. */
export function savedRow(line: Line): Row {
  const row = rowOf(line);
  return line.freightBill && !line.loadId ? { ...row, load: NO_LOAD, held: true } : row;
}

export function lineIn({ description, amount, freightBill, load, category, was, extra, more }: Row): LineIn {
  const [said, name] = category.split(":");
  const kind = was?.sign === Math.sign(cents(amount)) && was.kind;
  return {
    description: description.trim(),
    amount: cents(amount) / 100,
    ...(freightBill.trim() ? { freightBill: freightBill.trim() } : {}),
    ...(load ? { loadId: load.id === NO_LOAD.id ? null : load.id } : {}),
    ...(name
      ? { kind: said as Kind, category: name as NonNullable<LineIn["category"]> }
      : kind
        ? { kind }
        : {}),
    ...(extra.occurredOn ? { occurredOn: extra.occurredOn } : {}),
    ...Object.fromEntries(
      (["gross", "percent", "originalBalance", "remainingBalance"] as const)
        .filter((name) => extra[name])
        .map((name) => [name, Number(extra[name])]),
    ),
    ...more,
  };
}

/** A saved line as it is, to be sent back with the others when one changes. A guess stays a guess. */
export const sameLine = (line: Line): LineIn => ({ ...lineIn(rowOf(line)), loadId: line.loadId });

/** The choices made about loads' money, with one of them changed. */
export const choices = (statement: Statement, change: LoadIn): LoadIn[] => [
  ...statement.loads
    .filter(({ chosen, loadId }) => chosen && loadId !== change.loadId)
    .map(({ reason, note, ...load }) => {
      const { loadId } = load;
      if (load.choice) return { loadId, reason, note, treatment: load.choice };
      // From here on for servers before 51f75a3, which don't say what was chosen.
      // One that has become unclear is no longer said, only its reason. It was to pay the invoice.
      const unclear = statement.checks.some(
        (check) => check.code === "settle_unclear" && check.loadId === loadId,
      );
      return { loadId, reason, note, treatment: load.treatment ?? (reason || unclear ? "settle" : "apply") };
    })
    .map(({ loadId, treatment, reason, note }) => ({
      loadId,
      treatment,
      ...(treatment === "settle" && reason ? { reason } : {}),
      ...(note ? { note } : {}),
    })),
  change,
];

/** What can be done with a load's money. The server goes by nothing else, whatever is asked. */
export function handlings(load: Outcome, statement: Pick<Statement, "checks">): Treatment[] {
  // Taken back, or a later correction of what an earlier statement paid in full.
  if (load.paid <= 0 || (load.treatment === "extra" && !load.chosen)) return ["extra", "counted"];
  const uninvoiced = statement.checks.some(
    ({ code, loadId }) => code === "not_invoiced" && loadId === load.loadId,
  );
  return uninvoiced ? ["apply", "extra", "counted"] : ["apply", "settle", "extra", "counted"];
}

/** Whether recording would still do what was shown. An invoice's payment changes that too. */
export const sameOutcome = (a: Statement, b: Statement): boolean =>
  (["updatedAt", "effects", "checks", "loads"] as const).every(
    (part) => JSON.stringify(a[part]) === JSON.stringify(b[part]),
  );

/** How far the lines are from the net pay and the balances, in dollars. */
export const offBy = (sums: { opening: string; closing: string; net: string }, amounts: string[]): number =>
  (cents(sums.opening) +
    amounts.reduce((sum, amount) => sum + cents(amount), 0) -
    cents(sums.net) -
    cents(sums.closing)) /
  100;

/** What the one after a statement starts with. Most carriers send one each week. */
export const nextAfter = ({
  periodEnd,
  closingBalance,
}: Pick<StatementRow, "periodEnd" | "closingBalance">) => ({
  periodEnd: addDays(periodEnd, 7),
  openingBalance: closingBalance ? String(closingBalance) : "",
});
