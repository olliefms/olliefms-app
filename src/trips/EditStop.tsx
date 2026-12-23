import type { Body } from "@olliefms/sdk";
import { useState } from "react";
import { useInstall } from "../app.js";
import { openedOn } from "../save.js";
import { boxValue } from "../time.js";
import { Sheet, Zoned } from "../ui/Sheet.js";
import { place, type Stop, type Trip } from "./model.js";
import { useHolds, useTripSave } from "./queries.js";

const box = (iso: string | null, zone: string) => (iso ? boxValue(Date.parse(iso), zone) : "");

/** Refuses to write over what others changed at this stop since its form was opened. */
function useUnchanged(trip: Trip, stop: Stop, of: (stop: Stop) => unknown) {
  const { client } = useInstall().session;
  const [guard] = useState(() => openedOn("stop"));
  const was = JSON.stringify(of(stop));
  return (idempotencyKey: string) =>
    guard(idempotencyKey, async () => {
      const now = (await client.trips.get(trip.id)).stops?.find(({ id }) => id === stop.id);
      return !now || JSON.stringify(of(now)) !== was;
    });
}

const TIMES = ["eta", "actualArrival", "actualDeparture", "appointmentStart", "appointmentEnd"] as const;
type Times = Record<(typeof TIMES)[number], string>;
const timesOf = (stop: Stop) =>
  Object.fromEntries(TIMES.map((name) => [name, box(stop[name], stop.timezone)])) as Times;

/** What changed of a trip's stop. The plan of a stop of its own goes whole: an end needs its start. */
export function stopPatch(
  now: Times & { notes: string },
  was: Times & { notes: string },
): Body<"trips.updateStop"> {
  const planned = now.appointmentStart !== was.appointmentStart || now.appointmentEnd !== was.appointmentEnd;
  return {
    ...Object.fromEntries(
      (["eta", "actualArrival", "actualDeparture"] as const)
        .filter((name) => now[name] !== was[name])
        .map((name) => [name, now[name] || null]),
    ),
    ...(planned
      ? {
          appointmentStart: now.appointmentStart || null,
          appointmentEnd: (now.appointmentStart && now.appointmentEnd) || null,
        }
      : {}),
    ...(now.notes.trim() === was.notes.trim() ? {} : { notes: now.notes.trim() || null }),
  };
}

