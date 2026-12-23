import type { Body } from "@olliefms/sdk";
import { useQueryClient } from "@tanstack/react-query";
import { type ComponentProps, type FormEvent, useState } from "react";
import { useNavigate } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { openedOn, useSave } from "../save.js";
import { COUNTRIES } from "../ui/countries.js";
import { rowId, useRows } from "../ui/rows.js";
import { ZONES } from "../ui/zones.js";
import {
  type ContactRow,
  contactRows,
  contactsOf,
  type DateRow,
  dateRows,
  draftOf,
  type Facility,
  type FacilityDraft,
  type For,
  facilityPatch,
  hoursOf,
  hoursWrong,
  newContact,
  newDate,
  newOpen,
  type OpenRow,
  openRows,
  type Patch,
  relocated,
} from "./draft.js";
import { WEEK } from "./hours.js";

const FOR: [For, string][] = [
  ["", "Pickups and deliveries"],
  ["pickup", "Pickups only"],
  ["delivery", "Deliveries only"],
];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function FacilityForm({ facility }: { facility?: Facility }) {
  const { client } = useInstall().session;
  const queries = useQueryClient();
  const go = useNavigate();
  const online = useOnline();
  const [was] = useState(() => draftOf(facility));
  const [form, setForm] = useState(was);
  const open = useRows<OpenRow>(() => openRows(facility?.hours), "add-hours");
  const dates = useRows<DateRow>(() => dateRows(facility?.hours), "add-date");
  const contacts = useRows<ContactRow>(() => contactRows(facility), "add-contact");
  const [first] = useState(() => ({
    hours: hoursOf(open.rows, dates.rows),
    contacts: contactsOf(contacts.rows),
  }));
  const [wrong, setWrong] = useState("");
  useTitle(facility ? `Edit ${facility.name}` : "New facility");
  const [guard] = useState(() => openedOn("facility"));
  const save = useSave(
    async (body: Patch, idempotencyKey) => {
      if (!facility) return client.facilities.create(body as Body<"facilities.create">, { idempotencyKey });
      await guard(idempotencyKey, async () => {
        const now = await client.facilities.get(facility.id);
        return (
          Object.keys(facilityPatch(draftOf(now), was)).some((name) => name in body) ||
          ("address" in body && !same(now.geofencePolygon, facility.geofencePolygon)) ||
          ("hours" in body && !same(now.hours, facility.hours)) ||
          ("contacts" in body && !same(now.contacts, facility.contacts))
        );
      });
      return client.facilities.update(facility.id, body, { idempotencyKey });
    },
    () => {
      for (const key of ["facilities", "find", "tips", "trips", "loads"])
        queries.invalidateQueries({ queryKey: [key] });
    },
  );
  const send = (e: FormEvent) => {
    e.preventDefault();
    const problem = hoursWrong(open.rows, dates.rows);
    setWrong(problem);
    if (problem) return;
    const now = { hours: hoursOf(open.rows, dates.rows), contacts: contactsOf(contacts.rows) };
    const body: Patch = {
      ...facilityPatch(form, was),
      ...(same(now.hours, first.hours) ? {} : { hours: now.hours }),
      ...(same(now.contacts, first.contacts) ? {} : { contacts: now.contacts }),
    };
    if (facility && !Object.keys(body).length) return go(`/facilities/${facility.id}`);
    save.mutate(body, { onSuccess: (saved) => go(`/facilities/${saved.id}`) });
  };
  const set = (name: keyof FacilityDraft, value: string) => setForm({ ...form, [name]: value });
  const box = (name: keyof FacilityDraft, label: string, more: ComponentProps<"input"> = {}) => (
    <label className="field">
      {label}
      <input value={form[name]} onChange={(e) => set(name, e.target.value)} maxLength={200} {...more} />
    </label>
  );
  const words = (name: keyof FacilityDraft, label: string, most: number) => (
    <label className="field">
      {label}
      <textarea rows={4} maxLength={most} value={form[name]} onChange={(e) => set(name, e.target.value)} />
    </label>
  );
  return (
    <>
      <h1>{facility ? `Edit ${facility.name}` : "New facility"}</h1>
      <form className="form" onSubmit={send}>
        <fieldset className="card">
          <legend>Facility</legend>
          {box("name", "Name", { required: true })}
          <div className="pair">
            {box("line1", "Address", { required: true })}
            {box("line2", "Address line 2")}
            {box("city", "City", { required: true, maxLength: 100 })}
            {box("state", "State or province, such as TX", { required: true, maxLength: 64 })}
            {box("postalCode", "Postal code", { maxLength: 20 })}
            <label className="field">
              Country
              <select value={form.country} onChange={(e) => set("country", e.target.value)}>
                {!COUNTRIES.some(([code]) => code === form.country) && <option>{form.country}</option>}
                {COUNTRIES.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {box("tags", "Tags (comma-separated)", { maxLength: 3000 })}
          </div>
          <p className="late" role="status">
            {facility && relocated(form, was) && (
              <>
                {form.lat.trim() &&
                  form.lat === was.lat &&
                  form.lng === was.lng &&
                  "The coordinates below stay as entered. If the facility moved, clear or change them. "}
                {facility.geofencePolygon && "The drawn geofence is removed, and the radius is used instead."}
              </>
            )}
          </p>
        </fieldset>
        <fieldset className="card">
          <legend>For drivers</legend>
          {words("driverInstructions", "Driver instructions (gate, check-in, docks)", 2000)}
          <label className="field">
            Appointments
            <select value={form.appointment} onChange={(e) => set("appointment", e.target.value)}>
              <option value="">Not known</option>
              <option value="yes">Required</option>
              <option value="no">Not needed</option>
            </select>
          </label>
        </fieldset>
        <fieldset className="card">
          <legend>Hours (local time)</legend>
          {open.rows.map((row, i) => (
            <fieldset className="stop" key={row.key} id={rowId(row.key)} tabIndex={-1}>
              <legend>Hours {i + 1}</legend>
              <div className="days">
                {WEEK.map(([day, name]) => (
                  <label key={day}>
                    <input
                      type="checkbox"
                      checked={row.days.includes(day)}
                      onChange={(e) =>
                        open.set(row.key, {
                          days: WEEK.map(([one]) => one).filter((one) =>
                            one === day ? e.target.checked : row.days.includes(one),
                          ),
                        })
                      }
                    />
                    {name}
                  </label>
                ))}
              </div>
              <Times row={row} set={(change) => open.set(row.key, change)} />
              <div className="actions">
                <button type="button" className="button quiet" onClick={() => open.remove(row.key)}>
                  Remove<span className="hidden"> hours {i + 1}</span>
                </button>
              </div>
            </fieldset>
          ))}
          {dates.rows.map((row, i) => (
            <fieldset className="stop" key={row.key} id={rowId(row.key)} tabIndex={-1}>
              <legend>Holiday or exception {i + 1}</legend>
              <div className="pair">
                <label className="field">
                  Date
                  <input
                    type="date"
                    required
                    value={row.date}
                    onChange={(e) => dates.set(row.key, { date: e.target.value })}
                  />
                </label>
                <label className="field">
                  Open
                  <select
                    value={row.closed ? "closed" : "open"}
                    onChange={(e) => dates.set(row.key, { closed: e.target.value === "closed" })}
                  >
                    <option value="closed">Closed</option>
                    <option value="open">Special hours</option>
                  </select>
                </label>
                <label className="field">
                  Note (drivers see it)
                  <input
                    maxLength={200}
                    value={row.note}
                    onChange={(e) => dates.set(row.key, { note: e.target.value })}
                  />
                </label>
              </div>
              {!row.closed && <Times row={row} set={(change) => dates.set(row.key, change)} />}
              <div className="actions">
                <button type="button" className="button quiet" onClick={() => dates.remove(row.key)}>
                  Remove<span className="hidden"> exception {i + 1}</span>
                </button>
              </div>
            </fieldset>
          ))}
          <div className="actions">
            <button type="button" id="add-hours" className="button quiet" onClick={() => open.add(newOpen())}>
              Add hours
            </button>
            <button type="button" id="add-date" className="button quiet" onClick={() => dates.add(newDate())}>
              Add holiday or exception
            </button>
          </div>
        </fieldset>
        <fieldset className="card">
          <legend>Contacts</legend>
          {contacts.rows.map((row, i) => (
            <fieldset className="stop" key={row.key} id={rowId(row.key)} tabIndex={-1}>
              <legend>Contact {i + 1}</legend>
              <ContactBoxes row={row} set={(change) => contacts.set(row.key, change)} />
              <div className="actions">
                <button type="button" className="button quiet" onClick={() => contacts.remove(row.key)}>
                  Remove<span className="hidden"> contact {i + 1}</span>
                </button>
              </div>
            </fieldset>
          ))}
          <div className="actions">
            <button
              type="button"
              id="add-contact"
              className="button quiet"
              disabled={contacts.rows.length >= 50}
              onClick={() => contacts.add(newContact())}
            >
              Add contact
            </button>
          </div>
        </fieldset>
        <fieldset className="card">
          <legend>Location</legend>
          <div className="pair">
            {box("lat", "Latitude (blank: from address)", {
              type: "number",
              step: "any",
              min: -90,
              max: 90,
              required: !!form.lng.trim(),
            })}
            {box("lng", "Longitude (blank: from address)", {
              type: "number",
              step: "any",
              min: -180,
              max: 180,
              required: !!form.lat.trim(),
            })}
            <label className="field">
              Time zone
              <select value={form.timezone} onChange={(e) => set("timezone", e.target.value)}>
                <option value="">From location</option>
                {form.timezone && !ZONES.some(([zone]) => zone === form.timezone) && (
                  <option>{form.timezone}</option>
                )}
                {ZONES.map(([zone, name]) => (
                  <option key={zone} value={zone}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {!facility?.geofencePolygon &&
              box("radius", "Geofence radius, meters (blank: default)", {
                type: "number",
                min: 50,
                max: 5000,
              })}
          </div>
        </fieldset>
        <fieldset className="card">
          <legend>Office only</legend>
          {words("notes", "Internal notes", 10_000)}
        </fieldset>
        {(wrong || save.error) && (
          <p className="problem" role="alert">
            {wrong || save.error?.message}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button" disabled={save.isPending || !online}>
            {save.isPending ? "Saving…" : facility ? "Save changes" : "Add facility"}
          </button>
          <button
            type="button"
            className="button quiet"
            onClick={() => go(facility ? `/facilities/${facility.id}` : "/facilities")}
          >
            Cancel
          </button>
        </div>
      </form>
    </>
  );
}

type Timed = Pick<OpenRow, "allDay" | "opens" | "closes" | "for">;

function Times({ row, set }: { row: Timed; set: (change: Partial<Timed>) => void }) {
  return (
    <>
      <label>
        <input type="checkbox" checked={row.allDay} onChange={(e) => set({ allDay: e.target.checked })} />
        24 hours
      </label>
      <div className="pair">
        {!row.allDay && (
          <>
            <label className="field">
              Opens
              <input
                type="time"
                required
                value={row.opens}
                onChange={(e) => set({ opens: e.target.value })}
              />
            </label>
            <label className="field">
              Closes{row.opens && row.closes && row.closes <= row.opens && " (next day)"}
              <input
                type="time"
                required
                value={row.closes}
                onChange={(e) => set({ closes: e.target.value })}
              />
            </label>
          </>
        )}
        <label className="field">
          For
          <select value={row.for} onChange={(e) => set({ for: e.target.value as For })}>
            {FOR.map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
    </>
  );
}

function ContactBoxes({ row, set }: { row: ContactRow; set: (change: Partial<ContactRow>) => void }) {
  const box = (name: "name" | "role" | "phone" | "email", label: string, more: ComponentProps<"input">) => (
    <label className="field">
      {label}
      <input value={row[name]} onChange={(e) => set({ [name]: e.target.value })} {...more} />
    </label>
  );
  return (
    <>
      <div className="pair">
        {box("name", "Name", { maxLength: 200, required: !row.phone.trim() && !row.email.trim() })}
        {box("role", "Role", { maxLength: 100 })}
        {box("phone", "Phone", { type: "tel", maxLength: 50, required: row.forDrivers })}
        {box("email", "Email", { type: "email", maxLength: 320 })}
      </div>
      <label className="field">
        Internal notes
        <textarea
          rows={2}
          maxLength={2000}
          value={row.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={row.forDrivers}
          onChange={(e) => set({ forDrivers: e.target.checked })}
        />
        Drivers see name, role and phone
      </label>
    </>
  );
}
