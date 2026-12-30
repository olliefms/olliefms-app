import type { Result } from "@olliefms/sdk";
import type { Item } from "../attention/attention.js";
import { dayFull, days, daysBetween } from "../time.js";
import type { Tone } from "../trips/model.js";
import { isLive, type Lease } from "./carriers.js";

export type ComplianceRecord = Result<"compliance.records.get">;
export type RecordType = Result<"compliance.types">["items"][number];
export type RecordKind = ComplianceRecord["kind"];
export type HolderKind = ComplianceRecord["holder"]["kind"];
export type Driver = Result<"drivers.list">["items"][number];
export type Truck = Result<"trucks.list">["items"][number];
export type Trailer = Result<"trailers.list">["items"][number];

export const KINDS: Record<RecordKind, string> = {
  permit: "Permit",
  filing: "Filing or registration",
  insurance: "Insurance",
};
export const HOLDERS: Record<HolderKind, string> = {
  company: "Company",
  driver: "Driver",
  truck: "Truck",
  trailer: "Trailer",
  carrier: "Carrier",
};
type Coverage = NonNullable<ComplianceRecord["insurance"]>["coverages"][number]["type"];
export const COVERAGES: Record<Coverage, string> = {
  auto_liability: "Auto liability",
  motor_truck_cargo: "Cargo",
  physical_damage: "Physical damage",
  general_liability: "General liability",
  workers_comp: "Workers' compensation",
  occupational_accident: "Occupational accident",
  non_trucking_liability: "Non-trucking liability",
  bobtail: "Bobtail",
  trailer_interchange: "Trailer interchange",
  reefer_breakdown: "Reefer breakdown",
  umbrella: "Umbrella",
  other: "Other",
};

export interface Holder {
  kind: HolderKind;
  id: string;
  name: string;
}

/** The dates kept on a driver, truck or trailer itself, not on a record of their own. */
export const FIELDS = {
  medicalCardExpiresOn: { what: "Medical card", item: "medical_card", type: "medical_card" },
  licenseExpiresOn: { what: "Commercial license", item: "license", type: "license" },
  inspectionDueOn: { what: "Annual inspection", item: "annual_inspection", type: "inspection" },
  registrationExpiresOn: { what: "Registration", item: "registration", type: "registration" },
} as const;
export type Field = keyof typeof FIELDS;

/** Something that runs out, wherever its date is kept. */
export interface Paper {
  key: string;
  holder: Holder;
  what: string;
  /** Undefined: no date is on record. Null: it doesn't run out. */
  on: string | null | undefined;
  field?: Field;
  record?: ComplianceRecord;
}

export const holderPath = ({ kind, id }: Pick<Holder, "kind" | "id">): string =>
  kind === "company" ? "/compliance/company" : `/compliance/${kind}s/${id}`;

const fromFields = (holder: Holder, dates: Partial<Record<Field, string | null>>): Paper[] =>
  Object.entries(dates).map(([field, on]) => ({
    key: `${holder.id} ${field}`,
    holder,
    what: FIELDS[field as Field].what,
    on: on ?? undefined,
    field: field as Field,
  }));

/** Whether a record still stands for something: not archived, and not replaced by its next term. */
const counts = (record: ComplianceRecord): boolean =>
  !record.archived &&
  record.status !== "renewed" &&
  (record.status === "expired" || record.status === "expiring" || !record.renewedById);

/** Everything that runs out, or should be on record, of the company, its people and its equipment. */
export function papersOf(
  found: {
    records?: ComplianceRecord[];
    drivers?: Driver[];
    trucks?: Truck[];
    trailers?: Trailer[];
    leases?: Lease[];
  },
  today: string,
): Paper[] {
  const papers: Paper[] = [];
  // Nobody renews the card of someone who has left.
  for (const d of found.drivers ?? [])
    if (!d.terminatedOn || d.terminatedOn > today)
      papers.push(
        ...fromFields(
          { kind: "driver", id: d.id, name: d.name },
          { medicalCardExpiresOn: d.medicalCardExpiresOn, licenseExpiresOn: d.licenseExpiresOn },
        ),
      );
  const equipment = [
    ...(found.trucks ?? []).map((t) => ({ kind: "truck" as const, word: "Truck", ours: true, ...t })),
    ...(found.trailers ?? []).map((t) => ({
      kind: "trailer" as const,
      word: "Trailer",
      ours: t.ownership === "fleet",
      ...t,
    })),
  ];
  for (const { kind, word, id, unitNumber, ours, inspectionDueOn, registrationExpiresOn } of equipment)
    papers.push(
      ...fromFields({ kind, id, name: `${word} ${unitNumber}` }, { inspectionDueOn, registrationExpiresOn })
        // Another carrier's trailer is theirs to keep papers for.
        .filter(({ on }) => ours || on),
    );
  const here = {
    company: undefined,
    driver: found.drivers && new Set(papers.map(({ holder }) => holder.id)),
    truck: found.trucks && new Set(found.trucks.map(({ id }) => id)),
    trailer: found.trailers && new Set(found.trailers.map(({ id }) => id)),
    carrier: found.leases && new Set(found.leases.filter(isLive).map(({ carrier }) => carrier.id)),
  };
  for (const record of found.records ?? [])
    if (
      counts(record) &&
      // Nor the papers of a truck that was sold, of a carrier no truck is leased to, or a permit for a move that is over.
      here[record.holder.kind]?.has(record.holder.id ?? "") !== false &&
      !(record.tripId && record.status === "expired")
    )
      papers.push({
        key: record.id,
        holder: {
          kind: record.holder.kind,
          id: record.holder.id ?? "company",
          name: record.holder.kind === "company" ? "Company" : record.holder.label,
        },
        what: record.label,
        on: record.expiresOn,
        record,
      });
  return papers;
}

