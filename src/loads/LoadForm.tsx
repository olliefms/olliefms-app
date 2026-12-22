import type { Body } from "@olliefms/sdk";
import { type FormEvent, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { openedOn } from "../save.js";
import { boxValue } from "../time.js";
import { useCan, useHolds } from "../trips/queries.js";
import { AddPlace } from "../ui/AddPlace.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { ZONES } from "../ui/zones.js";
import { EQUIPMENT, type Load, type LoadStop, RATES, type RateType } from "./model.js";
import { useLoadSave } from "./queries.js";

type Created = Body<"loads.create">;
type Patch = Body<"loads.update">;
type StopEntry = NonNullable<Patch["stops"]>[number];
type RateEntry = NonNullable<Patch["rateItems"]>[number];

export interface StopDraft {
  key: string;
  id?: string;
  type: LoadStop["type"];
  place: Choice | undefined;
  kind: LoadStop["appointmentKind"];
  start: string;
  end: string;
  reference: string;
  notes: string;
  /** Said by hand, where the place has no time zone on file. */
  zone: string;
}
export interface RateDraft {
  key: string;
  id?: string;
  type: RateType;
  description: string;
  amount: string;
  billed?: boolean;
}

const freshStop = (type: LoadStop["type"]): StopDraft => ({
  key: crypto.randomUUID(),
  type,
  place: undefined,
  kind: "appointment",
  start: "",
  end: "",
  reference: "",
  notes: "",
  zone: "",
});

export const stopDraft = (stop: LoadStop): StopDraft => ({
  key: stop.id,
  id: stop.id,
  type: stop.type,
  place: {
    id: stop.facility.id,
    label: stop.facility.name,
    more: `${stop.facility.city}, ${stop.facility.state}`,
  },
  kind: stop.appointmentKind,
  start: stop.appointmentStart ? boxValue(Date.parse(stop.appointmentStart), stop.timezone) : "",
  end: stop.appointmentEnd ? boxValue(Date.parse(stop.appointmentEnd), stop.timezone) : "",
  reference: stop.reference ?? "",
  notes: stop.notes ?? "",
  zone: "",
});
const rateDraft = (line: NonNullable<Load["rateItems"]>[number]): RateDraft => ({
  key: line.id,
  id: line.id,
  type: line.type,
  description: line.description ?? "",
  amount: String(line.amount),
  billed: !!line.billedOn,
});

/** What to send of the stops: nothing if they are as they were, and of each only what changed. */
export function stopEntries(now: StopDraft[], was: StopDraft[]): StopEntry[] | undefined {
  const entries = now.map((stop): StopEntry => {
    const old = was.find((s) => s.id && s.id === stop.id);
    const moved = stop.place?.id !== old?.place?.id;
    // A time is on the clock of its place, so another place needs it said again.
    const zoned = stop.zone !== (old?.zone ?? "");
    const timed =
      moved || zoned || stop.kind !== old?.kind || stop.start !== old.start || stop.end !== old.end;
    return {
      ...(old?.id ? { id: old.id } : {}),
      // The kind of service goes with picking up or delivering, and the name for the spot with the place.
      ...(stop.type === old?.type ? {} : { type: stop.type, ...(old ? { serviceType: null } : {}) }),
      ...(moved && stop.place ? { facilityId: stop.place.id, ...(old ? { label: null } : {}) } : {}),
      ...(stop.zone && zoned ? { timezone: stop.zone } : {}),
      ...(timed
        ? stop.kind === "to_schedule"
          ? { appointmentKind: stop.kind }
          : { appointmentKind: stop.kind, appointmentStart: stop.start, appointmentEnd: stop.end || null }
        : {}),
      ...(stop.reference === (old?.reference ?? "") ? {} : { reference: stop.reference || null }),
      ...(stop.notes === (old?.notes ?? "") ? {} : { notes: stop.notes || null }),
    };
  });
  return sameList(now, was) && entries.every((entry) => Object.keys(entry).length === 1)
    ? undefined
    : entries;
}

export function rateEntries(now: RateDraft[], was: RateDraft[]): RateEntry[] | undefined {
  const entries = now.map((line): RateEntry => {
    const old = was.find((l) => l.id && l.id === line.id);
    return {
      ...(old?.id ? { id: old.id } : {}),
      ...(line.type === old?.type ? {} : { type: line.type }),
      ...(line.description === (old?.description ?? "") ? {} : { description: line.description || null }),
      ...(old && Number(line.amount) === Number(old.amount) ? {} : { amount: Number(line.amount) }),
    };
  });
  return sameList(now, was) && entries.every((entry) => Object.keys(entry).length === 1)
    ? undefined
    : entries;
}
const sameList = (a: { key: string }[], b: { key: string }[]) =>
  a.length === b.length && a.every((item, i) => item.key === b[i]?.key);

const NUMBERS = [
  ["weightLbs", "Weight, lb", 1],
  ["pieceCount", "Pieces", 1],
  ["miles", "Loaded miles", 0.1],
  ["cargoValue", "Cargo value, $", 0.01],
] as const;
const WORDS = [
  ["specialInstructions", "Instructions for the driver"],
  ["notes", "Notes for the office only"],
] as const;

type Fields = Record<
  | "loadNumber"
  | "customerRef"
  | "commodity"
  | "equipmentType"
  | (typeof NUMBERS)[number][0]
  | (typeof WORDS)[number][0],
  string
>;
const fieldsOf = (load: Load | undefined): Fields => {
  const text = (value: string | number | null | undefined) =>
    value === null || value === undefined ? "" : String(value);
  return {
    loadNumber: text(load?.loadNumber),
    customerRef: text(load?.customerRef),
    commodity: text(load?.commodity),
    equipmentType: text(load?.equipmentType),
    weightLbs: text(load?.weightLbs),
    pieceCount: text(load?.pieceCount),
    miles: text(load?.miles),
    cargoValue: text(load?.cargoValue),
    specialInstructions: text(load?.specialInstructions),
    notes: text(load?.notes),
  };
};
/** Only the boxes that changed, as the server takes them. */
export function changedFields(now: Fields, was: Fields): Patch {
  const numbers = new Set<string>(NUMBERS.map(([name]) => name));
  return Object.fromEntries(
    Object.entries(now)
      .filter(([name, value]) => value.trim() !== was[name as keyof Fields].trim())
      .filter(([name, value]) => name !== "loadNumber" || value.trim())
      .map(([name, value]) => [
        name,
        value.trim() ? (numbers.has(name) ? Number(value) : value.trim()) : null,
      ]),
  );
}

/** Whether others have changed anything since that this would write over. The lists are replaced whole. */
export function clashes(body: Patch, now: Load, was: Load): boolean {
  const theirs = changedFields(fieldsOf(now), fieldsOf(was));
  return (
    Object.keys(theirs).some((name) => name in body) ||
    (!!body.customerId && now.customer?.id !== was.customer?.id) ||
    (body.hazmat !== undefined && now.hazmat !== was.hazmat) ||
    (!!body.stops && !!stopEntries((now.stops ?? []).map(stopDraft), (was.stops ?? []).map(stopDraft))) ||
    (!!body.rateItems &&
      !!rateEntries((now.rateItems ?? []).map(rateDraft), (was.rateItems ?? []).map(rateDraft)))
  );
}

/** A new load, or a change to one: only what is changed here is sent. */
export function LoadForm({ load: given }: { load?: Load }) {
  // As it was when opened: what others change meanwhile must not be written over.
  const [load] = useState(given);
  const [params] = useSearchParams();
  const { client } = useInstall().session;
  const go = useNavigate();
  const online = useOnline();
  const may = useCan();
  const holds = useHolds();
  const rates = holds("rates:write") && (!load || !!load.rateItems);
  const locked = load?.status === "invoiced";
  useTitle(load ? `Edit ${load.loadNumber}` : "New load");

  const [was] = useState(() => ({
    fields: fieldsOf(load),
    stops: (load?.stops ?? []).map(stopDraft),
    rates: (load?.rateItems ?? []).map(rateDraft),
  }));
  const [fields, setFields] = useState(was.fields);
  const [stops, setStops] = useState(load ? was.stops : [freshStop("pickup"), freshStop("delivery")]);
  const [lines, setLines] = useState<RateDraft[]>(
    load ? was.rates : [{ key: "first", type: "linehaul", description: "", amount: "" }],
  );
  const named = params.get("customer");
  const [customer, setCustomer] = useState<Choice | undefined>(
    load?.customer
      ? { id: load.customer.id, label: load.customer.name }
      : named
        ? { id: named, label: params.get("name") ?? "" }
        : undefined,
  );
  const [billingOnly, setBillingOnly] = useState(load?.kind === "administrative");
  const [hazmat, setHazmat] = useState(!!load?.hazmat);
  const [adding, setAdding] = useState<string>();

  const [guard] = useState(() => openedOn("load"));
  const save = useLoadSave(async (body: Patch, idempotencyKey) => {
    if (!load) return client.loads.create(body as Created, { idempotencyKey });
    await guard(idempotencyKey, async () => clashes(body, await client.loads.get(load.id), load));
    return client.loads.update(load.id, body, { idempotencyKey });
  });
  const send = (e: FormEvent) => {
    e.preventDefault();
    const priced = lines.filter((line) => line.amount.trim() || line.id);
    const newStops = billingOnly ? undefined : stopEntries(stops, was.stops);
    const newRates = rates ? rateEntries(priced, was.rates) : undefined;
    const body: Patch = {
      ...changedFields(
        // Boxes that "billing only" hides keep what was typed, in case it is unticked, but aren't sent.
        !load && billingOnly
          ? {
              ...was.fields,
              loadNumber: fields.loadNumber,
              customerRef: fields.customerRef,
              notes: fields.notes,
            }
          : fields,
        was.fields,
      ),
      ...(customer && customer.id !== load?.customer?.id ? { customerId: customer.id } : {}),
      ...(hazmat === !!load?.hazmat || (!load && billingOnly) ? {} : { hazmat }),
      ...(!load && billingOnly ? { kind: "administrative" as const } : {}),
      ...(newStops ? { stops: newStops } : {}),
      ...(newRates ? { rateItems: newRates } : {}),
    };
    if (load && !Object.keys(body).length) return go(`/loads/${load.id}`);
    save.mutate(body, { onSuccess: (saved) => go(`/loads/${saved.id}`) });
  };
  const set = (name: keyof Fields) => (e: { target: { value: string } }) =>
    setFields({ ...fields, [name]: e.target.value });
  const setStop = (key: string, change: Partial<StopDraft>) =>
    setStops((all) => all.map((stop) => (stop.key === key ? { ...stop, ...change } : stop)));
  const setLine = (key: string, change: Partial<RateDraft>) =>
    setLines((all) => all.map((line) => (line.key === key ? { ...line, ...change } : line)));
  // The button that was pressed can go with its row, so the keyboard is put on the row that is meant.
  const [focus, setFocus] = useState<{ row: string | undefined }>();
  useEffect(() => {
    if (focus?.row) document.getElementById(`row-${focus.row}`)?.focus();
  }, [focus]);
  const move = (i: number, by: number) => {
    const next = [...stops];
    next.splice(i + by, 0, ...next.splice(i, 1));
    setStops(next);
    setFocus({ row: stops[i]?.key });
  };
  const without = <T extends { key: string }>(all: T[], key: string): T[] => {
    const i = all.findIndex((row) => row.key === key);
    setFocus({ row: (all[i - 1] ?? all[i + 1])?.key });
    return all.filter((row) => row.key !== key);
  };

  return (
    <>
      <h1>{load ? `Edit ${load.loadNumber}` : "New load"}</h1>
      {locked && (
        <p className="old">
          This load is invoiced, so only its office notes and charges not yet billed can change.
        </p>
      )}
      <form className="form" onSubmit={send}>
        <fieldset className="card" disabled={locked}>
          <legend>Order</legend>
          <Pick
            label="Customer"
            of="customers"
            value={customer}
            onChange={setCustomer}
            disabled={locked}
            find={async (q, signal) =>
              (await client.customers.list({ limit: 20, ...(q ? { q } : {}) }, { signal })).items.map(
                (c) => ({
                  id: c.id,
                  label: c.name,
                  ...(c.billingAddress
                    ? { more: `${c.billingAddress.city}, ${c.billingAddress.state}` }
                    : {}),
                }),
              )
            }
          />
          <div className="pair">
            <label className="field">
              Load number
              <input
                maxLength={64}
                required={!!load}
                placeholder={load ? undefined : "Left empty, the next one"}
                value={fields.loadNumber}
                onChange={set("loadNumber")}
              />
            </label>
            <label className="field">
              Customer's reference
              <input maxLength={100} value={fields.customerRef} onChange={set("customerRef")} />
            </label>
          </div>
          {!load && (
            <label>
              <input
                type="checkbox"
                checked={billingOnly}
                onChange={(e) => setBillingOnly(e.target.checked)}
              />
              Billing only, with nothing to move
            </label>
          )}
        </fieldset>
        {!billingOnly && (
          <fieldset className="card" disabled={locked}>
            <legend>Stops</legend>
            {stops.map((stop, i) => (
              <StopBoxes
                key={stop.key}
                stop={stop}
                number={i + 1}
                locked={locked}
                set={(change) => setStop(stop.key, change)}
                addPlace={may("facilities.create") ? () => setAdding(stop.key) : undefined}
                up={i > 0 ? () => move(i, -1) : undefined}
                remove={stops.length > 1 ? () => setStops(without(stops, stop.key)) : undefined}
              />
            ))}
            <div className="actions">
              <button
                type="button"
                className="button quiet"
                onClick={() => setStops([...stops, freshStop("pickup")])}
              >
                Add a pickup
              </button>
              <button
                type="button"
                className="button quiet"
                onClick={() => setStops([...stops, freshStop("delivery")])}
              >
                Add a delivery
              </button>
            </div>
          </fieldset>
        )}
        {rates && (
          <fieldset className="card">
            <legend>What the customer pays</legend>
            {lines.map((line, i) => (
              <div key={line.key} id={`row-${line.key}`} tabIndex={-1} className="rate">
                <label className="field">
                  Charge
                  <select
                    value={line.type}
                    disabled={!!line.billed}
                    onChange={(e) => setLine(line.key, { type: e.target.value as RateType })}
                  >
                    {Object.entries(RATES).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Details
                  <input
                    maxLength={200}
                    disabled={!!line.billed}
                    value={line.description}
                    onChange={(e) => setLine(line.key, { description: e.target.value })}
                  />
                </label>
                <label className="field">
                  Amount, $
                  <input
                    type="number"
                    step="0.01"
                    disabled={!!line.billed}
                    required={!!line.id || !!line.description}
                    value={line.amount}
                    onChange={(e) => setLine(line.key, { amount: e.target.value })}
                  />
                </label>
                {!line.billed && (
                  <button
                    type="button"
                    className="button quiet"
                    aria-label={`Remove charge ${i + 1}`}
                    onClick={() => setLines(without(lines, line.key))}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              className="button quiet"
              onClick={() =>
                setLines([
                  ...lines,
                  {
                    key: crypto.randomUUID(),
                    type: lines.length ? "fuel_surcharge" : "linehaul",
                    description: "",
                    amount: "",
                  },
                ])
              }
            >
              Add a charge
            </button>
          </fieldset>
        )}
        <fieldset className="card">
          <legend>{billingOnly ? "Notes" : "Freight"}</legend>
          {!billingOnly && (
            <>
              <div className="pair">
                <label className="field">
                  Commodity
                  <input
                    maxLength={200}
                    disabled={locked}
                    value={fields.commodity}
                    onChange={set("commodity")}
                  />
                </label>
                <label className="field">
                  Equipment
                  <select disabled={locked} value={fields.equipmentType} onChange={set("equipmentType")}>
                    <option value="">Not said</option>
                    {Object.entries(EQUIPMENT).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {NUMBERS.map(([name, label, step]) => (
                  <label key={name} className="field">
                    {label}
                    <input
                      type="number"
                      min={0}
                      step={step}
                      disabled={locked}
                      value={fields[name]}
                      onChange={set(name)}
                    />
                  </label>
                ))}
              </div>
              <label>
                <input
                  type="checkbox"
                  disabled={locked}
                  checked={hazmat}
                  onChange={(e) => setHazmat(e.target.checked)}
                />
                Placarded hazardous materials
              </label>
            </>
          )}
          {WORDS.filter(([name]) => !billingOnly || name === "notes").map(([name, label]) => (
            <label key={name} className="field">
              {label}
              <textarea
                rows={3}
                maxLength={10_000}
                disabled={locked && name !== "notes"}
                value={fields[name]}
                onChange={set(name)}
              />
            </label>
          ))}
        </fieldset>
        {save.error && (
          <p className="problem" role="alert">
            {save.error.message}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button" disabled={save.isPending || !online}>
            {save.isPending ? "Saving…" : load ? "Save changes" : "Make the load"}
          </button>
          <button
            type="button"
            className="button quiet"
            onClick={() => go(load ? `/loads/${load.id}` : "/loads")}
          >
            Cancel
          </button>
        </div>
      </form>
      {adding && (
        <AddPlace
          close={() => setAdding(undefined)}
          done={(place) => {
            setStop(adding, { place, zone: "" });
            setAdding(undefined);
          }}
        />
      )}
    </>
  );
}

function StopBoxes(props: {
  stop: StopDraft;
  number: number;
  locked: boolean;
  set: (change: Partial<StopDraft>) => void;
  addPlace: (() => void) | undefined;
  up: (() => void) | undefined;
  remove: (() => void) | undefined;
}) {
  const { stop, number, locked, set, addPlace, up, remove } = props;
  const { client } = useInstall().session;
  return (
    <fieldset className="stop" id={`row-${stop.key}`} tabIndex={-1}>
      <legend>
        Stop {number}, {stop.type}
      </legend>
      <div className="pair">
        <label className="field">
          Does
          <select value={stop.type} onChange={(e) => set({ type: e.target.value as StopDraft["type"] })}>
            <option value="pickup">Pick up</option>
            <option value="delivery">Deliver</option>
          </select>
        </label>
        <Pick
          label="Place"
          of="facilities"
          value={stop.place}
          onChange={(place) => set({ place, zone: "" })}
          disabled={locked}
          find={async (q, signal) =>
            (await client.facilities.list({ limit: 20, ...(q ? { q } : {}) }, { signal })).items.map((f) => ({
              id: f.id,
              label: f.name,
              more: `${f.address.city}, ${f.address.state}`,
              zone: f.timezone,
            }))
          }
        />
        {stop.place?.zone === null && (
          <label className="field">
            Time zone there, not known yet
            <select required value={stop.zone} onChange={(e) => set({ zone: e.target.value })}>
              <option value="">Choose one</option>
              {ZONES.map(([zone, name]) => (
                <option key={zone} value={zone}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          Time
          <select value={stop.kind} onChange={(e) => set({ kind: e.target.value as StopDraft["kind"] })}>
            <option value="appointment">Appointment</option>
            <option value="fcfs">First come, first served</option>
            <option value="to_schedule">Not booked yet</option>
          </select>
        </label>
        <label className="field">
          Pickup or delivery number
          <input
            maxLength={100}
            value={stop.reference}
            onChange={(e) => set({ reference: e.target.value })}
          />
        </label>
        {stop.kind !== "to_schedule" && (
          <>
            <label className="field">
              {stop.kind === "fcfs" ? "Opens, local time there" : "At, local time there"}
              <input
                type="datetime-local"
                required
                value={stop.start}
                onChange={(e) => set({ start: e.target.value })}
              />
            </label>
            <label className="field">
              {stop.kind === "fcfs" ? "Closes" : "Until, for a window"}
              <input
                type="datetime-local"
                required={stop.kind === "fcfs"}
                min={stop.start || undefined}
                value={stop.end}
                onChange={(e) => set({ end: e.target.value })}
              />
            </label>
          </>
        )}
      </div>
      <label className="field">
        Notes for this stop
        <textarea
          rows={2}
          maxLength={10_000}
          value={stop.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </label>
      <div className="actions">
        {addPlace && (
          <button type="button" className="button quiet" onClick={addPlace}>
            The place isn't listed
          </button>
        )}
        {up && (
          <button type="button" className="button quiet" onClick={up}>
            Move up
          </button>
        )}
        {remove && (
          <button type="button" className="button quiet" onClick={remove}>
            Remove stop
          </button>
        )}
      </div>
    </fieldset>
  );
}
