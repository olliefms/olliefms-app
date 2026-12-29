import { type Body, type Result, reach } from "@olliefms/sdk";
import { useState } from "react";
import { useInstall, useMe } from "../app.js";
import { useSaveAbout } from "../save.js";
import { ago, duration, here, MINUTE, momentOf } from "../time.js";
import { Recorded } from "../ui/Recorded.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { beforeRest } from "./model.js";
import { useHours, useNow } from "./queries.js";

type HoursBody = Body<"hos.hours.create">;
type Left = Result<"hos.available">["items"][number];

const DUTY: [HoursBody["status"], string][] = [
  ["on_duty", "On duty"],
  ["driving", "Driving"],
  ["off_duty", "Off duty"],
  ["sleeper", "Sleeper berth"],
];
const CLOCKS: ["drive" | "window" | "cycle", string, string][] = [
  ["drive", "Driving", "11:00"],
  ["window", "Window", "14:00"],
  ["cycle", "Week", "70:00"],
];
/** "4:30" or "4", in minutes. */
const minutesOf = (typed: string) => {
  const [hours = 0, minutes = 0] = typed.split(":").map(Number);
  return hours * 60 + minutes;
};

/** A driver's hours as typed. It starts empty: what was entered before can be long out of date. */
export const NO_HOURS = { status: "" as HoursBody["status"] | "", drive: "", window: "", cycle: "" };
export type Typed = typeof NO_HOURS;
export const hoursOf = (typed: Typed) => ({
  status: typed.status as HoursBody["status"],
  driveMinutes: minutesOf(typed.drive),
  windowMinutes: minutesOf(typed.window),
  cycleMinutes: minutesOf(typed.cycle),
});

/** The boxes for what a driver's log shows. Those in a closed part of a form open it when they are wrong. */
export function HoursBoxes(props: { typed: Typed; set: (typed: Typed) => void; required: boolean }) {
  const { typed, set, required } = props;
  const open = (box: Element) => box.closest("details")?.setAttribute("open", "");
  return (
    <>
      <label className="field">
        Duty status
        <select
          value={typed.status}
          required={required}
          onInvalid={(e) => open(e.currentTarget)}
          onChange={(e) => set({ ...typed, status: e.target.value as HoursBody["status"] })}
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
        {CLOCKS.map(([key, label, most]) => (
          <label key={key} className="field">
            {label}
            <input
              placeholder={most}
              pattern="\d{1,2}(:[0-5]\d)?"
              title="Hours and minutes, such as 4:30"
              required={required}
              onInvalid={(e) => open(e.currentTarget)}
              value={typed[key]}
              onChange={(e) => {
                const value = e.target.value.trim();
                e.target.setCustomValidity(minutesOf(value) > minutesOf(most) ? `At most ${most}` : "");
                set({ ...typed, [key]: value });
              }}
            />
          </label>
        ))}
      </div>
    </>
  );
}

/** A change to a driver's hours, and what goes by it. */
const useHoursSave = <T, R>(change: (input: T, idempotencyKey: string) => Promise<R>) =>
  useSaveAbout(["hours", "plans", "attention"], change);

function EnterHours({ driver, close }: { driver: { id: string; name: string }; close: () => void }) {
  const [typed, setTyped] = useState(NO_HOURS);
  const [since, setSince] = useState("");
  const resting = typed.status === "off_duty" || typed.status === "sleeper";
  const [day = "", time = ""] = since.split("T");
  const { client } = useInstall().session;
  const save = useHoursSave((body: HoursBody, idempotencyKey) =>
    client.hos.hours.create(body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Hours remaining for ${driver.name}`}
      submit="Save hours"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            driverId: driver.id,
            ...hoursOf(typed),
            ...(resting && since && { restingSince: new Date(momentOf(day, time, here)).toISOString() }),
          },
          {
            onSuccess: () => {
              say("Hours saved.");
              close();
            },
          },
        )
      }
    >
      <HoursBoxes typed={typed} set={setTyped} required />
      {resting && (
        <label className="field">
          Resting since (default: now)
          <input type="datetime-local" value={since} onChange={(e) => setSince(e.target.value)} />
        </label>
      )}
    </Sheet>
  );
}

const WHY: Record<NonNullable<Left["unusable"]>, string> = {
  none: "No hours entered.",
  too_old: "Hours out of date.",
  moved_since: "Hours out of date: a stop was reached since.",
};
const minutes = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / MINUTE;

/** What a driver has left, and what of it is an estimate. */
export function DriverHours({ driver }: { driver: { id: string; name: string } }) {
  const hours = useHours();
  const now = useNow();
  const mayEnter = reach(useMe(), "hos.hours.create") !== "none";
  const item = hours.data?.get(driver.id);
  if (!item)
    return (
      <p className="muted">
        {hours.data ? "No hours entered." : hours.error ? "Hours unavailable." : "Loading hours…"}
      </p>
    );
  const { now: left, entered, estimate, unusable, restBroken } = item;
  return (
    <div className="hours">
      {left ? (
        <dl className="figures">
          <div>
            <dt>Drive time left</dt>
            <dd>{duration(beforeRest(left))}</dd>
          </div>
          <div>
            <dt>Until break</dt>
            <dd>{duration(left.breakMinutes)}</dd>
          </div>
          <div>
            <dt>Shift window left</dt>
            <dd>{left.windowMinutes > 0 ? duration(left.windowMinutes) : "None"}</dd>
          </div>
          <div>
            <dt>Cycle left</dt>
            <dd>{duration(left.cycleMinutes)}</dd>
          </div>
        </dl>
      ) : (
        <p className="muted">{WHY[unusable ?? "none"]}</p>
      )}
      {mayEnter && (
        <div className="actions">
          <Opens about={`for ${driver.name}`} sheet={(close) => <EnterHours driver={driver} close={close} />}>
            Enter hours
          </Opens>
        </div>
      )}
      {left && estimate && <p className="muted">Estimated. Truck seen {ago(estimate.seenAt, now)}.</p>}
      {restBroken && entered?.restingSince && (
        <p className="old">
          Truck driven after rest began <Recorded at={entered.restingSince} now={now} />. Rest counted from{" "}
          <Recorded at={entered.asOf} now={now} />.
        </p>
      )}
      {estimate?.rests.map(({ from, to }) => (
        <p key={from} className="muted">
          Parked <Recorded at={from} now={now} /> to <Recorded at={to} now={now} /> (
          {duration(minutes(from, to))}), counted as a{" "}
          {minutes(from, to) >= 34 * 60 ? "34-hour restart" : "10-hour rest"}.
        </p>
      ))}
    </div>
  );
}

/** Somebody's own hours, for when no trip shows them. */
export function OwnHours() {
  const hours = useHours();
  const mine = [...(hours.data?.values() ?? [])];
  if (!mine.length) return null;
  return (
    <section className="card">
      <h2>Hours</h2>
      {mine.map(({ driver }) => (
        <div key={driver.id}>
          <DriverHours driver={driver} />
        </div>
      ))}
    </section>
  );
}
