import type { Result } from "@olliefms/sdk";
import { cents } from "../billing/model.js";
import { money } from "../loads/model.js";
import { addDays, dayFull, days, daysBetween } from "../time.js";
import type { Tone } from "../trips/model.js";

export type Books = Result<"accounting.getBooks">;
export type Account = Result<"accounting.listAccounts">["items"][number];
export type AccountType = Account["type"];
export type Rule = Result<"accounting.listRules">["items"][number];
export type Entry = Result<"accounting.listEntries">["items"][number];
export type Checklist = Result<"accounting.closeChecklist">;
export type Check = Checklist["checks"][number];
export type Close = Result<"accounting.listCloses">["items"][number];
export type Vendor = Result<"accounting.listVendors">["items"][number];
export type Bill = Result<"accounting.listBills">["items"][number];
export type BillPayment = Result<"accounting.listBillPayments">["items"][number];
export type Unbilled = Result<"accounting.listUnbilledExpenses">["items"][number];
export type BankAccount = Result<"accounting.listBankAccounts">["items"][number];
export type BankLine = Result<"accounting.listBankLines">["items"][number];
export type Suggestion = Result<"accounting.suggestBankMatches">["items"][number];
export type Worksheet = Result<"accounting.bankWorksheet">;
export type BankItem = Worksheet["outstanding"][number];
export type Reconciliation = Result<"accounting.listBankReconciliations">["items"][number];
export type Profit = Result<"accounting.profitAndLoss">;
export type Basis = Books["basis"];

export const TYPES: Record<AccountType, string> = {
  asset: "What you own",
  liability: "What you owe",
  equity: "The owners' share",
  income: "Income",
  expense: "Expenses",
};
export const ONE_TYPE: Record<AccountType, string> = {
  asset: "Asset: something you own",
  liability: "Liability: something you owe",
  equity: "Equity: the owners' share",
  income: "Income",
  expense: "Expense",
};
export const BASES: Record<Basis, string> = {
  accrual: "When earned and owed (accrual)",
  cash: "When paid (cash)",
};
export const PAID_BY: Record<BillPayment["method"], string> = {
  check: "Check",
  ach: "ACH",
  wire: "Wire",
  card: "Card",
  cash: "Cash",
  other: "Other",
  vendor_credit: "The vendor's credit memo",
};
export const BOXES: Record<NonNullable<Vendor["form1099"]>, string> = {
  nonemployee_compensation: "Services (1099-NEC)",
  rents: "Rent (1099-MISC)",
  other_income: "Other income (1099-MISC)",
};

export const add = (amounts: number[]): number => amounts.reduce((sum, n) => sum + cents(n), 0) / 100;
export const accountName = ({ number, name }: Pick<Account, "number" | "name">): string =>
  `${number} ${name}`;
/** Accounts a person may write to: in use, and not kept equal to other records by the server. */
export const writable = (accounts: Account[], types?: AccountType[]): Account[] =>
  accounts.filter(
    ({ archived, controlledBy, type }) => !archived && !controlledBy && (!types || types.includes(type)),
  );

// ---- days ----

export const monthStart = (day: string): string => `${day.slice(0, 7)}-01`;
export const monthEnd = (day: string): string => addDays(monthStart(addDays(monthStart(day), 31)), -1);
export const monthName = (day: string): string =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(
    new Date(`${day.slice(0, 7)}-01T12:00:00Z`),
  );
/** The first day of the fiscal year a day is in. */
export function yearStart(day: string, startMonth: number): string {
  const year = Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < startMonth ? 1 : 0);
  return `${year}-${String(startMonth).padStart(2, "0")}-01`;
}
/** An account's page, as a report of one day sees it: the fiscal year up to that day, counted the same way. */
export const ledgerPath = (
  id: string,
  { fiscalYearStartMonth }: Pick<Books, "fiscalYearStartMonth">,
  asOf: string,
  basis?: Basis,
): string =>
  `/accounting/books/accounts/${id}?${new URLSearchParams({
    from: yearStart(asOf, fiscalYearStartMonth),
    to: asOf,
    ...(basis ? { basis } : {}),
  })}`;
/** Spans of time a report is mostly asked for. */
export function spans(
  today: string,
  startMonth: number,
): Record<string, { name: string; from: string; to: string }> {
  const lastMonth = addDays(monthStart(today), -1);
  const year = yearStart(today, startMonth);
  const lastYear = addDays(year, -1);
  return {
    month: { name: "This month", from: monthStart(today), to: today },
    "last-month": { name: "Last month", from: monthStart(lastMonth), to: lastMonth },
    year: { name: "This fiscal year", from: year, to: today },
    "last-year": { name: "Last fiscal year", from: yearStart(lastYear, startMonth), to: lastYear },
  };
}

// ---- the books ----

