import type { Result } from "@olliefms/sdk";
import { STATUS as INVOICE_STATUS } from "../billing/model.js";
import { kindSays } from "../documents/model.js";
import { CARRIES, CATEGORIES, STATUS as EXPENSE_STATUS, FUELS, UNITS } from "../expenses/model.js";
import { EQUIPMENT, money, paper, RATES } from "../loads/model.js";
import { dayFull, dayOf, recorded, when } from "../time.js";
import { STATUS as TRIP_STATUS } from "../trips/model.js";
import { graceSays } from "../ui/Grace.js";

// The server's journal in the words of the screens: who changed what, from what to what. An event names
// every field that changed, and gives the values of those its reader may see.

export type Event = Result<"events.list">["items"][number];

export interface Line {
  label: string;
  /** Neither: the label says it all, as where the reader may not see the values. `to` alone: a plain fact. */
  from?: string;
  to?: string;
}

export interface Entry {
  id: number;
  at: string;
  who: string;
  /** The program somebody used, unless it was this one. */
  through?: string;
  title?: string;
  to?: string;
  lines: Line[];
}

type Fields = Record<string, unknown>;
const isFields = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const fields = (v: unknown): Fields => (isFields(v) ? v : {});
const text = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

/** "deadheadMiles" and "customer_cancelled" as words. */
export function words(name: string): string {
  const plain = name
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^(.+) id(s?)$/, "$1$2")
    .replace("cancelled", "canceled")
    .replace("tonu", "TONU")
    .replace("fcfs", "first come, first served");
  return `${plain[0]?.toUpperCase() ?? ""}${plain.slice(1)}`;
}

const LABELS: Record<string, string> = {
  links: "Filed under",
  deadheadMiles: "Empty miles",
  internalNotes: "Internal notes",
  specialInstructions: "Driver instructions",
  customerRef: "Customer reference",
  weightLbs: "Weight (lb)",
  grossLbs: "Gross weight (lb)",
  pieceCount: "Pieces",
  equipmentType: "Equipment",
  payRates: "Trip pay",
  driverRates: "Driver pay on this trip",
  tripNumber: "Trip number",
  dueOn: "Due",
  invoicedOn: "Invoice date",
  paidOn: "Paid on",
  expiresOn: "Expires",
  chargeTo: "Paid for by",
  eta: "ETA",
  actualArrival: "Arrived",
  actualDeparture: "Left",
  appointmentStart: "Appointment",
  appointmentEnd: "Appointment end",
  appointmentKind: "Appointment type",
  geofencePaused: "Geofence paused",
  arrivalGraceMinutes: "Arrival grace",
};
/** A trip's notes go to its driver; a load's never do. */
const labelOf = (kind: string, name: string): string =>
  name === "notes" && kind === "trip"
    ? "Driver notes"
    : name === "notes" && kind === "load"
      ? "Internal notes"
      : (LABELS[name] ?? words(name));

const MONEY = /^(amount|approvedAmount|balance|total|cargoValue|unitPrice)$/;
/** A price by the gallon is kept to a hundredth of a cent. */
const price = (value: number) =>
  value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 });
/** Said to have changed and no more: a trip never shows money, or how it is paid. */
const NOT_ON_A_TRIP = /^(payRates|driverRates|paidHours)$/;
const LOAD_STATUS: Record<string, string> = { open: "Open", invoiced: "Invoiced", cancelled: "Canceled" };
const CODES: Record<string, Record<string, string>> = {
  "trip.status": TRIP_STATUS,
  "load.status": LOAD_STATUS,
  "invoice.status": INVOICE_STATUS,
  "expense.status": EXPENSE_STATUS,
  "expense.category": CATEGORIES,
  "expense.chargeTo": CARRIES,
  "expense.fuelType": FUELS,
  "expense.unit": UNITS,
  "load.equipmentType": EQUIPMENT,
};
/** Fields whose value is a code. Any other text was typed by somebody, and stays as they wrote it. */
const CODED =
  /^(status|type|kind|category|chargeTo|paidBy|serviceType|appointmentKind|equipmentType|reason|delayReason|method|payMethod|fuelType|unit)$/;

