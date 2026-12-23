import type { Body } from "@olliefms/sdk";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useInstall, useOnline } from "../app.js";
import { boxValue, here, when } from "../time.js";
import { Glyph } from "../ui/Glyph.js";
import { Icon } from "../ui/Icon.js";
import { dial } from "../ui/phone.js";
import { say } from "../ui/Said.js";
import { Sheet, Zoned } from "../ui/Sheet.js";
import { useSheets } from "../ui/Sheets.js";
import { currentStop, place, type Stop, type Trip } from "./model.js";
import { useCan, useChange, useDrivers, useTrip, useTripSave } from "./queries.js";

type CheckCallBody = Body<"checkCalls.create">;

const STATUSES: [CheckCallBody["status"], string][] = [
  ["en_route", "En route"],
  ["at_stop", "At the stop"],
  ["delayed", "Delayed"],
  ["issue", "Issue"],
  ["other", "Other"],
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
  ["sleeper", "Sleeper berth"],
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
        Status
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
          Reason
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
        Location
        <input
          maxLength={200}
          value={form.location ?? ""}
          onChange={(e) => set({ location: e.target.value || undefined })}
        />
      </label>
      {stop && !stop.actualArrival && (
        <label className="field">
          <Zoned words={`New ETA (${place(stop)})`} zone={zone} />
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
          <summary>Driver hours remaining</summary>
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
            Duty status
            <select
              value={left.status}
              required={given}
              onInvalid={(e) => e.currentTarget.closest("details")?.setAttribute("open", "")}
              onChange={(e) => setLeft({ ...left, status: e.target.value as DutyStatus })}
            >
              <option value="">Not set</option>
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

export function StopTime({ trip, stop: live, close }: { trip: Trip; stop: Stop; close: () => void }) {
  const { client } = useInstall().session;
  // An arrival recorded by a geofence meanwhile must not turn this into a departure.
  const [stop] = useState(live);
  // The trip given is as it was when this was opened.
  const now = (useTrip(trip.id).data ?? trip).stops?.find((s) => s.id === stop.id);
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
      onSubmit={() =>
        save.mutate(time === opened.box ? opened.at : time, {
          onSuccess: () => {
            close();
            // The button it was opened from goes with the stop.
            if (what === "actualDeparture") say(`Departure from ${place(stop)} recorded.`);
          },
        })
      }
    >
      {already && (
        <p className="old" role="status">
          Recorded in the meantime: {when(already, stop.timezone)}. Saving replaces it.
        </p>
      )}
      <label className="field">
        <Zoned words={`When it ${word}`} zone={stop.timezone} />
        <input type="datetime-local" required value={time} onChange={(e) => setTime(e.target.value)} />
      </label>
    </Sheet>
  );
}

const CANCELLED: [Body<"trips.cancel">["reason"], string][] = [
  ["customer_cancelled", "Customer canceled"],
  ["tonu", "TONU (truck ordered, not used)"],
  ["no_driver_available", "No driver available"],
  ["equipment_failure", "Equipment failed"],
  ["weather", "Weather"],
  ["other", "Other"],
];

function Cancel({ trip, close }: { trip: Trip; close: () => void }) {
  const { client } = useInstall().session;
  const [form, setForm] = useState<Body<"trips.cancel">>({ reason: "customer_cancelled" });
  const save = useTripSave((body: Body<"trips.cancel">, idempotencyKey) =>
    client.trips.cancel(trip.id, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Cancel ${trip.tripNumber}`}
      submit="Cancel trip"
      dismiss="Keep it"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => save.mutate(form, { onSuccess: close })}
    >
      <p className="muted">Its loads become unassigned.</p>
      <label className="field">
        Reason
        <select
          value={form.reason}
          onChange={(e) => setForm({ ...form, reason: e.target.value as typeof form.reason })}
        >
          {CANCELLED.filter(([reason]) => reason !== "tonu" || trip.status === "dispatched").map(
            ([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ),
          )}
        </select>
      </label>
      <label className="field">
        Note
        <textarea
          rows={3}
          maxLength={2000}
          required={form.reason === "other"}
          value={form.note ?? ""}
          onChange={(e) => setForm({ ...form, note: e.target.value || null })}
        />
      </label>
    </Sheet>
  );
}

function Delete({ trip, close }: { trip: Trip; close: () => void }) {
  const { client } = useInstall().session;
  const go = useNavigate();
  const save = useTripSave((_: null, idempotencyKey) => client.trips.delete(trip.id, { idempotencyKey }));
  return (
    <Sheet
      title={`Delete ${trip.tripNumber}?`}
      submit="Delete"
      dismiss="Cancel"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(null, {
          onSuccess: () => {
            go("/trips");
            say(`${trip.tripNumber} deleted.`);
          },
        })
      }
    >
      <p>This can't be undone. Its loads become unassigned.</p>
    </Sheet>
  );
}

/** What this person can do to a trip next. Nothing they can't do is shown. */
type Step = "dispatch" | "undispatch" | "complete" | "reopen" | "reinstate";
export function TripActions({ trip, full = false }: { trip: Trip; full?: boolean }) {
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const show = useSheets();
  const move = useChange(
    trip.id,
    (step: Step, idempotencyKey): Promise<unknown> => client.trips[step](trip.id, { idempotencyKey }),
  );
  const stop = currentStop(trip);
  const rolling = trip.status === "dispatched" || trip.status === "in_transit";
  const step = (what: Step, words: string) =>
    may(`trips.${what}`) && (
      <button
        type="button"
        className="button quiet"
        disabled={move.isPending || !online}
        onClick={() => move.mutate(what)}
      >
        <Glyph>{words}</Glyph>
      </button>
    );
  const sheet = (words: string, make: Parameters<typeof show>[0]) => (
    <button type="button" className="button quiet" disabled={!online} onClick={() => show(make)}>
      <Glyph>{words}</Glyph>
    </button>
  );
  const dispatch = () =>
    move.mutate("dispatch", {
      onSuccess: (done) => {
        const warnings = (done as { warnings?: unknown[] }).warnings ?? [];
        say([`${trip.tripNumber} is dispatched.`, ...warnings.map(words)].join(" "), warnings.length > 0);
      },
    });
  return (
    <>
      <div className="actions">
        {trip.status === "assigned" && may("trips.dispatch") && (
          <button type="button" className="button" disabled={move.isPending || !online} onClick={dispatch}>
            <Glyph>{move.isPending ? "Dispatching…" : "Dispatch"}</Glyph>
          </button>
        )}
        {rolling && may("checkCalls.create") && (
          <button
            type="button"
            className="button quiet"
            disabled={!online}
            onClick={() => show((close) => <CheckCall trip={trip} close={close} />)}
          >
            <Glyph>Log check call</Glyph>
          </button>
        )}
        {full && rolling && stop && may("trips.updateStop") && (
          <button
            type="button"
            className="button quiet"
            disabled={!online}
            onClick={() => show((close) => <StopTime trip={trip} stop={stop} close={close} />)}
          >
            <Glyph>{stop.actualArrival ? `Left ${place(stop)}` : `Arrived in ${place(stop)}`}</Glyph>
          </button>
        )}
        {full && trip.status === "delivered" && may("trips.complete") && (
          <button
            type="button"
            className="button"
            disabled={move.isPending || !online}
            onClick={() => move.mutate("complete")}
          >
            <Glyph>{move.isPending ? "Closing…" : "Close trip"}</Glyph>
          </button>
        )}
        {full && <CallDriver trip={trip} />}
        {(full || (trip.status === "planned" && !(trip.truck && trip.drivers.length))) &&
          may("trips.update") && (
            <Link className="button quiet" to={`/trips/${trip.id}/edit`}>
              <Glyph>{full ? "Edit" : trip.truck ? "Choose a driver" : "Choose a truck"}</Glyph>
            </Link>
          )}
        {full &&
          trip.status === "dispatched" &&
          !trip.stops?.some((stop) => stop.actualArrival || stop.skipped) &&
          step("undispatch", "Undo dispatch")}
        {full && trip.status === "completed" && step("reopen", "Reopen")}
        {full && trip.status === "cancelled" && step("reinstate", "Restore")}
        {full &&
          (trip.status === "planned" || trip.status === "assigned" || trip.status === "dispatched") &&
          !trip.stops?.some((stop) => stop.actualDeparture) &&
          may("trips.cancel") &&
          sheet("Cancel trip", (close) => <Cancel trip={trip} close={close} />)}
        {full &&
          (trip.status === "planned" || trip.status === "assigned") &&
          may("trips.delete") &&
          sheet("Delete", (close) => <Delete trip={trip} close={close} />)}
      </div>
      {move.error && (
        <p className="problem" role="alert">
          {move.error.message}
        </p>
      )}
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
        <a key={driver.id} className="button quiet" href={dial(driver.phone)}>
          <Icon name="phone" size={18} /> Call {driver.name.split(" ")[0]}
        </a>
      ),
  );
}
