import type { Result } from "@olliefms/sdk";
import { EQUIPMENT } from "../loads/model.js";
import { COUNTRIES } from "../ui/countries.js";

export type Truck = Result<"trucks.get">;
export type Trailer = Result<"trailers.get">;
export type Driver = Result<"drivers.get">;
export type Kind = "truck" | "trailer" | "driver";
export type Thing = Truck | Trailer | Driver;
export const LISTS: Record<Kind, string> = { truck: "Trucks", trailer: "Trailers", driver: "Drivers" };

export const fleetPath = (kind: Kind, id: string): string => `/fleet/${kind}s/${id}`;
export const nameOf = (kind: Kind, thing: Thing): string =>
  "name" in thing ? thing.name : `${kind === "truck" ? "Truck" : "Trailer"} ${thing.unitNumber}`;

type Options = readonly (readonly [value: string, label: string])[];

/** One box of a form, named by the server's field. "mailingAddress.city" is a part of one saved whole. */
export interface Box {
  name: string;
  label: string;
  kind?: "line" | "number" | "date" | "area" | "choice" | "yesno" | "letters";
  options?: Options;
  most?: number;
  min?: number;
  max?: number;
  step?: number | "any";
  required?: boolean;
  type?: "tel" | "email";
  pattern?: string;
  hint?: string;
}
export interface Group {
  title: string;
  boxes: Box[];
}
export type Draft = Record<string, string>;

export const OWNED: Record<Truck["ownership"], string> = {
  fleet: "Company",
  leased: "Leasing company",
  owner_operator: "Owner-operator",
};
export const TRAILER_OWNED: Record<Trailer["ownership"], string> = {
  fleet: "Company",
  carrier: "Another carrier",
  customer: "Customer",
  other: "Other",
};
export const TAXED: Record<Truck["iftaCoverage"], string> = {
  own: "Our IFTA return",
  carrier: "Lessee carrier's return",
  none: "Not needed",
};
export const CLASSED: Record<Driver["classification"], string> = {
  company: "Company driver",
  owner_operator: "Owner-operator",
  lease_purchase: "Lease purchase",
};
export const ENDORSEMENTS: Record<Driver["cdlEndorsements"][number], string> = {
  H: "Hazardous materials",
  N: "Tank",
  P: "Passengers",
  S: "School bus",
  T: "Doubles and triples",
  X: "Tank and hazardous materials",
};

const LAST = new Date().getFullYear() + 2;
const about: Box[] = [
  { name: "year", label: "Year", kind: "number", min: 1900, max: LAST, step: 1 },
  { name: "make", label: "Make", most: 100 },
];
const plates: Box[] = [
  {
    name: "vin",
    label: "VIN",
    most: 17,
    pattern: "[A-HJ-NPR-Za-hj-npr-z0-9]+",
    hint: "No I, O or Q",
  },
  { name: "plate", label: "Plate", most: 20 },
  { name: "plateState", label: "Plate state, such as TX", most: 3 },
];
const dates: Box[] = [
  { name: "inspectionDueOn", label: "Annual inspection due", kind: "date" },
  { name: "registrationExpiresOn", label: "Registration expires", kind: "date" },
];
const notes: Group = {
  title: "Notes",
  boxes: [{ name: "notes", label: "Notes", kind: "area", most: 10_000 }],
};

