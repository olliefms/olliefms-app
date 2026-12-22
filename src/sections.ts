import { can, type OperationId } from "@olliefms/sdk";
import type { Me } from "./auth/session.js";
import type { IconName } from "./ui/Icon.js";

export interface Section {
  id: string;
  label: string;
  icon: IconName;
  /** The section shows for someone who may use any of these. Never a role name. */
  needs: OperationId[];
}

/** The app's sections, in menu order. */
export const SECTIONS: Section[] = [
  { id: "trips", label: "Trips", icon: "truck", needs: ["trips.list"] },
  { id: "loads", label: "Loads", icon: "box", needs: ["loads.list"] },
  { id: "map", label: "Map", icon: "map", needs: ["positions.latest"] },
  { id: "billing", label: "Billing", icon: "bill", needs: ["invoices.create", "payments.list"] },
  { id: "customers", label: "Customers", icon: "people", needs: ["customers.list"] },
  { id: "fleet", label: "Fleet", icon: "layers", needs: ["drivers.list", "trucks.list"] },
  { id: "maintenance", label: "Maintenance", icon: "wrench", needs: ["maintenance.list"] },
  { id: "compliance", label: "Compliance", icon: "shield", needs: ["compliance.records.list"] },
  { id: "driver-pay", label: "Driver pay", icon: "wallet", needs: ["settlements.list"] },
  { id: "expenses", label: "Expenses", icon: "receipt", needs: ["expenses.list"] },
  { id: "fuel-tax", label: "Fuel tax", icon: "fuel", needs: ["ifta.returns.get"] },
  { id: "accounting", label: "Accounting", icon: "book", needs: ["accounting.closeChecklist"] },
  { id: "settings", label: "Settings", icon: "gear", needs: ["brand.get", "idp.users.list"] },
];

export const sectionsFor = (me: Pick<Me, "scopes" | "scopePrefix">): Section[] =>
  SECTIONS.filter((section) => section.needs.some((operation) => can(me, operation)));

const lastKey = (me: Pick<Me, "id">) => `olliefms.last-section:${me.id}`;

export const keepSection = (me: Pick<Me, "id">, section: Section) =>
  localStorage.setItem(lastKey(me), section.id);

/** Where the app opens: the section last used, else the first one this person has. */
export function homeSection(me: Pick<Me, "id" | "scopes" | "scopePrefix">): Section | undefined {
  const theirs = sectionsFor(me);
  const last = localStorage.getItem(lastKey(me));
  return theirs.find((section) => section.id === last) ?? theirs[0];
}
