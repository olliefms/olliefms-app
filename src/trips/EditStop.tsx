import type { Body } from "@olliefms/sdk";
import { useState } from "react";
import { useInstall } from "../app.js";
import { openedOn } from "../save.js";
import { boxValue } from "../time.js";
import { GraceBox, graceDefault, ownGrace } from "../ui/Grace.js";
import { Sheet, Zoned } from "../ui/Sheet.js";
import { place, type Stop, type Trip } from "./model.js";
import { useTripSave } from "./queries.js";

const box = (iso: string | null, zone: string) => (iso ? boxValue(Date.parse(iso), zone) : "");
/** A box left as it was sends the time itself: where clocks go back, the box alone could mean two. */
const sent = (now: string, was: string, iso: string | null): string | null =>
  now === was ? iso : now || null;

/** Refuses to write over what others changed since a form was opened, of what it is about to change. */
function useUnchanged<T extends object>(trip: Trip, stop: Stop, of: (stop: Stop) => T) {
  const { client } = useInstall().session;
  const [guard] = useState(() => openedOn("stop"));
  const [was] = useState(() => of(stop));
  return (idempotencyKey: string, body: object) =>
    guard(idempotencyKey, async () => {
      const found = (await client.trips.get(trip.id)).stops?.find(({ id }) => id === stop.id);
      const now = found && of(found);
      return !now || (Object.keys(body) as (keyof T)[]).some((name) => now[name] !== was[name]);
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
  stop: Pick<Stop, (typeof TIMES)[number]>,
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
          appointmentStart: sent(now.appointmentStart, was.appointmentStart, stop.appointmentStart),
          appointmentEnd: now.appointmentStart
            ? sent(now.appointmentEnd, was.appointmentEnd, stop.appointmentEnd)
            : null,
        }
      : {}),
    ...(now.notes.trim() === was.notes.trim() ? {} : { notes: now.notes.trim() || null }),
  };
}

/** Corrects a stop's times on this trip, and what its driver is told. */
export function EditStop(props: {
  trip: Trip;
  stop: Stop;
  times: boolean;
  notes: boolean;
  close: () => void;
}) {
  const { trip, stop: live, close } = props;
  const { client } = useInstall().session;
  const [stop] = useState(live);
  // As they were when it opened: what is on the form doesn't change under somebody's hands.
  const [{ times, notes }] = useState(props);
  const [was] = useState(() => ({ ...timesOf(stop), notes: stop.notes ?? "" }));
  const [now, setNow] = useState(was);
  const unchanged = useUnchanged(trip, stop, (s) => s);
  const save = useTripSave(async (body: Body<"trips.updateStop">, idempotencyKey) => {
    await unchanged(idempotencyKey, body);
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
      title={`Edit stop, ${place(stop, trip)}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const body = stopPatch(now, was, stop);
        if (Object.keys(body).length) save.mutate(body, { onSuccess: close });
        else close();
      }}
    >
      {times && notes && !stop.load && !stop.actualArrival && (
        <div className="pair">
          {time("appointmentStart", "Planned")}
          {time("appointmentEnd", "Window end", now.appointmentStart)}
        </div>
      )}
      {times && !stop.actualArrival && time("eta", "ETA")}
      {times && stop.actualArrival && (
        <div className="pair">
          {time("actualArrival", "Arrived")}
          {stop.actualDeparture && time("actualDeparture", "Left", now.actualArrival)}
        </div>
      )}
      {trip.status === "delivered" && was.actualDeparture && !now.actualDeparture && (
        <p className="old" role="status">
          Trip returns to in transit. A dispatched next trip stays dispatched.
        </p>
      )}
      {notes && (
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

type Booking = { kind: string; start: string; end: string; reference: string; notes: string; grace: string };
const bookingOf = (stop: Stop): Booking => ({
  kind: stop.appointmentKind ?? "to_schedule",
  start: box(stop.appointmentStart, stop.timezone),
  end: box(stop.appointmentEnd, stop.timezone),
  reference: stop.loadStop?.reference ?? "",
  notes: stop.loadStop?.notes ?? "",
  grace: ownGrace(stop.arrivalGrace),
});

/** What changed of a load's stop. A booking goes whole, as its kind says which times it has. */
export function bookingPatch(
  now: Booking,
  was: Booking,
  stop: Pick<Stop, "appointmentStart" | "appointmentEnd">,
): Body<"loads.updateStop"> {
  const booked = now.kind !== was.kind || now.start !== was.start || now.end !== was.end;
  return {
    ...(!booked || (now.kind === "to_schedule" && was.kind === "to_schedule")
      ? {}
      : now.kind === "to_schedule"
        ? { appointmentKind: "to_schedule" }
        : {
            appointmentKind: now.kind as "appointment" | "fcfs",
            appointmentStart: sent(now.start, was.start, stop.appointmentStart) ?? now.start,
            appointmentEnd: sent(now.end, was.end, stop.appointmentEnd),
          }),
    ...(now.reference.trim() === was.reference.trim() ? {} : { reference: now.reference.trim() || null }),
    ...(now.notes.trim() === was.notes.trim() ? {} : { notes: now.notes.trim() || null }),
    ...(now.grace === was.grace || now.kind === "to_schedule"
      ? {}
      : { arrivalGraceMinutes: now.grace ? Number(now.grace) : null }),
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
  const unchanged = useUnchanged(trip, stop, (s) => ({
    appointmentKind: s.appointmentKind,
    appointmentStart: s.appointmentStart,
    appointmentEnd: s.appointmentEnd,
    reference: s.loadStop?.reference,
    notes: s.loadStop?.notes,
    arrivalGraceMinutes: ownGrace(s.arrivalGrace),
  }));
  const save = useTripSave(async (body: Body<"loads.updateStop">, idempotencyKey) => {
    await unchanged(idempotencyKey, body);
    return client.loads.updateStop(stop.load?.id as string, stop.loadStop?.id as string, body, {
      idempotencyKey,
    });
  });
  const fcfs = now.kind === "fcfs";
  // Once the truck is there, what was booked stays as it was.
  const [reached] = useState(!!live.actualArrival);
  return (
    <Sheet
      title={`${!reached ? "Edit appointment" : stop.arrivalGrace ? "Edit number, grace and notes" : "Edit number and notes"}, ${place(stop, trip)}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const body = bookingPatch(now, was, stop);
        if (Object.keys(body).length) save.mutate(body, { onSuccess: close });
        else close();
      }}
    >
      <p className="muted">Load {stop.load?.loadNumber}</p>
      <div className="pair">
        {!reached && (
          <label className="field">
            Time
            <select value={now.kind} onChange={set("kind")}>
              <option value="appointment">Appointment</option>
              <option value="fcfs">First come, first served</option>
              <option value="to_schedule">Not scheduled</option>
            </select>
          </label>
        )}
        <label className="field">
          {stop.type === "pickup" ? "Pickup number" : "Delivery number"}
          <input maxLength={100} value={now.reference} onChange={set("reference")} />
        </label>
        {!reached && now.kind !== "to_schedule" && (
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
        {stop.arrivalGrace && now.kind !== "to_schedule" && (
          <GraceBox
            value={now.grace}
            set={(grace) => setNow({ ...now, grace })}
            usual={graceDefault(stop.arrivalGrace)}
          />
        )}
      </div>
      <label className="field">
        Internal notes
        <textarea rows={3} maxLength={10_000} value={now.notes} onChange={set("notes")} />
      </label>
    </Sheet>
  );
}