/** The boxes for each kind, less the home terminal, which is chosen from a list that has to be read. */
export const FORMS: Record<Kind, Group[]> = {
  truck: [
    {
      title: "Truck",
      boxes: [
        { name: "unitNumber", label: "Unit number", required: true, most: 50 },
        ...about,
        { name: "model", label: "Model", most: 100 },
        { name: "sleeperBerth", label: "Sleeper", kind: "yesno" },
      ],
    },
    { title: "Registration", boxes: [...plates, ...dates] },
    {
      title: "Ownership",
      boxes: [
        { name: "ownership", label: "Owner", kind: "choice", options: Object.entries(OWNED) },
        { name: "ownerName", label: "Owner name", most: 200 },
        { name: "iftaCoverage", label: "Fuel tax", kind: "choice", options: Object.entries(TAXED) },
        { name: "axles", label: "Axles", kind: "number", min: 1, max: 20, step: 1 },
        {
          name: "registeredWeightLbs",
          label: "Registered weight, lb",
          kind: "number",
          min: 1,
          max: 200_000,
          step: 1,
        },
      ],
    },
    notes,
  ],
  trailer: [
    {
      title: "Trailer",
      boxes: [
        { name: "unitNumber", label: "Unit number", required: true, most: 50 },
        {
          name: "type",
          label: "Type",
          kind: "choice",
          required: true,
          options: [["", "Choose one"], ...Object.entries(EQUIPMENT)],
        },
        { name: "lengthFeet", label: "Length, ft", kind: "number", min: 0.01, max: 100, step: "any" },
        ...about,
      ],
    },
    { title: "Registration", boxes: [...plates, ...dates] },
    {
      title: "Ownership",
      boxes: [
        { name: "ownership", label: "Owner", kind: "choice", options: Object.entries(TRAILER_OWNED) },
        { name: "ownerName", label: "Owner name", most: 200 },
      ],
    },
    notes,
  ],
  driver: [
    {
      title: "Driver",
      boxes: [
        { name: "name", label: "Name", required: true, most: 200 },
        { name: "phone", label: "Phone", most: 40, type: "tel" },
        { name: "email", label: "Email", most: 254, type: "email" },
        {
          name: "classification",
          label: "Driver type",
          kind: "choice",
          options: Object.entries(CLASSED),
        },
        { name: "hiredOn", label: "Hired", kind: "date" },
        { name: "terminatedOn", label: "Termination date", kind: "date" },
      ],
    },
    {
      title: "License and medical card",
      boxes: [
        { name: "licenseNumber", label: "License number", most: 40 },
        { name: "licenseState", label: "License state, such as TX", most: 3 },
        { name: "licenseExpiresOn", label: "License expires", kind: "date" },
        {
          name: "cdlClass",
          label: "Class",
          kind: "choice",
          options: [
            ["", "Not set"],
            ["A", "A"],
            ["B", "B"],
            ["C", "C"],
          ],
        },
        { name: "medicalCardExpiresOn", label: "Medical card expires", kind: "date" },
        { name: "dateOfBirth", label: "Date of birth", kind: "date" },
        {
          name: "cdlEndorsements",
          label: "Endorsements",
          kind: "letters",
          options: Object.entries(ENDORSEMENTS),
        },
      ],
    },
    {
      title: "Emergency contact",
      boxes: [
        { name: "emergencyContact.name", label: "Name", most: 200 },
        { name: "emergencyContact.phone", label: "Phone", most: 40, type: "tel" },
        { name: "emergencyContact.relationship", label: "Relationship", most: 60 },
      ],
    },
    {
      title: "Home address",
      boxes: [
        { name: "mailingAddress.line1", label: "Address", most: 200 },
        { name: "mailingAddress.line2", label: "Address line 2", most: 200 },
        { name: "mailingAddress.city", label: "City", most: 100 },
        { name: "mailingAddress.state", label: "State or province, such as TX", most: 60 },
        { name: "mailingAddress.postalCode", label: "Postal code", most: 20 },
        { name: "mailingAddress.country", label: "Country", kind: "choice", options: COUNTRIES },
      ],
    },
    {
      title: "Preferences",
      boxes: [
        { name: "hasPet", label: "Travels with a pet", kind: "yesno" },
        { name: "smokes", label: "Smokes or vapes", kind: "yesno" },
      ],
    },
    notes,
  ],
};
/** Said by a new one's form until somebody says otherwise. */
export const STARTS: Record<Kind, Draft> = {
  truck: { ownership: "fleet", iftaCoverage: "own" },
  trailer: { ownership: "fleet" },
  driver: { classification: "company", "mailingAddress.country": "US" },
};
/** What a part saved whole can't be without, so that it is asked for before the server refuses it. */
export const WHOLE: Record<string, string[]> = {
  emergencyContact: ["name", "phone"],
  mailingAddress: ["line1", "city", "state", "postalCode"],
};
const TERMINAL: Box = { name: "terminalId", label: "Home terminal", kind: "choice" };
const FLEET: Box = { name: "fleetId", label: "Fleet", kind: "choice" };
export const boxesOf = (kind: Kind): Box[] => [...FORMS[kind].flatMap(({ boxes }) => boxes), TERMINAL, FLEET];