const DATED = /(On|At|From|Until|Start|End|Arrival|Departure)$|^eta$/;
const ID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** Undefined: nothing that can be put in a few words. */
function say(kind: string, name: string, value: unknown, zone: string | undefined, now: number) {
  if (name === "arrivalGraceMinutes" && value === null && kind !== "customer") return "Default";
  if (value === null || value === undefined || value === "") return "None";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (name === "arrivalGraceMinutes" && typeof value === "number")
    return value ? graceSays(value) : "None (strict)";
  if (typeof value === "number")
    return MONEY.test(name) ? price(value) : value.toLocaleString("en-US", { maximumFractionDigits: 4 });
  if (typeof value === "string") {
    if (kind === "document" && name === "type") return paper(value);
    if (CODED.test(name)) return CODES[`${kind}.${name}`]?.[value] ?? words(value);
    if (DATED.test(name) && /^\d{4}-\d\d-\d\dT/.test(value)) return when(value, zone, now);
    if (DATED.test(name) && /^\d{4}-\d\d-\d\d$/.test(value)) return dayFull(value, dayOf(now));
    // An id by itself tells nobody anything.
    return ID.test(value) ? undefined : value;
  }
  if (Array.isArray(value)) {
    if (!value.length) return "None";
    const said = value.map((v) => (typeof v === "string" ? (ID.test(v) ? undefined : v) : called(v)));
    return said.every((v) => v !== undefined) ? said.join(", ") : undefined;
  }
  return called(value);
}
const called = (value: unknown): string | undefined => {
  const { name, unitNumber, tripNumber, loadNumber, invoiceNumber } = fields(value);
  return [name, unitNumber, tripNumber, loadNumber, invoiceNumber].map(text).find(Boolean);
};

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function line(
  kind: string,
  name: string,
  was: unknown,
  is: unknown,
  now: number,
  zone?: string,
  label = labelOf(kind, name),
): Line {
  const from = say(kind, name, was, zone, now);
  const to = say(kind, name, is, zone, now);
  if (from !== undefined && to !== undefined && from !== to) return { label, from, to };
  if (!was && is) return { label: `${label} added` };
  return { label: `${label} ${was && !is ? "removed" : "changed"}` };
}

const byId = (list: unknown): Map<string, Fields> =>
  new Map((Array.isArray(list) ? list : []).filter(isFields).map((item) => [String(item.id), item]));

const STOP = [
  "facility",
  "type",
  "label",
  "serviceType",
  "appointmentKind",
  "appointmentStart",
  "appointmentEnd",
  "arrivalGraceMinutes",
  "reference",
  "eta",
  "actualArrival",
  "actualDeparture",
  "skipped",
  "geofencePaused",
  "notes",
];
const stopName = (stop: Fields): string =>
  text(stop.label) ?? called(stop.facility) ?? text(stop.name) ?? "Stop";

function stopLines(kind: string, before: unknown, after: unknown, now: number): Line[] {
  const was = byId(before);
  const is = byId(after);
  const lines: Line[] = [];
  for (const [id, stop] of was) if (!is.has(id)) lines.push({ label: `${stopName(stop)} removed` });
  for (const [id, stop] of is) {
    const old = was.get(id);
    if (!old) {
      lines.push({ label: `${stopName(stop)} added` });
      continue;
    }
    for (const name of STOP) {
      if (same(old[name], stop[name])) continue;
      const label = `${stopName(stop)}, ${lower(name === "notes" ? "Stop notes" : labelOf(kind, name))}`;
      const said = line(kind, name, old[name], stop[name], now, text(stop.timezone), label);
      // A stop moved to another zone had its old time on the old one's clock.
      if (said.from && old[name] && DATED.test(name))
        said.from = say(kind, name, old[name], text(old.timezone), now) ?? said.from;
      // Before a truck has been somewhere there is nothing for its times to change from.
      lines.push(name.startsWith("actual") && !old[name] && said.to ? { label, to: said.to } : said);
    }
  }
  // Which stop moved is anybody's guess once two have changed places, so the whole order is given.
  const kept = (a: Map<string, Fields>, b: Map<string, Fields>) => [...a.keys()].filter((id) => b.has(id));
  if (!same(kept(was, is), kept(is, was))) {
    const order = (stops: Map<string, Fields>) => [...stops.values()].map(stopName).join(", ");
    lines.push({ label: "Stop order", from: order(was), to: order(is) });
  }
  return lines.length ? lines : [{ label: "Stops changed" }];
}
const lower = (label: string): string => (/^[A-Z]{2}/.test(label) ? label : label.toLowerCase());

