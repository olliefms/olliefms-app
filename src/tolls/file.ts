import type { Body } from "@olliefms/sdk";

export type Format = NonNullable<Body<"tolls.previewImport">["format"]>;
type ColumnName = keyof NonNullable<Format["columns"]>;

/** The headings the server knows by itself, in the order it goes by (its src/tolls/csv.ts). */
const HEADINGS: Record<ColumnName, readonly string[]> = {
  date: [
    "exit date/time",
    "exit date time",
    "exit datetime",
    "exit date",
    "exitdate",
    "transaction date/time",
    "transaction date time",
    "transaction datetime",
    "transaction date",
    "trans date",
    "trans. date",
    "toll date/time",
    "toll date",
    "date/time",
    "date time",
    "date",
  ],
  time: ["exit time", "transaction time", "trans time", "trans. time", "toll time", "time"],
  enteredAt: [
    "entry date/time",
    "entry date time",
    "entry datetime",
    "entry date",
    "entrydate",
    "entry time",
  ],
  posted: [
    "posting date",
    "post date",
    "post. date",
    "posted date",
    "date posted",
    "toll post date",
    "tollpostdate",
  ],
  amount: [
    "toll amount",
    "toll charge",
    "charge amount",
    "chargeamount",
    "transaction amount",
    "amount",
    "toll",
    "charge",
    "total",
  ],
  fee: ["fee amount", "feeamount", "fee", "fees"],
  agency: ["agency", "toll agency", "agency name", "toll authority", "authority"],
  entryPlaza: [
    "entry plaza name",
    "entryplazaname",
    "entry plaza",
    "entry plaza code",
    "entry location",
    "entry",
  ],
  exitPlaza: [
    "exit plaza name",
    "exitplazaname",
    "exit plaza",
    "exit plaza code",
    "exit location",
    "plaza name",
    "plaza",
    "toll plaza",
    "location",
    "exit",
  ],
  lane: ["exit lane", "exitlane", "lane"],
  vehicleClass: ["transaction class", "transactionclass", "vehicle class", "toll class", "class", "axles"],
  tag: [
    "toll device id or plate",
    "toll device id",
    "tag/plate number",
    "tag/plate #",
    "tag/plate",
    "tag or plate",
    "transponder number",
    "transponder #",
    "transponder id",
    "transponder",
    "device number",
    "devicenumber",
    "device id",
    "tag number",
    "tag #",
    "tag id",
    "tag",
  ],
  plate: ["license plate number", "license plate", "licenseplate", "plate number", "plate #", "plate"],
  plateState: ["license state", "licensestate", "license plate state", "plate state"],
  unit: ["unit number", "unit #", "unit", "vehicle number", "vehicle #", "truck number", "truck #", "truck"],
  id: ["transaction id", "transactionid", "transaction number", "transaction #", "lane txn id", "trans id"],
  type: [
    "transaction type",
    "transactiontype",
    "transaction description",
    "transactiondescription",
    "transaction",
    "activity",
    "description",
    "type",
  ],
  lat: ["latitude", "lat"],
  lng: ["longitude", "lng", "long", "lon"],
};

/** What a toll company's file can hold, the ones that decide the most first, and how other headings may read. */
export const COLUMNS: { name: ColumnName; label: string; like: RegExp }[] = [
  { name: "date", label: "Date", like: /^(?!.*(entry|post)).*(date|\bdt\b)/i },
  { name: "time", label: "Time", like: /^(?!.*(entry|date)).*time/i },
  { name: "amount", label: "Amount", like: /^(?!.*fee).*(amount|amt|charge|cost|^toll$|^total$)/i },
  { name: "fee", label: "Fee", like: /\bfees?\b/i },
  { name: "tag", label: "Transponder", like: /tag|transponder|device/i },
  { name: "plate", label: "Plate", like: /^(?!.*stat).*plate/i },
  { name: "unit", label: "Truck number", like: /unit|truck|vehicle (no|num|id)|equipment/i },
  { name: "agency", label: "Agency", like: /agency|authority/i },
  { name: "entryPlaza", label: "Entry plaza", like: /entry(?!.*(date|time|lane))/i },
  { name: "exitPlaza", label: "Exit plaza", like: /exit(?!.*(date|time|lane))|plaza|location|facility/i },
  { name: "posted", label: "Posted", like: /post(?!.*code)/i },
  { name: "type", label: "Type", like: /type|activity|description/i },
  // Only by a heading that is known: a number of the row taken for an ID would make tolls of two files one.
  { name: "id", label: "Transaction ID", like: /^$/ },
];

