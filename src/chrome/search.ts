import type { OllieClient, OperationId } from "@olliefms/sdk";
import type { Me } from "../auth/session.js";
import { titleOf } from "../documents/model.js";
import { can } from "../features/model.js";
import { fleetPath } from "../fleet/model.js";
import { loadRoute, paper } from "../loads/model.js";
import type { Section } from "../sections.js";
import { crew, routeName } from "../trips/model.js";
import { type IconName, outline } from "../ui/Icon.js";

export interface Found {
  title: string;
  detail: string;
  /** Its page in the app. */
  path: string;
}
export interface FoundGroup {
  name: string;
  icon: string;
  items: Found[];
}
export interface Answered {
  groups: FoundGroup[];
  /** Some lists couldn't be read, so there may be more. */
  partial: boolean;
}

type Ask = { q: string; limit: number };
interface List {
  name: string;
  icon: IconName;
  /** The section its pages are in. Whoever doesn't have that one couldn't open what is found. */
  section: string;
  operation: OperationId;
  find: (client: OllieClient, ask: Ask, signal: AbortSignal) => Promise<Found[]>;
}

export const SHORTEST = 2;
export const LONGEST = 64;
const EACH = 5;

const said = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(", ");

/** Untyped, as every order is. A server that can't sort them overlooks it. */
const NEWEST: object = { sort: "-createdAt" };

const LISTS: List[] = [
  {
    name: "Trips",
    icon: "truck",
    section: "trips",
    operation: "trips.list",
    find: async (client, ask, signal) =>
      (await client.trips.list({ ...ask, order: "newest" }, { signal })).items.map((trip) => ({
        title: trip.tripNumber,
        detail: said(
          trip.stops && routeName(trip),
          crew(trip.drivers),
          trip.truck && `truck ${trip.truck.unitNumber}`,
        ),
        path: `/trips/${trip.id}`,
      })),
  },
  {
    name: "Loads",
    icon: "box",
    section: "loads",
    operation: "loads.list",
    find: async (client, ask, signal) =>
      (await client.loads.list({ ...ask, order: "newest" }, { signal })).items.map((load) => ({
        title: load.loadNumber,
        detail: said(load.stops && loadRoute(load), load.customer?.name),
        path: `/loads/${load.id}`,
      })),
  },
  {
    name: "Customers",
    icon: "people",
    section: "customers",
    operation: "customers.list",
    find: async (client, ask, signal) =>
      (await client.customers.list(ask, { signal })).items.map(({ id, name, billingAddress }) => ({
        title: name,
        detail: said(billingAddress?.city, billingAddress?.state),
        path: `/customers/${id}`,
      })),
  },
  {
    name: "Facilities",
    icon: "pin",
    section: "facilities",
    operation: "facilities.list",
    find: async (client, ask, signal) =>
      (await client.facilities.list(ask, { signal })).items.map(({ id, name, address }) => ({
        title: name,
        detail: said(address.city, address.state),
        path: `/facilities/${id}`,
      })),
  },
  {
    name: "Documents",
    icon: "file",
    section: "documents",
    operation: "documents.list",
    find: async (client, ask, signal) =>
      (await client.documents.list({ ...ask, ...NEWEST }, { signal })).items.map((document) => ({
        title: titleOf(document),
        detail: document.title ? paper(document.type) : "",
        path: `/documents/${document.id}`,
      })),
  },
  {
    name: "Drivers",
    icon: "person",
    section: "fleet",
    operation: "drivers.list",
    find: async (client, ask, signal) =>
      (await client.drivers.list(ask, { signal })).items.map(({ id, name }) => ({
        title: name,
        detail: "",
        path: fleetPath("driver", id),
      })),
  },
  {
    name: "Trucks",
    icon: "truck",
    section: "fleet",
    operation: "trucks.list",
    find: async (client, ask, signal) =>
      (await client.trucks.list(ask, { signal })).items.map(({ id, unitNumber, make, model }) => ({
        title: unitNumber,
        detail: [make, model].filter(Boolean).join(" "),
        path: fleetPath("truck", id),
      })),
  },
  {
    name: "Trailers",
    icon: "layers",
    section: "fleet",
    operation: "trailers.list",
    find: async (client, ask, signal) =>
      (await client.trailers.list(ask, { signal })).items.map(({ id, unitNumber, make }) => ({
        title: unitNumber,
        detail: make ?? "",
        path: fleetPath("trailer", id),
      })),
  },
  {
    name: "Invoices",
    icon: "bill",
    section: "billing",
    operation: "invoices.list",
    find: async (client, ask, signal) =>
      (await client.invoices.list(ask, { signal })).items.map(({ id, invoiceNumber, billTo }) => ({
        title: invoiceNumber,
        detail: billTo.name,
        path: `/billing/invoices/${id}`,
      })),
  },
];

/** Asks every list this person has. The server gives each person only what is theirs to see. */
export async function searchAll(
  client: OllieClient,
  me: Me,
  sections: Pick<Section, "id">[],
  words: string,
  signal: AbortSignal,
): Promise<Answered> {
  const q = words.trim().slice(0, LONGEST);
  if (q.length < SHORTEST) return { groups: [], partial: false };
  const theirs = LISTS.filter(
    ({ section, operation }) => sections.some(({ id }) => id === section) && can(me, operation),
  );
  const answers = await Promise.allSettled(
    theirs.map(({ find }) => find(client, { q, limit: EACH }, signal)),
  );
  signal.throwIfAborted();
  // One list that is refused or slow to come back mustn't hide the rest. None at all is a failure.
  const failed = answers.filter((answer) => answer.status === "rejected");
  if (failed.length && failed.length === answers.length) throw failed[0]?.reason;
  return {
    partial: failed.length > 0,
    groups: theirs.flatMap(({ name, icon }, i) => {
      const answer = answers[i];
      return answer?.status === "fulfilled" && answer.value.length
        ? [{ name, icon: outline(icon), items: answer.value }]
        : [];
    }),
  };
}