function rateLines(before: unknown, after: unknown): Line[] {
  const was = byId(before);
  const is = byId(after);
  const said = (item: Fields | undefined) => {
    if (!item) return "None";
    const about = text(item.description);
    return `${money(Number(item.amount))}${about ? ` (${about})` : ""}`;
  };
  const lines = [...new Set([...was.keys(), ...is.keys()])].flatMap((id) => {
    const [old, item] = [was.get(id), is.get(id)];
    const kind = (f: Fields | undefined) => RATES[f?.type as keyof typeof RATES] ?? "Rate";
    if (old && item && old.type !== item.type)
      return [{ label: "Rate", from: `${kind(old)} ${said(old)}`, to: `${kind(item)} ${said(item)}` }];
    const [from, to] = [said(old), said(item)];
    return from === to ? [] : [{ label: kind(item ?? old), from, to }];
  });
  if (lines.length) return lines;
  // An invoice marks the lines it bills, which its own entry says.
  const billed = [...is].some(([id, item]) => !same(item.billedOn, was.get(id)?.billedOn));
  return billed ? [] : [{ label: "Rates changed" }];
}

/** What a paper was linked to or shared with, and no longer. The records are only told by their kind. */
function namedLines(name: "links" | "audience", was: unknown, is: unknown): Line[] {
  const all = (list: unknown) => (Array.isArray(list) ? list : []).filter(isFields);
  const without = (list: unknown, other: unknown) =>
    all(list).filter(({ kind, id }) => !all(other).some((one) => one.kind === kind && one.id === id));
  const said = ({ kind }: Fields) => {
    const what = lower(kindSays(String(kind)));
    return name === "links" ? `Link to ${what}` : `Sharing with ${what}`;
  };
  return [
    ...without(is, was).map((one) => ({ label: `${said(one)} added` })),
    ...without(was, is).map((one) => ({ label: `${said(one)} removed` })),
  ];
}

/** What an object changed inside itself, such as a trip's pay rates. */
function insideLines(kind: string, name: string, was: Fields, is: Fields, now: number): Line[] {
  const lines = [...new Set([...Object.keys(was), ...Object.keys(is)])]
    .filter((key) => !same(was[key], is[key]))
    .map((key) =>
      line(
        kind,
        key,
        was[key],
        is[key],
        now,
        undefined,
        `${labelOf(kind, name)}, ${lower(labelOf(kind, key))}`,
      ),
    );
  return lines.length ? lines : [{ label: `${labelOf(kind, name)} changed` }];
}

/** Said by the title, by another line, or only of use to a program. */
const UNSAID: Record<string, string[]> = {
  trip: ["planVersion"],
  expense: ["resubmission"],
  scale_ticket: ["voided"],
};

/** What a trip or load went through, each said by a stamp that is set and cleared. */
const STAMPS: Record<string, [set: string, cleared: string]> = {
  cancellation: ["Canceled", "Cancellation undone"],
  completion: ["Closed", "Reopened"],
  dispatch: ["Dispatched", "Dispatch undone"],
};

const NOUNS: Record<string, string> = {
  trip: "Trip",
  load: "Load",
  invoice: "Invoice",
  expense: "Expense",
  document: "Document",
  check_call: "Check call",
  scale_ticket: "Scale ticket",
  compliance_record: "Permit",
};
const VERBS: Record<string, string> = { created: "added", updated: "changed" };

interface Reader {
  /** The record whose history it is. */
  kind: "trip" | "load" | "document";
  /** This app, as the server knows it. */
  clientId: string;
  /** Whether the invoices themselves are in the history, and say what the load would say of them. */
  invoices: boolean;
  /** Whether this person has invoices' own pages. */
  billing: boolean;
  /** The clock of each of a trip's stops, and of the fleet. */
  zones?: ReadonlyMap<string, string>;
  fleet?: string;
  now?: number;
}