const RECORDS: Record<string, string> = {
  invoice: "Invoice",
  payment: "Customer payment",
  invoice_adjustment: "Invoice adjustment",
  expense: "Expense",
  settlement: "Driver statement",
  pay_adjustment: "Pay adjustment",
  escrow_entry: "Escrow entry",
  factor_entry: "Factoring entry",
  bill: "Bill",
  bill_payment: "Bill payment",
  accounting_close: "Month close",
};
export const recordName = (kind: string): string => RECORDS[kind] ?? "Record";
/** Where the record behind an entry is shown, for those that have a page. */
export function recordPath({ kind, id }: { kind: string; id: string }): string | undefined {
  const at: Record<string, string> = {
    invoice: "/billing/invoices",
    payment: "/billing/payments",
    expense: "/expenses",
    settlement: "/driver-pay/statements",
    bill: "/accounting/bills",
    bill_payment: "/accounting/bills/payments",
  };
  return at[kind] && `${at[kind]}/${id}`;
}

/** The kinds of account a rule can point at, as the server has it. Others have only the kind they start with. */
export function ruleTypes(key: string, now: AccountType | undefined): AccountType[] | undefined {
  if (key.startsWith("driver_deduction.")) return ["income", "expense", "liability"];
  if (key.startsWith("expense.")) return ["expense", "asset"];
  if (["short_pay", "discount", "write_off"].includes(key)) return ["income", "expense"];
  if (key === "company_paid") return ["liability", "asset"];
  return now && [now];
}

/** What stands in the way of a close, beside records that couldn't be posted, which are told by themselves. */
export const otherBlockers = ({ blockers, posting }: Checklist): string[] =>
  posting.failed ? blockers.filter((said) => !said.includes("could not be posted")) : blockers;

