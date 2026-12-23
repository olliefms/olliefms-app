import { can, type OperationId, reach } from "@olliefms/sdk";
import { LAST_SECTION_KEY, type Me } from "./auth/session.js";
import type { IconName } from "./ui/Icon.js";

export interface Section {
  id: string;
  label: string;
  icon: IconName;
  /** What somebody shown only their own calls it. */
  own?: string;
  /** Nothing in it is for somebody shown only their own: what they may know of it is on another page. */
  fleet?: boolean;
  /** Only for somebody who drives: it is about them. */
  driver?: true;
  /** The section shows for someone who may use any of these. Never a role name. */
  needs: OperationId[];
}

/** The app's sections, in menu order. */
export const SECTIONS: Section[] = [
  { id: "trips", label: "Trips", icon: "truck", needs: ["trips.list"] },
  { id: "loads", label: "Loads", icon: "box", fleet: true, needs: ["loads.list"] },
  { id: "map", label: "Map", icon: "map", needs: ["positions.latest"] },
  { id: "billing", label: "Billing", icon: "bill", needs: ["invoices.create", "payments.list"] },
  { id: "customers", label: "Customers", icon: "people", needs: ["customers.list"] },
  { id: "facilities", label: "Facilities", icon: "pin", needs: ["facilities.list"] },
  { id: "fleet", label: "Fleet", icon: "layers", needs: ["drivers.list", "trucks.list"] },
  { id: "maintenance", label: "Maintenance", icon: "wrench", needs: ["maintenance.list"] },
  { id: "compliance", label: "Compliance", icon: "shield", needs: ["compliance.records.list"] },
  { id: "driver-pay", label: "Driver pay", own: "Pay", icon: "wallet", needs: ["settlements.list"] },
  { id: "expenses", label: "Expenses", icon: "receipt", needs: ["expenses.list"] },
  { id: "fuel-tax", label: "Fuel tax", icon: "fuel", needs: ["ifta.returns.get"] },
  { id: "accounting", label: "Accounting", icon: "book", needs: ["accounting.closeChecklist"] },
  { id: "me", label: "My records", icon: "clip", driver: true, needs: ["drivers.getOwn", "me.permitBook"] },
  {
    id: "settings",
    label: "Settings",
    icon: "gear",
    needs: ["brand.update", "idp.users.list", "terminals.update", "devices.createPairingCode", "export.get"],
  },
];

/** Who is asking, as far as the menu goes. */
export type Asker = Pick<Me, "scopes" | "scopePrefix"> & Partial<Pick<Me, "driverProfileId">>;

export const sectionsFor = (me: Asker): Section[] =>
  SECTIONS.filter(
    ({ needs, fleet, driver }) =>
      (!driver || me.driverProfileId) &&
      needs.some((operation) => can(me, operation) && !(fleet && reach(me, operation) === "own")),
  ).map((section) =>
    section.own && section.needs.every((operation) => reach(me, operation) === "own")
      ? { ...section, label: section.own }
      : section,
  );

export const keepSection = (section: Section) => localStorage.setItem(LAST_SECTION_KEY, section.id);

/** Where the app opens: the section last used, else the first one this person has. */
export function homeSection(me: Asker): Section | undefined {
  const theirs = sectionsFor(me);
  const last = localStorage.getItem(LAST_SECTION_KEY);
  return theirs.find((section) => section.id === last) ?? theirs[0];
}