const byDay = (a: Paper, b: Paper) => (a.on ?? "").localeCompare(b.on ?? "") || a.what.localeCompare(b.what);
/** Those with a day they run out, the soonest first. */
export const running = (papers: Paper[]): (Paper & { on: string })[] =>
  papers.filter((paper): paper is Paper & { on: string } => !!paper.on).sort(byDay);

/** The month so many after another, both YYYY-MM. */
export function monthAfter(month: string, count: number): string {
  const [year = 0, number = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + count, 15)).toISOString().slice(0, 7);
}

/** How many run out in each of the next twelve months, this one first. */
export function yearAhead(papers: Paper[], today: string): { month: string; count: number }[] {
  const ahead = running(papers).filter(({ on }) => on >= today);
  return Array.from({ length: 12 }, (_, i) => {
    const month = monthAfter(today.slice(0, 7), i);
    return { month, count: ahead.filter(({ on }) => on.startsWith(month)).length };
  });
}

const SOON = 30;
/** How long something has left, in a few words. */
export function leftSays(on: string | null | undefined, today: string): { title: string; tone: Tone } {
  if (on === undefined) return { title: "No date on record", tone: "watch" };
  if (on === null) return { title: "No expiration", tone: "quiet" };
  const left = daysBetween(today, on);
  if (left < 0) return { title: `Expired ${days(-left)} ago`, tone: "bad" };
  if (left === 0) return { title: "Expires today", tone: "bad" };
  // Whole years, once there are two: nobody counts days that far ahead.
  const years = Number(on.slice(0, 4)) - Number(today.slice(0, 4)) - (on.slice(5) < today.slice(5) ? 1 : 0);
  if (years >= 2) return { title: `${years} years left`, tone: "quiet" };
  return { title: `${days(left)} left`, tone: left <= SOON ? "watch" : "quiet" };
}

const named = ({ type, label }: { type: string; label: string }) =>
  type === "truck" ? `Truck ${label}` : type === "trailer" ? `Trailer ${label}` : label;

const ITEM: Record<string, string> = Object.fromEntries(
  Object.values(FIELDS).map(({ item, what }) => [item, what.toLowerCase()]),
);
/** The field an item is about, where it is kept on a driver, truck or trailer. */
export const fieldOf = (item: Item): Field | undefined =>
  (Object.keys(FIELDS) as Field[]).find((field) => FIELDS[field].item === item.facts.item);

/** An item about a paper or a return, in the office's words. */
export function complianceWords(item: Item, today: string): { title: string; tone: Tone; more: string } {
  const { facts, subject, related } = item;
  const { dueOn } = facts;
  const day = dueOn ? dayFull(dueOn, today) : "";
  const left = dueOn ? daysBetween(today, dueOn) : 0;
  const tone: Tone = left <= 0 ? "bad" : "watch";
  if (item.kind === "ifta_return_due")
    return {
      title: `The ${subject.label} fuel tax return ${left < 0 ? `is ${days(-left)} late` : `is due ${day}`}`,
      tone,
      more: left < 0 ? `Was due ${day}.` : left > 0 ? `${days(left)} left.` : "Due today.",
    };
  const thing = ITEM[facts.item ?? ""];
  const whose = related[0];
  const what = thing
    ? `${named(subject)}'s ${thing}`
    : whose
      ? `${named(whose)}: ${subject.label}`
      : subject.label;
  if (left < 0) return { title: `${what} expired ${day}`, tone, more: `${days(-left)} ago.` };
  return { title: `${what} expires ${day}`, tone, more: left ? `${days(left)} left.` : "Due today." };
}

export const RECORD_STATUS: Record<ComplianceRecord["status"], string> = {
  pending: "Starts later",
  active: "In force",
  expiring: "Expiring soon",
  expired: "Expired",
  renewed: "Replaced by next term",
  archived: "Archived",
};
export const recordTone = (record: ComplianceRecord): Tone =>
  record.status === "expired" ? "bad" : record.status === "expiring" ? "watch" : "quiet";