/** Corrects a stop's times on this trip, and what its driver is told. */
export function EditStop({ trip, stop: live, close }: { trip: Trip; stop: Stop; close: () => void }) {
  const { client } = useInstall().session;
  const [stop] = useState(live);
  const office = useHolds()("stops:write");
  const [was] = useState(() => ({ ...timesOf(stop), notes: stop.notes ?? "" }));
  const [now, setNow] = useState(was);
  const unchanged = useUnchanged(trip, stop, (s) => [timesOf(s), s.notes]);
  const save = useTripSave(async (body: Body<"trips.updateStop">, idempotencyKey) => {
    await unchanged(idempotencyKey);
    return client.trips.updateStop(trip.id, stop.id, body, { idempotencyKey });
  });
  const time = (name: keyof Times, words: string, min?: string) => (
    <label className="field">
      <Zoned words={words} zone={stop.timezone} />
      <input
        type="datetime-local"
        min={min || undefined}
        value={now[name]}
        onChange={(e) => setNow({ ...now, [name]: e.target.value })}
      />
    </label>
  );
  return (
    <Sheet
      title={`Edit stop, ${place(stop)}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const body = stopPatch(now, was);
        if (Object.keys(body).length) save.mutate(body, { onSuccess: close });
        else close();
      }}
    >
      {office && !stop.load && !stop.actualArrival && (
        <div className="pair">
          {time("appointmentStart", "Planned")}
          {time("appointmentEnd", "Window end", now.appointmentStart)}
        </div>
      )}
      {!stop.actualArrival && !stop.skipped && time("eta", "ETA")}
      {stop.actualArrival && (
        <div className="pair">
          {time("actualArrival", "Arrived")}
          {stop.actualDeparture && time("actualDeparture", "Left", now.actualArrival)}
        </div>
      )}
      {office && (
        <label className="field">
          Driver notes
          <textarea
            rows={3}
            maxLength={10_000}
            value={now.notes}
            onChange={(e) => setNow({ ...now, notes: e.target.value })}
          />
        </label>
      )}
    </Sheet>
  );
}

type Booking = { kind: string; start: string; end: string; reference: string; notes: string };
const bookingOf = (stop: Stop): Booking => ({
  kind: stop.appointmentKind ?? "to_schedule",
  start: box(stop.appointmentStart, stop.timezone),
  end: box(stop.appointmentEnd, stop.timezone),
  reference: stop.loadStop?.reference ?? "",
  notes: stop.loadStop?.notes ?? "",
});

/** What changed of a load's stop. A booking goes whole, as its kind says which times it has. */
export function bookingPatch(now: Booking, was: Booking): Body<"loads.updateStop"> {
  const booked = now.kind !== was.kind || now.start !== was.start || now.end !== was.end;
  return {
    ...(!booked || (now.kind === "to_schedule" && was.kind === "to_schedule")
      ? {}
      : now.kind === "to_schedule"
        ? { appointmentKind: "to_schedule" }
        : {
            appointmentKind: now.kind as "appointment" | "fcfs",
            appointmentStart: now.start,
            appointmentEnd: now.end || null,
          }),
    ...(now.reference.trim() === was.reference.trim() ? {} : { reference: now.reference.trim() || null }),
    ...(now.notes.trim() === was.notes.trim() ? {} : { notes: now.notes.trim() || null }),
  };
}

/** Changes what is booked at a load's stop: it belongs to the load, whichever trip works it. */
export function EditBooking({ trip, stop: live, close }: { trip: Trip; stop: Stop; close: () => void }) {
  const { client } = useInstall().session;
  const [stop] = useState(live);
  const [was] = useState(() => bookingOf(stop));
  const [now, setNow] = useState(was);
  const set = (name: keyof Booking) => (e: { target: { value: string } }) =>
    setNow({ ...now, [name]: e.target.value });
  const unchanged = useUnchanged(trip, stop, bookingOf);
  const save = useTripSave(async (body: Body<"loads.updateStop">, idempotencyKey) => {
    await unchanged(idempotencyKey);
    return client.loads.updateStop(stop.load?.id as string, stop.loadStop?.id as string, body, {
      idempotencyKey,
    });
  });
  const fcfs = now.kind === "fcfs";
  return (
    <Sheet
      title={`Edit appointment, ${place(stop)}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const body = bookingPatch(now, was);
        if (Object.keys(body).length) save.mutate(body, { onSuccess: close });
        else close();
      }}
    >
      <p className="muted">Load {stop.load?.loadNumber}</p>
      <div className="pair">
        <label className="field">
          Time
          <select value={now.kind} onChange={set("kind")}>
            <option value="appointment">Appointment</option>
            <option value="fcfs">First come, first served</option>
            <option value="to_schedule">Not scheduled</option>
          </select>
        </label>
        <label className="field">
          {stop.type === "pickup" ? "Pickup number" : "Delivery number"}
          <input maxLength={100} value={now.reference} onChange={set("reference")} />
        </label>
        {now.kind !== "to_schedule" && (
          <>
            <label className="field">
              <Zoned words={fcfs ? "Opens" : "Time"} zone={stop.timezone} />
              <input type="datetime-local" required value={now.start} onChange={set("start")} />
            </label>
            <label className="field">
              {fcfs ? "Closes" : "Window end"}
              <input
                type="datetime-local"
                required={fcfs}
                min={now.start || undefined}
                value={now.end}
                onChange={set("end")}
              />
            </label>
          </>
        )}
      </div>
      <label className="field">
        Internal notes
        <textarea rows={3} maxLength={10_000} value={now.notes} onChange={set("notes")} />
      </label>
    </Sheet>
  );
}
