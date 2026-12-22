import type { Body } from "@olliefms/sdk";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useInstall, useOnline } from "../app.js";
import { boxValue, clock, here, when } from "../time.js";
import { Icon } from "../ui/Icon.js";
import { say } from "../ui/Said.js";
import { currentStop, place, type Stop, type Trip } from "./model.js";
import { useCan, useChange, useDrivers } from "./queries.js";

type CheckCallBody = Body<"checkCalls.create">;

/** A form over the page. Escape and Cancel close it, and the browser keeps the keyboard inside. */
function Sheet(props: {
  title: string;
  submit: string;
  busy: boolean;
  problem?: string;
  close: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    const opener = document.activeElement;
    if (!dialog.current?.open) dialog.current?.showModal();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);
  const send = (e: FormEvent) => {
    e.preventDefault();
    props.onSubmit();
  };
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby={title} onClose={props.close}>
      <form onSubmit={send}>
        <h2 id={title}>{props.title}</h2>
        {props.children}
        {props.problem && (
          <p className="problem" role="alert">
            {props.problem}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button" disabled={props.busy}>
            {props.busy ? "Saving…" : props.submit}
          </button>
          <button type="button" className="button quiet" onClick={props.close}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}

const STATUSES: [CheckCallBody["status"], string][] = [
  ["en_route", "On the way"],
  ["at_stop", "At the stop"],
  ["delayed", "Delayed"],
  ["issue", "Has a problem"],
  ["other", "Something else"],
];
const REASONS: [NonNullable<CheckCallBody["delayReason"]>, string][] = [
  ["traffic", "Traffic"],
  ["weather", "Weather"],
  ["breakdown", "Breakdown"],
  ["shipper_receiver", "Shipper or receiver"],
  ["driver", "Driver"],
  ["hours_of_service", "Hours of service"],
  ["other", "Other"],
];

type DutyStatus = NonNullable<CheckCallBody["hours"]>["status"];
const DUTY: [DutyStatus, string][] = [
  ["on_duty", "On duty"],
  ["driving", "Driving"],
  ["off_duty", "Off duty"],
  ["sleeper", "In the sleeper"],
];
const LEFT: ["drive" | "window" | "cycle", string, string][] = [
  ["drive", "Driving", "11:00"],
  ["window", "Window", "14:00"],
  ["cycle", "Week", "70:00"],
];
/** "4:30" or "4", in minutes. */
const minutesOf = (typed: string) => {
  const [hours = 0, minutes = 0] = typed.split(":").map(Number);
  return hours * 60 + minutes;
};

function CheckCall({ trip, close }: { trip: Trip; close: () => void }) {
  const { client } = useInstall().session;
  // The stop it was opened about, whatever others record meanwhile.
  const [stop] = useState(() => currentStop(trip));
  const zone = stop?.timezone ?? here;
  const [form, setForm] = useState<CheckCallBody>({ status: stop?.actualArrival ? "at_stop" : "en_route" });
  const set = (change: Partial<CheckCallBody>) => setForm((was) => ({ ...was, ...change }));
  const mayHours = useCan()("hos.hours.create") && trip.drivers.length > 0;
  const [left, setLeft] = useState({ status: "" as DutyStatus | "", drive: "", window: "", cycle: "" });
  const [driverId, setDriverId] = useState(trip.drivers[0]?.id);
  const given = Object.values(left).some(Boolean);
  const hours = given
    ? {
        driverId,
        hours: {
          status: left.status as DutyStatus,
          driveMinutes: minutesOf(left.drive),
          windowMinutes: minutesOf(left.window),
          cycleMinutes: minutesOf(left.cycle),
        },
      }
    : {};
  const save = useChange(trip.id, (body: CheckCallBody, idempotencyKey) =>
    client.checkCalls.create(trip.id, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Check call for ${trip.tripNumber}`}
      submit="Save check call"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate({ ...form, ...hours, ...(stop ? { tripStopId: stop.id } : {}) }, { onSuccess: close })
      }
    >
      <label className="field">
        How is it going?
        <select
          value={form.status}
          onChange={(e) =>
            set({
              status: e.target.value as CheckCallBody["status"],
              delayReason: e.target.value === "delayed" ? "traffic" : undefined,
            })
          }
        >
          {STATUSES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {form.status === "delayed" && (
        <label className="field">
          Why?
          <select
            value={form.delayReason ?? "other"}
            onChange={(e) => set({ delayReason: e.target.value as CheckCallBody["delayReason"] })}
          >
            {REASONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        Where is the truck?
        <input
          maxLength={200}
          value={form.location ?? ""}
          onChange={(e) => set({ location: e.target.value || undefined })}
        />
      </label>
      {stop && !stop.actualArrival && (
        <label className="field">
          <Zoned words={`New ETA in ${place(stop)}, if it changed`} zone={zone} />
          <input
            type="datetime-local"
            value={form.eta ?? ""}
            onChange={(e) => set({ eta: e.target.value || undefined })}
          />
        </label>
      )}
      <label className="field">
        Notes
        <textarea
          rows={3}
          maxLength={2000}
          value={form.notes ?? ""}
          onChange={(e) => set({ notes: e.target.value || undefined })}
        />
      </label>
      {mayHours && (
        <details className="field">
          <summary>Hours the driver has left</summary>
          {trip.drivers.length > 1 && (
            <label className="field">
              Driver
              <select value={driverId} onChange={(e) => setDriverId(e.target.value)}>
                {trip.drivers.map((driver) => (
                  <option key={driver.id} value={driver.id}>
                    {driver.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            On the log now
            <select
              value={left.status}
              required={given}
              onInvalid={(e) => e.currentTarget.closest("details")?.setAttribute("open", "")}
              onChange={(e) => setLeft({ ...left, status: e.target.value as DutyStatus })}
            >
              <option value="">Not given</option>
              {DUTY.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="three">
            {LEFT.map(([key, label, most]) => (
              <label key={key} className="field">
                {label}
                <input
                  placeholder={most}
                  pattern="\d{1,2}(:[0-5]\d)?"
                  title="Hours and minutes, such as 4:30"
                  required={given}
                  onInvalid={(e) => e.currentTarget.closest("details")?.setAttribute("open", "")}
                  value={left[key]}
                  onChange={(e) => {
                    const typed = e.target.value.trim();
                    const over = minutesOf(typed) > minutesOf(most);
                    e.target.setCustomValidity(over ? `At most ${most}` : "");
                    setLeft({ ...left, [key]: typed });
                  }}
                />
              </label>
            ))}
          </div>
        </details>
      )}
    </Sheet>
  );
}

/** Says whose clock a time box is on, where it isn't the reader's own. */
function Zoned({ words, zone }: { words: string; zone: string }) {
  const zoneName = /[A-Z]{2,}.*$|GMT.*$/.exec(clock(Date.now(), zone))?.[0];
  return (
    <span>
      {words}
      {zoneName && ` (${zoneName} time)`}
    </span>
  );
}

function StopTime({ trip, stop: live, close }: { trip: Trip; stop: Stop; close: () => void }) {
  const { client } = useInstall().session;
  // An arrival recorded by a geofence meanwhile must not turn this into a departure.
  const [stop] = useState(live);
  const now = trip.stops?.find((s) => s.id === stop.id);
  const what = stop.actualArrival ? "actualDeparture" : "actualArrival";
  const word = stop.actualArrival ? "left" : "arrived";
  const already = now?.[what];
  const [opened] = useState(() => {
    const at = Date.now();
    return { at: new Date(at).toISOString(), box: boxValue(at, stop.timezone) };
  });
  const [time, setTime] = useState(opened.box);
  const save = useChange(trip.id, (at: string, idempotencyKey) =>
    client.trips.updateStop(trip.id, stop.id, { [what]: at }, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`The truck ${word}, ${place(stop)}`}
      submit={`Save as ${word}`}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      // Left as it was, the moment itself is sent: when clocks go back, the box alone could mean two.
      onSubmit={() => save.mutate(time === opened.box ? opened.at : time, { onSuccess: close })}
    >
      {already && (
        <p className="old" role="status">
          Recorded meanwhile: {when(already, stop.timezone)}. Saving replaces it.
        </p>
      )}
      <label className="field">
        <Zoned words={`When it ${word}`} zone={stop.timezone} />
        <input type="datetime-local" required value={time} onChange={(e) => setTime(e.target.value)} />
      </label>
    </Sheet>
  );
}

/** What this person can do to a trip next. Nothing they can't do is shown. */
export function TripActions({ trip, full = false }: { trip: Trip; full?: boolean }) {
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const [open, setOpen] = useState<"check-call" | "time">();
  const close = () => setOpen(undefined);
  const move = useChange(trip.id, (step: "dispatch" | "complete", idempotencyKey) =>
    client.trips[step](trip.id, { idempotencyKey }),
  );
  const stop = currentStop(trip);
  const rolling = trip.status === "dispatched" || trip.status === "in_transit";
  const dispatch = () =>
    move.mutate("dispatch", {
      onSuccess: (done) => {
        const warnings = (("warnings" in done && done.warnings) || []) as unknown[];
        say([`${trip.tripNumber} is dispatched.`, ...warnings.map(words)].join(" "), warnings.length > 0);
      },
    });
  return (
    <>
      <div className="actions">
        {trip.status === "assigned" && may("trips.dispatch") && (
          <button type="button" className="button" disabled={move.isPending || !online} onClick={dispatch}>
            {move.isPending ? "Dispatching…" : "Dispatch"}
          </button>
        )}
        {rolling && may("checkCalls.create") && (
          <button
            type="button"
            className="button quiet"
            disabled={!online}
            onClick={() => setOpen("check-call")}
          >
            Log check call
          </button>
        )}
        {full && rolling && stop && may("trips.updateStop") && (
          <button type="button" className="button quiet" disabled={!online} onClick={() => setOpen("time")}>
            {stop.actualArrival ? `Left ${place(stop)}` : `Arrived in ${place(stop)}`}
          </button>
        )}
        {full && trip.status === "delivered" && may("trips.complete") && (
          <button
            type="button"
            className="button"
            disabled={move.isPending || !online}
            onClick={() => move.mutate("complete")}
          >
            {move.isPending ? "Closing…" : "Close trip"}
          </button>
        )}
        {full && <CallDriver trip={trip} />}
      </div>
      {move.error && (
        <p className="problem" role="alert">
          {move.error.message}
        </p>
      )}
      {open === "check-call" && <CheckCall trip={trip} close={close} />}
      {open === "time" && stop && <StopTime trip={trip} stop={stop} close={close} />}
    </>
  );
}
const words = (warning: unknown): string =>
  typeof warning === "string" ? warning : String((warning as { message?: unknown }).message ?? "");

function CallDriver({ trip }: { trip: Trip }) {
  const drivers = useDrivers(trip);
  return drivers.map(
    (driver) =>
      driver.phone && (
        <a key={driver.id} className="button quiet" href={`tel:${driver.phone.replace(/[^+\d]/g, "")}`}>
          <Icon name="phone" size={18} /> Call {driver.name.split(" ")[0]}
        </a>
      ),
  );
}
