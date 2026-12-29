import type { Body } from "@olliefms/sdk";

export type Format = NonNullable<Body<"tolls.previewImport">["format"]>;
type ColumnName = keyof NonNullable<Format["columns"]>;

/** What a toll company's file can hold, the ones that decide the most first, and how its heading reads. */
export const COLUMNS: { name: ColumnName; label: string; like: RegExp }[] = [
  {
    name: "date",
    label: "Date",
    like: /^(exit|trans\w*|toll|txn|trx)?\.? ?(date|dt)\b(?!.*post)|date.?time/i,
  },
  { name: "time", label: "Time", like: /^(?!.*(entry|date)).*time/i },
  { name: "amount", label: "Amount", like: /amount|amt|charge|^toll$|^total$/i },
  { name: "fee", label: "Fee", like: /\bfees?\b/i },
  { name: "tag", label: "Transponder", like: /tag|transponder|device/i },
  { name: "plate", label: "Plate", like: /^(?!.*stat).*plate/i },
  { name: "unit", label: "Truck number", like: /unit|truck|vehicle (no|num|id)|equipment/i },
  { name: "agency", label: "Agency", like: /agency|authority/i },
  { name: "entryPlaza", label: "Entry plaza", like: /entry(?!.*(date|time))/i },
  { name: "exitPlaza", label: "Exit plaza", like: /exit(?!.*(date|time))|plaza|location|facility/i },
  { name: "posted", label: "Posted", like: /post/i },
  { name: "type", label: "Type", like: /type|activity|description/i },
  { name: "id", label: "Transaction ID", like: /(trans\w*|txn|reference) ?(id|no|num|#)|^id$/i },
];

/** The first rows of a file, as far as they are needed to say which column holds what. */
export function firstRows(text: string, most = 60): string[][] {
  const start = text.slice(0, 5000);
  const count = (mark: string) => start.split(mark).length;
  // The server tells them apart the same way, so that a column has one number.
  const by = count(";") > count(",") ? ";" : count("\t") > count(",") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const next = () => {
    row.push(cell.trim());
    cell = "";
  };
  for (let i = text.startsWith("\ufeff") ? 1 : 0; i < text.length && rows.length < most; i++) {
    const c = text.charAt(i);
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text.charAt(i + 1) === '"') {
        cell += c;
        i++;
      } else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      cell = "";
      quoted = true;
    } else if (c === by) next();
    else if (c === "\n") {
      next();
      rows.push(row);
      row = [];
    } else if (c !== "\r") cell += c;
  }
  if (cell || row.length) {
    next();
    if (rows.length < most) rows.push(row);
  }
  return rows.filter((one) => one.some(Boolean));
}

export interface Heading {
  /** What the server is told: the heading, or the column's number where the file has none. */
  value: string | number;
  name: string;
  label: string;
}

/** A row of names, not one of days and sums. */
const isValue = (cell: string) => /^[^\p{L}]*\d[^\p{L}]*$/u.test(cell);

/** The columns of a file, by their headings where it has them. */
export function headingsOf(rows: string[][]): { headings: Heading[]; named: boolean } {
  const filled = (row: string[]) => row.filter(Boolean).length;
  const most = Math.max(0, ...rows.map(filled));
  const at = rows.findIndex(
    (row) => filled(row) > 1 && filled(row) >= most * 0.6 && !row.some((cell) => isValue(cell)),
  );
  const names = rows[at] ?? [];
  const example = rows.slice(at + 1).find((row) => filled(row) > 1) ?? [];
  const plain = names.map((name) => name.toLowerCase());
  const wide = Math.max(names.length, example.length);
  // The server goes by a heading only where every column it is told of has one.
  const named = at >= 0;
  return {
    named,
    headings: Array.from({ length: wide }, (_, i) => {
      const name = names[i] ?? "";
      const alone = !!name && plain.indexOf(name.toLowerCase()) === plain.lastIndexOf(name.toLowerCase());
      const shown = example[i] ? ` (${example[i].slice(0, 24)})` : "";
      return { value: named && alone ? name : i + 1, name, label: `${name || `Column ${i + 1}`}${shown}` };
    }),
  };
}

export type Chosen = Partial<Record<ColumnName, string>>;

/** Which column holds what, as far as the headings say it. A column is never two things. */
export function guess({ headings, named }: ReturnType<typeof headingsOf>): Chosen {
  if (!named) return {};
  const taken = new Set<number>();
  const chosen: Chosen = {};
  for (const { name, like } of COLUMNS) {
    const at = headings.findIndex((one, i) => !taken.has(i) && like.test(one.name));
    if (at < 0) continue;
    taken.add(at);
    chosen[name] = String(at);
  }
  return chosen;
}

/** What was chosen, by the columns' places, as the server is told it. */
export function columnsOf(chosen: Chosen, headings: Heading[]): Format["columns"] {
  const all = Object.entries(chosen).filter(([, at]) => at !== "" && at !== undefined);
  // Beside one without a heading of its own, all go by their numbers.
  const numbers = all.some(([, at]) => typeof headings[Number(at)]?.value === "number");
  return Object.fromEntries(
    all.map(([name, at]) => [name, numbers ? Number(at) + 1 : headings[Number(at)]?.value]),
  ) as Format["columns"];
}
/** The other way round, for a format that an account keeps from its last file. */
export function chosenFrom(columns: Format["columns"], headings: Heading[]): Chosen {
  const chosen: Chosen = {};
  for (const [name, value] of Object.entries(columns ?? {})) {
    const at =
      typeof value === "number"
        ? value - 1
        : headings.findIndex((one) => one.name.toLowerCase() === value.toLowerCase());
    if (at >= 0 && at < headings.length) chosen[name as ColumnName] = String(at);
  }
  return chosen;
}