const plain = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");
/** What the server would take from these headings: each column's place. */
function usual(names: string[]): Map<ColumnName, number> {
  const all = names.map(plain);
  const out = new Map<ColumnName, number>();
  const used = new Set<number>();
  for (const [name, known] of Object.entries(HEADINGS) as [ColumnName, readonly string[]][]) {
    const at = known.map((one) => all.indexOf(one)).find((i) => i >= 0 && !used.has(i));
    if (at === undefined) continue;
    out.set(name, at);
    used.add(at);
  }
  return out;
}
/** Enough to read a file by: when, how much and whose. */
export const reads = (chosen: Chosen): boolean =>
  !!(chosen.date || chosen.posted) && !!chosen.amount && !!(chosen.tag || chosen.plate || chosen.unit);

/** The first rows of a file, as far as they are needed to say which column holds what. */
export function firstRows(text: string, most = Number.POSITIVE_INFINITY): string[][] {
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
export function headingsOf(rows: string[][]): { headings: Heading[]; named: boolean; rows: string[][] } {
  const filled = (row: string[]) => row.filter(Boolean).length;
  const most = Math.max(0, ...rows.map(filled));
  const at = rows.findIndex(
    (row) => filled(row) > 1 && filled(row) >= most * 0.6 && !row.some((cell) => isValue(cell)),
  );
  const names = rows[at] ?? [];
  const example = rows.slice(at + 1).find((row) => filled(row) > 1) ?? [];
  const all = names.map(plain);
  const wide = Math.max(names.length, example.length);
  // The server goes by a heading only where every column it is told of has one.
  const named = at >= 0;
  return {
    named,
    rows: rows.slice(at + 1),
    headings: Array.from({ length: wide }, (_, i) => {
      const name = names[i] ?? "";
      const alone = !!name && all.indexOf(plain(name)) === all.lastIndexOf(plain(name));
      const shown = example[i] ? ` (${example[i].slice(0, 24)})` : "";
      return { value: named && alone ? name : i + 1, name, label: `${name || `Column ${i + 1}`}${shown}` };
    }),
  };
}

export type Chosen = Partial<Record<ColumnName, string>>;

/**
 * Which column holds what, as far as the headings say it: just as the server reads it where it knows them,
 * and by likeness for the rest. A column is never two things.
 */
export function guess({ headings, named, rows }: ReturnType<typeof headingsOf>): Chosen {
  if (!named) return {};
  const names = headings.map(({ name }) => name);
  const known = usual(names);
  // "Transaction #" may only number a file's rows, and says nothing in the next.
  const id = known.get("id");
  if (
    id !== undefined &&
    /(number|#)$/.test(plain(names[id] ?? "")) &&
    rows.every((row) => /^\d{0,5}$/.test(row[id] ?? ""))
  )
    known.delete("id");
  const chosen: Chosen = Object.fromEntries([...known].map(([name, at]) => [name, String(at)]));
  if (reads(chosen)) return chosen;
  const taken = new Set([...known.values(), id]);
  for (const { name, like } of COLUMNS) {
    if (chosen[name]) continue;
    const at = headings.findIndex((one, i) => !taken.has(i) && !!one.name && like.test(one.name));
    if (at < 0) continue;
    taken.add(at);
    chosen[name] = String(at);
  }
  return chosen;
}
/** Whether the server reads the file by its headings alone. */
export const knows = ({ headings, named }: ReturnType<typeof headingsOf>): boolean =>
  named &&
  reads(
    Object.fromEntries([...usual(headings.map(({ name }) => name))].map(([name, at]) => [name, String(at)])),
  );

/** Which column holds what in this file, and whether the server has to be told so. */
export function choose(
  found: ReturnType<typeof headingsOf>,
  kept: Format["columns"] | undefined,
): { chosen: Chosen; tell: boolean } {
  const guessed = guess(found);
  if (!kept) return { chosen: guessed, tell: !knows(found) && reads(guessed) };
  const chosen = chosenFrom(kept, found.headings);
  if (Object.keys(chosen).length === Object.keys(kept).length) return { chosen, tell: false };
  // This file lacks a column the last one had, and the server would not read it that way.
  const both = { ...guessed, ...chosen };
  return { chosen: both, tell: reads(both) };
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
      typeof value === "number" ? value - 1 : headings.findIndex((one) => plain(one.name) === plain(value));
    if (at >= 0 && at < headings.length) chosen[name as ColumnName] = String(at);
  }
  return chosen;
}
