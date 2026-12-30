import { type OperationId, reach } from "@olliefms/sdk";
import { LAST_SECTION_KEY, type Me } from "./auth/session.js";
import { type Asker as Allowed, allowed, can } from "./features/model.js";
import type { IconName } from "./ui/Icon.js";

export interface Section {
  id: string;
  label: string;
  icon: IconName;
  /** The header it stands under. Without one it is about the person or the app itself. */
  group?: (typeof GROUPS)[number];
  /** Where the app opens, above the headers. It gathers what the others hold, so it needs two of them. */
  first?: true;
  /** Among the first for a phone's bar. */
  bar?: true;
  /** Last for a phone's bar: looked up now and then, not worked from. */
  seldom?: true;
  /** What somebody shown only their own calls it. */
  own?: string;
  /** Nothing in it is for somebody shown only their own: what they may know of it is on another page. */
  fleet?: boolean;
  /** Only for somebody who drives: it is about them. */
  driver?: true;
  /** Once its feature is off it stays for whoever may use any of these: part of it is about them. */
  stays?: OperationId[];
  /** Its own address only leads on to the first of its pages. */
  leadsOn?: true;
  /** The section shows for someone who may use any of these. Never a role name. */
  needs: OperationId[];
}

/** What the menu's headers are, in order. */
export const GROUPS = ["Operations", "Fleet", "Finance"] as const;

/** The app's sections, in menu order. */
export const SECTIONS: Section[] = [
  {
    id: "home",
    label: "Home",
    icon: "home",
    first: true,
    bar: true,
    fleet: true,
    needs: [
      "trips.list",
      "loads.list",
      "maintenance.list",
      "compliance.records.list",
      "invoices.create",
      "settlements.approve",
      "expenses.review",
      "ifta.returns.file",
      "accounting.matchBankLines",
    ],
  },
  { id: "trips", label: "Trips", icon: "truck", group: "Operations", bar: true, needs: ["trips.list"] },
  {
    id: "loads",
    label: "Loads",
    icon: "box",
    group: "Operations",
    bar: true,
    fleet: true,
    needs: ["loads.list"],
  },
  { id: "map", label: "Map", icon: "map", group: "Operations", bar: true, needs: ["positions.latest"] },
  { id: "customers", label: "Customers", icon: "people", group: "Operations", needs: ["customers.list"] },
  { id: "facilities", label: "Facilities", icon: "pin", group: "Operations", needs: ["facilities.list"] },
  {
    id: "documents",
    label: "Documents",
    icon: "file",
    seldom: true,
    group: "Operations",
    fleet: true,
    needs: ["documents.list"],
  },
  {
    id: "fleet",
    label: "Equipment & drivers",
    icon: "layers",
    group: "Fleet",
    needs: ["drivers.list", "trucks.list"],
  },
  { id: "maintenance", label: "Maintenance", icon: "wrench", group: "Fleet", needs: ["maintenance.list"] },
  {
    id: "compliance",
    label: "Compliance",
    icon: "shield",
    group: "Fleet",
    stays: ["drivers.list", "trucks.list", "trailers.list"],
    needs: ["compliance.records.list"],
  },
  {
    id: "billing",
    label: "Billing",
    icon: "bill",
    group: "Finance",
    bar: true,
    needs: ["invoices.create", "payments.list", "carrierStatements.list"],
  },
  {
    id: "driver-pay",
    label: "Driver pay",
    own: "Pay",
    icon: "wallet",
    group: "Finance",
    needs: ["settlements.list"],
  },
  { id: "expenses", label: "Expenses", icon: "card", group: "Finance", needs: ["expenses.list"] },
  { id: "fuel-tax", label: "Fuel tax", icon: "fuel", group: "Finance", needs: ["ifta.returns.get"] },
  {
    id: "accounting",
    label: "Accounting",
    icon: "book",
    group: "Finance",
    needs: ["accounting.closeChecklist"],
  },
  {
    id: "me",
    label: "My records",
    icon: "clip",
    driver: true,
    leadsOn: true,
    needs: ["drivers.getOwn", "me.permitBook"],
  },
  {
    id: "settings",
    label: "Settings",
    icon: "gear",
    leadsOn: true,
    needs: ["brand.update", "idp.users.list", "terminals.update", "devices.createPairingCode", "export.get"],
  },
];

/**
 * The menu for these sections. The headers come once there is a list to find one's way in: with a handful
 * they would only be more to read. Those about the person or the app itself stand apart, by the account.
 * Home comes before them all, under no header.
 */
export function menuOf(theirs: Section[]) {
  const first = theirs.filter(({ first }) => first);
  const listed = theirs.filter(({ group }) => group);
  const groups = GROUPS.map((name) => ({
    name,
    sections: listed.filter(({ group }) => group === name),
  })).filter(({ sections }) => sections.length);
  const headed = listed.length > 6 && groups.length > 1;
  return {
    groups: headed
      ? [...(first.length ? [{ name: undefined, sections: first }] : []), ...groups]
      : [{ name: undefined, sections: [...first, ...listed] }],
    apart: theirs.filter(({ group, first }) => !group && !first),
  };
}

/** The four on a phone's bar: the most used, then the menu's order. */
export const barOf = (theirs: Section[]): Section[] =>
  [
    ...theirs.filter(({ bar }) => bar),
    ...theirs.filter(({ bar, seldom }) => !bar && !seldom),
    ...theirs.filter(({ seldom }) => seldom),
  ].slice(0, 4);

/** Who is asking, as far as the menu goes. */
export type Asker = Allowed & Partial<Pick<Me, "driverProfileId">>;

export function sectionsFor(me: Asker): Section[] {
  const theirs = each(me);
  return theirs.filter(({ first }) => !first || theirs.filter(({ group }) => group).length > 1);
}

const each = (me: Asker): Section[] =>
  SECTIONS.filter(
    ({ needs, fleet, driver, stays }) =>
      (!driver || me.driverProfileId) &&
      needs.some(
        (operation) =>
          (can(me, operation) || (allowed(me, operation) && stays?.some((one) => can(me, one)))) &&
          !(fleet && reach(me, operation) === "own"),
      ),
  ).map((section) =>
    section.own && section.needs.every((operation) => reach(me, operation) === "own")
      ? { ...section, label: section.own }
      : section,
  );

/** The same, with those that are only switched off: their old records still open. Home has none of its own. */
export function sectionsWithPast({ features, ...me }: Asker): Section[] {
  const now = sectionsFor({ ...me, ...(features && { features }) });
  return sectionsFor(me).filter(({ first }) => !first || now.some((section) => section.first));
}

export const keepSection = (section: Section) => localStorage.setItem(LAST_SECTION_KEY, section.id);

/**
 * Where the app opens: Home, and for somebody without one the section last used, else the first they have.
 * With no connection it is never Home, nearly all of which has to be asked for.
 */
export function homeSection(me: Asker, online = true): Section | undefined {
  const all = sectionsFor(me);
  const home = all.find(({ first }) => first);
  if (home && online) return home;
  const theirs = all.filter((section) => section !== home);
  const last = localStorage.getItem(LAST_SECTION_KEY);
  return theirs.find((section) => section.id === last) ?? barOf(theirs)[0];
}