const at = (record: unknown, name: string): unknown =>
  name
    .split(".")
    .reduce<unknown>((value, key) => (value as Record<string, unknown> | null | undefined)?.[key], record);

/** What a record says, as its form's boxes hold it. */
export const draftOf = (boxes: Box[], record: unknown): Draft =>
  Object.fromEntries(
    boxes.map(({ name, kind }) => {
      const value = at(record, name);
      if (value === null || value === undefined) return [name, ""];
      if (kind === "letters") return [name, (value as string[]).join("")];
      if (kind === "yesno") return [name, value ? "yes" : "no"];
      return [name, String(value)];
    }),
  );

const read = (kind: Box["kind"], typed: string): unknown => {
  if (kind === "letters") return [...typed];
  if (!typed) return null;
  return kind === "number" ? Number(typed) : kind === "yesno" ? typed === "yes" : typed;
};

/** Only what changed, as the server takes it. A part saved whole goes whole, or null once it is emptied. */
export function changes(boxes: Box[], now: Draft, was: Draft): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const { name, kind } of boxes) {
    const typed = (now[name] ?? "").trim();
    if (typed === (was[name] ?? "").trim()) continue;
    const [whole = name, part] = name.split(".");
    if (part === undefined) body[name] = read(kind, typed);
    else if (!begun(now, whole) && !begun(was, whole)) continue;
    else if (!(whole in body)) {
      const parts = boxes
        .filter((box) => box.name.startsWith(`${whole}.`))
        .map((box) => [box.name.slice(whole.length + 1), (now[box.name] ?? "").trim()] as const);
      // The country alone is no address: it is what the others are read with.
      body[whole] = parts.some(([key, value]) => value && key !== "country")
        ? Object.fromEntries(
            parts.filter(([key, value]) => value || key !== "country").map(([k, v]) => [k, v || null]),
          )
        : null;
    }
  }
  return body;
}

/** Whether a part saved whole has been begun, so that the rest of it is needed. */
export const begun = (draft: Draft, whole: string): boolean =>
  Object.entries(draft).some(
    ([name, value]) => name.startsWith(`${whole}.`) && name !== `${whole}.country` && !!value.trim(),
  );

/** Whether somebody drives for the company still. */
export const works = (driver: Driver, today: string): boolean =>
  !driver.archived && !(driver.terminatedOn && driver.terminatedOn <= today);

/** What is wrong in the line-up: who sits idle and what stands empty. */
export function idle(trucks: Truck[], trailers: Trailer[], drivers: Driver[], today: string) {
  return {
    empty: trucks.filter((truck) => !truck.outOfService && !truck.driverIds.length),
    walking: drivers.filter((driver) => !driver.truckId && works(driver, today)),
    working: trucks.filter((truck) => truck.driverIds.length),
    unchecked: trailers.filter((trailer) => trailer.needsReview),
    off: [
      ...trucks.filter((truck) => truck.outOfService).map((unit) => ({ kind: "truck" as const, unit })),
      ...trailers
        .filter((trailer) => trailer.outOfService)
        .map((unit) => ({ kind: "trailer" as const, unit })),
    ],
    dropped: trailers.filter((trailer) => !trailer.truckId && !trailer.outOfService),
  };
}

export const byNumber = (a: { unitNumber: string }, b: { unitNumber: string }): number =>
  a.unitNumber.localeCompare(b.unitNumber, "en", { numeric: true });

/** "Dry van, 53 ft" */
export const trailerSays = (trailer: Trailer): string =>
  `${EQUIPMENT[trailer.type]}${trailer.lengthFeet ? `, ${trailer.lengthFeet} ft` : ""}`;
export const truckSays = (truck: Truck): string =>
  [truck.year, truck.make, truck.model].filter(Boolean).join(" ");