/** What is worth a look before a month is closed. None of it stops the close. */
export function toLookAt(list: Checklist): { key: string; says: string; to?: string }[] {
  const { through, expensesToReview, draftStatements, unbilled, unsettled, notReconciled, checks } = list;
  const n = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`;
  return [
    expensesToReview > 0 && {
      key: "expenses",
      says: `${n(expensesToReview, "expense waits", "expenses wait")} for review`,
      to: "/expenses",
    },
    draftStatements > 0 && {
      key: "statements",
      says: `${n(draftStatements, "driver statement isn't", "driver statements aren't")} approved`,
      to: "/driver-pay",
    },
    unbilled.loads > 0 && {
      key: "unbilled",
      says: `${n(unbilled.loads, "delivered load isn't", "delivered loads aren't")} invoiced: ${money(unbilled.amount)}`,
      to: "/billing",
    },
    unsettled.trips > 0 && {
      key: "unsettled",
      says: `${n(unsettled.trips, "delivered trip is", "delivered trips are")} on no driver statement: ${money(unsettled.amount)}`,
      to: "/driver-pay",
    },
    unsettled.unknown.length > 0 && {
      key: "unknown",
      says: `The pay can't be worked out for ${unsettled.unknown
        .slice(0, 5)
        .map(({ tripNumber }) => tripNumber)
        .join(", ")}${unsettled.unknown.length > 5 ? ` and ${unsettled.unknown.length - 5} more` : ""}`,
      to: "/driver-pay",
    },
    ...notReconciled.map(({ bankAccountId, name, reconciledThrough }) => ({
      key: bankAccountId,
      says: `${name} is ${reconciledThrough ? `reconciled only through ${dayFull(reconciledThrough, through)}` : "not reconciled yet"}`,
      to: `/accounting/bank/${bankAccountId}`,
    })),
    ...checks
      .filter(({ difference }) => difference !== 0)
      .map(({ rule, number, name, difference }) => ({
        key: rule,
        says: `${number} ${name} is ${money(Math.abs(difference))} away from its records`,
        to: "/accounting/reports?report=checks",
      })),
  ].filter((one) => one !== false);
}

// ---- bills ----

export function billSays(
  bill: Pick<Bill, "status" | "dueOn" | "balance">,
  today: string,
): { title: string; tone: Tone } {
  const { status, dueOn, balance } = bill;
  if (status === "void") return { title: "Void", tone: "quiet" };
  if (status === "paid") return { title: "Paid", tone: "good" };
  const left = daysBetween(today, dueOn);
  const part = status === "partial" ? `, ${money(balance)} left` : "";
  if (left < 0) return { title: `${days(-left)} late${part}`, tone: "bad" };
  return {
    title: `${left ? `Due ${dayFull(dueOn, today)}` : "Due today"}${part}`,
    tone: left <= 7 ? "watch" : "quiet",
  };
}

export interface BillRow {
  key: string;
  accountId: string;
  amount: string;
  description: string;
}
export const freshRow = (accountId = ""): BillRow => ({
  key: crypto.randomUUID(),
  accountId,
  amount: "",
  description: "",
});

/** What each bill gets of a payment, by what was typed. A box left as it was pays all that is left. */
export function shares(bills: Bill[], typed: Record<string, string>): { billId: string; amount: number }[] {
  return bills.flatMap(({ id }) => {
    const amount = cents(typed[id] || 0) / 100;
    return amount > 0 ? [{ billId: id, amount }] : [];
  });
}

/** Whether anything was ever paid on a bill. A payment that is void now still keeps the bill's lines. */
export const everPaid = (id: string, payments: Pick<BillPayment, "applications">[]): boolean =>
  payments.some(({ applications }) => applications.some(({ billId }) => billId === id));

// ---- entries ----

export interface EntryRow {
  key: string;
  accountId: string;
  debit: string;
  credit: string;
  description: string;
}
export const freshEntryRow = (): EntryRow => ({
  key: crypto.randomUUID(),
  accountId: "",
  debit: "",
  credit: "",
  description: "",
});
export const debitsLessCredits = (rows: Pick<EntryRow, "debit" | "credit">[]): number =>
  rows.reduce((sum, { debit, credit }) => sum + cents(debit || 0) - cents(credit || 0), 0) / 100;
/** What keeps an entry from being taken, before the server is asked. */
export function entryProblem(rows: EntryRow[]): string | undefined {
  if (rows.some(({ debit, credit }) => !!Number(debit) === !!Number(credit)))
    return "Give each line a debit or a credit, and not both.";
  const off = debitsLessCredits(rows);
  if (off)
    return `The ${off > 0 ? "debits" : "credits"} are ${money(Math.abs(off))} more than the ${off > 0 ? "credits" : "debits"}. They have to come to the same.`;
  return undefined;
}

// ---- the bank ----

/** Money in or out, in words that don't lean on a minus alone. */
export const moved = (amount: number): string => `${money(Math.abs(amount))} ${amount < 0 ? "out" : "in"}`;

const BECAUSE: Record<NonNullable<Suggestion["because"]>, string> = {
  reference: "Both show the same number",
  only: "The only one of this amount",
  nearest: "The nearest in time of several of this amount",
  together: "Together they come to this amount",
  history: "A line like it went here before",
};
export interface Proposal {
  because: string;
  /** What the items come short of the line by, which then goes to an account. */
  rest: number;
  /** Whether it can be taken as it is, and whether it is sure enough to be ticked already. */
  whole: boolean;
  sure: boolean;
}
/** What to make of a suggestion. Nothing is matched until somebody says so. */
export function proposalOf({ line, items, because, difference }: Suggestion): Proposal | undefined {
  if (!because) return undefined;
  const rest = add([line.amount, ...items.map(({ left }) => -left)]);
  const whole = rest === 0 ? items.length > 0 : !!difference;
  return {
    because: BECAUSE[because] ?? "It looks alike",
    rest,
    whole,
    sure: whole && because !== "nearest" && because !== "history",
  };
}
/** The match a suggestion stands for, as the server takes it. */
export const matchOf = ({ line, items, difference }: Suggestion) => {
  const rest = add([line.amount, ...items.map(({ left }) => -left)]);
  return {
    lineId: line.id,
    items: items.map(({ item, left }) => ({ item, amount: left })),
    ...(rest !== 0 && difference ? { difference } : {}),
  };
};

/** Headings under which a bank gives each line a number of its own, by which it is known in a later file. */
const NUMBERED = ["transaction id", "fitid", "transaction number", "unique id", "bank reference"];
export const numberedAt = (found: string[]): number =>
  found.findIndex((heading) => NUMBERED.includes(heading.toLowerCase().replace(/\s+/g, " ")));

/** The columns of a bank's file, by the row that looks like its headings: the first of the widest. */
export function headings(csv: string): string[] {
  const rows = csv
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/, 30)
    .filter((row) => row.trim())
    .map(cells);
  const widest = Math.max(0, ...rows.map((row) => row.length));
  return (rows.find((row) => row.length === widest) ?? []).map((cell, i) => cell.trim() || `Column ${i + 1}`);
}
function cells(row: string): string[] {
  const by = [",", ";", "\t"].sort((a, b) => row.split(b).length - row.split(a).length)[0] ?? ",";
  const out: string[] = [];
  let cell = "";
  let quoted = false;
  for (const c of row) {
    if (c === '"') quoted = !quoted;
    else if (c === by && !quoted) {
      out.push(cell);
      cell = "";
    } else cell += c;
  }
  return [...out, cell];
}

/**
 * How chosen items sit against a line. An item can be more than the bank had of it, as when a check
 * is paid in two parts: then only that part is matched and the rest of it stays outstanding.
 */
export function chosenMatch(
  amount: number,
  items: Pick<BankItem, "item" | "left">[],
): { items: { item: string; amount: number }[]; rest: number; part: number } {
  const [only] = items;
  if (items.length === 1 && only && only.left * amount > 0 && Math.abs(only.left) > Math.abs(amount))
    return { items: [{ item: only.item, amount }], rest: 0, part: add([only.left, -amount]) };
  return {
    items: items.map(({ item, left }) => ({ item, amount: left })),
    rest: add([amount, ...items.map(({ left }) => -left)]),
    part: 0,
  };
}