/** An event in words, or undefined where another one says the same. */
export function entryOf(event: Event, reader: Reader): Entry | undefined {
  const { kind: of, clientId, invoices, billing, zones, fleet, now = Date.now() } = reader;
  const { entityKind: kind, payload } = event;
  const what = event.type.slice(event.type.indexOf(".") + 1);
  const before = fields(payload.before);
  const after = fields(payload.after);
  const named = Array.isArray(payload.changed) ? payload.changed.map(String) : [];
  // Both of a team are given for either one, so that they are named once.
  let changed = [...new Set(named.map((name) => (name === "coDriverId" ? "driverId" : name)))].filter(
    (name) => !UNSAID[kind]?.includes(name),
  );
  const either = (name: string, values: Fields) =>
    name === "driverId" && !(name in values) ? values.coDriverId : values[name];

  let title: string | undefined;
  const lines: Line[] = [];

  if (kind === of && what === "created") title = "Created";
  else if (kind === "document" && of === kind && what === "archived") title = "Archived";
  else if (kind === of) {
    for (const [stamp, [set, cleared]] of Object.entries(STAMPS)) {
      if (!changed.includes(stamp) || (after[stamp] === undefined && before[stamp] === undefined)) continue;
      if (after[stamp] && before[stamp]) continue;
      // The next trip goes by itself when the one before is delivered, whoever recorded that.
      title = after[stamp]
        ? `${set}${stamp === "dispatch" && payload.afterTrip ? " automatically" : ""}`
        : cleared;
      const { reason, note } = fields(after[stamp]);
      if (reason) lines.push({ label: "Reason", to: words(String(reason)) });
      if (text(note)) lines.push({ label: "Note", to: String(note) });
      changed = changed.filter((name) => name !== stamp && name !== "status");
      break;
    }
    if (kind === "load" && changed.includes("invoice")) {
      // Billing a load marks its lines. Whoever may not see them would be told of rates that never changed.
      if (after.rateItems === undefined) changed = changed.filter((name) => name !== "rateItems");
      if (invoices) changed = changed.filter((name) => name !== "invoice");
    }
  } else {
    const noun =
      kind === "document"
        ? paper(text(payload.type)?.replace(/^other$/, "document") ?? "document")
        : kind === "expense" && text(payload.category)
          ? `${CATEGORIES[payload.category as keyof typeof CATEGORIES] ?? words(String(payload.category))} expense`
          : kind === "invoice" && text(payload.invoiceNumber)
            ? `Invoice ${payload.invoiceNumber}`
            : (NOUNS[kind] ?? words(kind));
    let verb = VERBS[what] ?? lower(words(what));
    if (kind === "expense" && what === "reviewed" && text(after.status)) {
      verb = lower(EXPENSE_STATUS[after.status as keyof typeof EXPENSE_STATUS] ?? String(after.status));
      changed = changed.filter((name) => name !== "status");
    }
    if (kind === "expense" && what === "voided") changed = changed.filter((name) => name !== "status");
    if (kind === "expense" && changed.includes("reimbursement")) {
      // Whoever may not see how a driver is paid is told of the change without either side of it.
      const [was, is] = [either("reimbursement", before), either("reimbursement", after)];
      if (isFields(is)) verb = "paid back outside a statement";
      else if (isFields(was)) verb = "no longer marked paid back";
      if (isFields(is) || isFields(was)) changed = changed.filter((name) => name !== "reimbursement");
    }
    const again = fields(after.resubmission);
    if (kind === "expense" && again.resubmittedAt) {
      verb = "resubmitted";
      changed = changed.filter((name) => name !== "status");
      if (text(again.note)) lines.push({ label: "Note", to: String(again.note) });
    }
    title = `${noun} ${verb}`;
  }
  if (kind === "trip" && isFields(payload.confirmation)) {
    title =
      payload.confirmation.via === "office"
        ? "Driver marked as told of the changes"
        : "Driver confirmed the changes";
    changed = changed.filter((name) => name !== "confirmations");
  }
  if (kind === "check_call") {
    const status = text(payload.status);
    title = status && status !== "other" ? `Check call: ${lower(words(status))}` : "Check call";
    if (payload.delayReason) lines.push({ label: "Reason", to: words(String(payload.delayReason)) });
    const eta = text(payload.eta);
    if (eta) {
      const zone = zones?.get(String(payload.tripStopId));
      // A stop that is no longer on the trip leaves the reader's clock, beside the other stops' own.
      const to = zone ? when(eta, zone, now) : recorded(eta, [...(zones?.values() ?? [])], now);
      lines.push({ label: "ETA", to });
    }
  }
  if (kind === "scale_ticket" && typeof payload.grossLbs === "number")
    lines.push({ label: "Gross weight", to: `${payload.grossLbs.toLocaleString("en-US")} lb` });
  if (text(payload.reason)) lines.push({ label: "Reason", to: String(payload.reason) });
  const waived = text(fields(payload.documentsWaived).reason);
  if (waived) lines.push({ label: "Documents waived", to: waived });

  for (const name of changed) {
    const [was, is] = [either(name, before), either(name, after)];
    const label = name === "driverId" && kind === "trip" ? "Drivers" : labelOf(kind, name);
    if (name === "delivery" && kind === "invoice") {
      const { method, status } = fields(payload.delivery);
      const to = [method, status].flatMap((v) => (text(v) ? [words(String(v))] : [])).join(", ");
      lines.push(to ? { label, to } : { label: `${label} changed` });
    } else if (was === undefined && is === undefined)
      lines.push({ label: name === "rateItems" ? "Rates or billing changed" : `${label} changed` });
    else if (same(was, is)) continue;
    else if (of === "trip" && (MONEY.test(name) || NOT_ON_A_TRIP.test(name)))
      lines.push({ label: `${label} changed` });
    else if (kind === "document" && (name === "links" || name === "audience"))
      lines.push(...namedLines(name, was, is));
    else if (name === "stops") lines.push(...stopLines(kind, was, is, now));
    else if (name === "rateItems") lines.push(...rateLines(was, is));
    else if (name === "review") {
      const note = text(fields(fields(is).review).note);
      if (note) lines.push({ label: "Note", to: note });
    } else if (name === "payment")
      lines.push(line(kind, "paidOn", fields(was).paidOn, fields(is).paidOn, now));
    else if (isFields(was) && isFields(is) && called(was) === undefined && called(is) === undefined)
      lines.push(...insideLines(kind, name, was, is, now));
    else lines.push(line(kind, name, was, is, now, fleet, label));
  }

  // One stop reached or left is what happened, not a field that changed.
  if (kind === "trip" && !title) {
    const moved = stopReached(before.stops, after.stops, now);
    if (moved) {
      title = moved.title;
      const at = lines.findIndex((l) => l.label === moved.label);
      if (at >= 0) lines.splice(at, 1);
    }
  }
  if (!title && !lines.length) return undefined;
  const page =
    kind === "invoice" && billing
      ? `/billing/invoices/${event.entityId}`
      : kind === "expense"
        ? `/expenses/${event.entityId}`
        : undefined;
  const through =
    event.clientId && event.clientId !== clientId ? (event.clientName ?? "another program") : undefined;
  return {
    id: event.id,
    at: event.occurredAt,
    who: whoOf(event),
    ...(through ? { through } : {}),
    ...(title ? { title } : {}),
    ...(page ? { to: page } : {}),
    lines,
  };
}

