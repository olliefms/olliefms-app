import { can as allows, OPERATIONS, type OperationId } from "@olliefms/sdk";
import type { Me } from "../auth/session.js";

// What a company has switched off is left out: menu entries, pages, fields and buttons. The server still
// answers reads of it, so its records open at their own addresses, to be read and to have things undone.

/** Who is asking. */
export type Asker = Pick<Me, "scopes" | "scopePrefix"> & Partial<Pick<Me, "features">>;

/** Each feature in the app's words, in the order the settings list them. */
export const FEATURE_WORDS: Record<string, { label: string; about: string }> = {
  invoicing: { label: "Invoicing", about: "Create, send and mark invoices paid" },
  receivables: {
    label: "Receivables",
    about: "Customer payments, adjustments, collections, aging, statements",
  },
  carrier_statements: {
    label: "Carrier statements",
    about: "Pay statements from a carrier you're leased to",
  },
  factoring: { label: "Factoring", about: "Factoring companies, schedules, reserves" },
  expenses: { label: "Expenses", about: "Fuel, tolls, repairs and their approval" },
  driver_pay: { label: "Driver pay", about: "Pay statements, deductions, escrow, per diem, bonuses" },
  accounting: { label: "Accounting", about: "Ledger, bills, bank accounts, reports" },
  ifta: { label: "Fuel tax", about: "Quarterly IFTA returns" },
  maintenance: { label: "Maintenance", about: "Work orders, service programs, defects" },
  inspections: { label: "Inspection reports", about: "Drivers' signed DVIRs" },
  compliance: { label: "Permits and insurance", about: "Permits, filings, insurance records" },
  hours_of_service: { label: "Hours of service", about: "Drivers' hours and trip plans that fit them" },
  scale_tickets: { label: "Scale tickets", about: "Scale tickets and axle weights" },
  tracking: { label: "Customer tracking", about: "Tracking links and updates for customers" },
  driver_tips: { label: "Driver tips", about: "Drivers' tips about stops" },
};
/** A feature's name in the app, also of one that is newer than the app. */
export const featureSays = (name: string): string =>
  FEATURE_WORDS[name]?.label ?? name.replace(/_/g, " ").replace(/^./, (first) => first.toUpperCase());

/** Whether the company has a feature on. A server from before the switches says nothing: all of it is. */
export const isOn = (me: Partial<Pick<Me, "features">>, feature: string | null | undefined): boolean =>
  !feature || !me.features || me.features.includes(feature);

/** Whether this person's access is enough, whatever the company has switched off. */
export const allowed = ({ scopes, scopePrefix }: Asker, ...operations: OperationId[]): boolean =>
  allows({ scopes, scopePrefix }, ...operations);

/**
 * Whether the app offers something: this person may do it, and the company has the feature on. Among old
 * records (`past`) of one that is off, reading them and taking something back are offered too.
 */
export function offers(me: Asker, operation: OperationId, past = false): boolean {
  if (!allowed(me, operation)) return false;
  const { feature, method, takenWhileOff } = OPERATIONS[operation];
  return isOn(me, feature) || (past && (takenWhileOff || method === "GET"));
}
export const can = (me: Asker, ...operations: OperationId[]): boolean =>
  operations.every((operation) => offers(me, operation));

/** Whose pages are whose, by the start of their address. The first that fits. */
const PAGES: [start: string, feature: string][] = [
  ["/billing/payments", "receivables"],
  ["/billing/factoring", "factoring"],
  ["/billing/carrier", "carrier_statements"],
  ["/billing", "invoicing"],
  ["/driver-pay", "driver_pay"],
  ["/expenses", "expenses"],
  ["/accounting", "accounting"],
  ["/fuel-tax", "ifta"],
  ["/maintenance/inspections", "inspections"],
  ["/maintenance", "maintenance"],
  ["/compliance/records", "compliance"],
  ["/compliance/all", "compliance"],
  ["/compliance/company", "compliance"],
  ["/compliance/new", "compliance"],
  ["/compliance/leases", "compliance"],
  ["/compliance/carriers", "compliance"],
];
/** The feature a page belongs to, when the company has it switched off. */
export function offAt(me: Partial<Pick<Me, "features">>, path: string): string | undefined {
  const feature = PAGES.find(([start]) => path === start || path.startsWith(`${start}/`))?.[1];
  return isOn(me, feature) ? undefined : feature;
}
/** Whether an address is a form, which nothing can be sent from while its feature is off. */
export const isForm = (path: string): boolean => /\/(new|edit|use)$/.test(path);
/** Where a feature's records are, for looking at them once it is off. */
export const pastPage = (feature: string): string | undefined =>
  PAGES.find(([, one]) => one === feature)?.[0];
/** Whether an address is one record's own, and not a list or a form. */
export const isRecord = (path: string): boolean =>
  /\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$|\/returns\/\d{4}-?Q[1-4]$/i.test(path);
