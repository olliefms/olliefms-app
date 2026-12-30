import type { Result } from "@olliefms/sdk";
import { type Kind as Fleet, fleetPath } from "../fleet/model.js";
import { type DocumentType, paper } from "../loads/model.js";
import { DAY } from "../time.js";

type Answer = Result<"documents.get">;
export type Link = Answer["links"][number];
export type Audience = Answer["audience"][number] & { name?: string | null };

/** A record a document is about: linked to it, or naming it as its own paper. */
export interface About {
  kind: string;
  id: string;
  name: string | null;
  /** What it is a part of: a stop's trip or load. */
  parentId: string | null;
}

/** A paper on file. A server from before the documents page names none of what it is about, nor who added it. */
export type Document = Omit<Answer, "audience"> & {
  audience: Audience[];
  about?: About[];
  aboutHidden?: number;
  uploadedByName?: string | null;
};

export const titleOf = ({ title, type }: Pick<Document, "title" | "type">): string => title ?? paper(type);

/** Every type, the paperwork of a load first. */
const TYPES: Record<DocumentType, true> = {
  rate_confirmation: true,
  bol: true,
  pod: true,
  lumper_receipt: true,
  scale_ticket: true,
  accessorial: true,
  invoice_backup: true,
  receipt: true,
  fuel_receipt: true,
  toll_receipt: true,
  parking_receipt: true,
  permit: true,
  lease_agreement: true,
  lease_statement: true,
  registration: true,
  insurance: true,
  certificate_of_insurance: true,
  inspection: true,
  ifta: true,
  license: true,
  medical_card: true,
  manual: true,
  policy: true,
  notice_of_assignment: true,
  letter_of_release: true,
  photo: true,
  other: true,
};
const MONEY: DocumentType[] = ["rate_confirmation", "accessorial", "invoice_backup", "lease_agreement"];
export const isMoney = (type: DocumentType): boolean => MONEY.includes(type);

/** The types this person can see and file, by name. Those about leases only where there are any. */
export const typesFor = (rates: boolean, leased = false): [DocumentType, string][] =>
  (Object.keys(TYPES) as DocumentType[])
    .filter((type) => (rates || !isMoney(type)) && (leased || !type.startsWith("lease_")))
    .map((type): [DocumentType, string] => [type, paper(type)])
    .sort(([a, one], [b, other]) =>
      a === "other" ? 1 : b === "other" ? -1 : one.localeCompare(other, "en-US"),
    );

const KINDS: Record<string, string> = {
  load: "Load",
  loadStop: "Load stop",
  trip: "Trip",
  tripStop: "Trip stop",
  driver: "Driver",
  truck: "Truck",
  trailer: "Trailer",
  customer: "Customer",
  expense: "Expense",
  maintenance: "Work order",
  defect: "Defect",
  complianceRecord: "Permit or policy",
  lease: "Lease",
  scaleTicket: "Scale ticket",
  facilityTip: "Driver tip",
  bill: "Bill",
  carrierStatement: "Carrier statement",
  payment: "Payment",
  payAdjustment: "Pay adjustment",
  safetyRecord: "Safety record",
  factoringNotice: "Factoring notice",
  tollImport: "Toll statement",
  invoice: "Invoice",
  terminal: "Terminal",
  allDrivers: "All drivers",
};
/** What sort of record it is, also one newer than the app. */
export const kindSays = (kind: string): string =>
  KINDS[kind] ??
  kind
    .replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)
    .replace(/^./, (first) => first.toUpperCase());

/** A record's name, after its kind unless the name says enough. */
export const recordSays = ({ kind, name }: { kind: string; name?: string | null }): string =>
  !name
    ? kindSays(kind)
    : ["customer", "driver"].includes(kind)
      ? name
      : // The server calls a lease "lease 12", as its number alone says little.
        `${kindSays(kind)} ${kind === "lease" ? name.replace(/^lease /, "") : name}`;

/** Where the pages of these records start. */
const PAGES: Partial<Record<string, string>> = {
  load: "/loads",
  trip: "/trips",
  customer: "/customers",
  expense: "/expenses",
  maintenance: "/maintenance/jobs",
  defect: "/maintenance/defects",
  complianceRecord: "/compliance/records",
  lease: "/compliance/leases",
  bill: "/accounting/bills",
  carrierStatement: "/billing/carrier",
  payment: "/billing/payments",
  invoice: "/billing/invoices",
};

/** Where a record opens, if it has a page. */
export function pathOf({ kind, id, parentId }: Pick<About, "kind" | "id" | "parentId">): string | undefined {
  if (kind === "driver" || kind === "truck" || kind === "trailer") return fleetPath(kind as Fleet, id);
  if (kind === "loadStop") return parentId ? `/loads/${parentId}` : undefined;
  if (kind === "tripStop") return parentId ? `/trips/${parentId}` : undefined;
  if (kind === "facilityTip") return parentId ? `/facilities/${parentId}` : undefined;
  if (kind === "factoringNotice") return parentId ? `/customers/${parentId}` : undefined;
  if (kind === "tollImport") return parentId ? `/expenses/tolls/accounts/${parentId}` : undefined;
  if (kind === "payAdjustment") return parentId ? `/driver-pay/drivers/${parentId}` : undefined;
  if (kind === "safetyRecord") return parentId ? fleetPath("driver", parentId) : undefined;
  const start = PAGES[kind];
  return start && `${start}/${id}`;
}

/** What it is about. An older server gives no names: then only its links, by their kind. */
export const aboutOf = ({ about, links }: Pick<Document, "about" | "links">): About[] =>
  about ?? links.map(({ kind, id }) => ({ kind, id, name: null, parentId: null }));

/** Whether it is known to be about nothing. An older server doesn't say that a bill or payment names a paper. */
export const isLoose = ({ about, aboutHidden = 0 }: Pick<Document, "about" | "aboutHidden">): boolean =>
  about !== undefined && !about.length && !aboutHidden;

/** Whether the drivers on a trip see it, without it being shared with them. */
export const onTrips = ({ links, type }: Pick<Document, "links" | "type">): boolean =>
  !isMoney(type) && links.some(({ kind }) => ["load", "loadStop", "trip", "tripStop"].includes(kind));

/** Whether the crews of leased trucks have it in their permit book. An agreement is there when its lease says so. */
export const inBooks = ({ links, type }: Pick<Document, "links" | "type">): boolean =>
  type === "lease_statement" && links.some(({ kind }) => kind === "lease");

/** Whether a record is linked, and not one that names the document itself, which only that record can change. */
export const isLink = ({ links }: Pick<Document, "links">, { kind, id }: Pick<About, "kind" | "id">) =>
  links.some((link) => link.kind === kind && link.id === id);

/** Whether a document may be archived by whoever added it, which is for a day. */
export const isRecentlyOwn = (
  { uploadedBy, createdAt }: Pick<Document, "uploadedBy" | "createdAt">,
  me: string,
  now: number,
): boolean => uploadedBy === me && now - Date.parse(createdAt) < DAY;

/** Tags as they are typed. */
export const tagsOf = (typed: string): string[] => [
  ...new Set(
    typed
      .split(",")
      .map((tag) => tag.trim().toLowerCase())
      .filter(Boolean),
  ),
];