function stopReached(before: unknown, after: unknown, now: number) {
  const was = byId(before);
  const found = [...byId(after)].flatMap(([id, stop]) =>
    (["actualArrival", "actualDeparture"] as const).flatMap((name) =>
      text(stop[name]) && was.has(id) && !was.get(id)?.[name] ? [{ stop, name }] : [],
    ),
  );
  const [one] = found;
  if (!one || found.length > 1) return undefined;
  const { stop, name } = one;
  const label = `${stopName(stop)}, ${lower(LABELS[name] as string)}`;
  const verb = name === "actualArrival" ? "Arrived at" : "Left";
  return { title: `${verb} ${stopName(stop)}, ${when(String(stop[name]), text(stop.timezone), now)}`, label };
}

function whoOf({ actorKind, actorName, payload }: Event): string {
  if (payload.source === "geofence") return "Geofence";
  if (actorKind === "device") return actorName ? `Truck ${actorName}'s tablet` : "Truck tablet";
  if (actorName) return actorName;
  if (actorKind === "system") return "Automatic";
  return actorKind === "anonymous" ? "Not signed in" : "Unknown";
}

/** Entries in the order given, with two people of one name told apart. */
export function historyOf(events: Event[], reader: Reader): Entry[] {
  const known = new Map<string, Set<string>>();
  for (const { actorName, actorId } of events)
    if (actorName && actorId) known.set(actorName, (known.get(actorName) ?? new Set()).add(actorId));
  return events.flatMap((event) => {
    const entry = entryOf(event, reader);
    if (!entry) return [];
    const shared = event.actorName && event.actorId && (known.get(event.actorName)?.size ?? 0) > 1;
    return [shared ? { ...entry, who: `${entry.who} (${event.actorId?.slice(-4)})` } : entry];
  });
}
