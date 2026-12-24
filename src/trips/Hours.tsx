import { type Body, type Result, reach } from "@olliefms/sdk";
import { Fragment, useState } from "react";
import { useInstall, useMe, useOnline } from "../app.js";
import { useSaveAbout } from "../save.js";
import { ago, duration, MINUTE } from "../time.js";
import { Recorded } from "../ui/Recorded.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { beforeRest } from "./model.js";
import { useHours, useNow } from "./queries.js";

type HoursBody = Body<"hos.hours.create">;
type Left = Result<"hos.available">["items"][number];
type Parked = NonNullable<NonNullable<Left["estimate"]>["parked"]>;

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
          { driverId: driver.id, ...hoursOf(typed) },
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
    </Sheet>
  );
}

const WHY: Record<NonNullable<Left["unusable"]>, string> = {
  none: "No hours entered.",
  too_old: "Hours out of date.",
  moved_since: "Hours out of date: a stop was reached since.",
  may_have_rested: "Hours unknown: the truck was parked or not seen for 10 hours or more.",
};
const minutes = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / MINUTE;

/**
 * The time parked that a press can settle: one long enough for a 10-hour rest. An answer about a
 * shorter one could be carried on into a longer rest than the driver had.
 */
export const askable = (item: Left | undefined): Parked | undefined => {
  const parked = item?.estimate?.parked;
  return parked && parked.counted !== "short" ? parked : undefined;
};

const asked = ({ from, to, counted }: Parked) => [from, to, counted].join();

/** What a driver has left, what of it is an estimate, and the one question that settles it. */
export function DriverHours({ driver }: { driver: { id: string; name: string } }) {
  const { client } = useInstall().session;
  const hours = useHours();
  const now = useNow();
  const online = useOnline();
  const mayEnter = reach(useMe(), "hos.hours.create") !== "none";
  const item = hours.data?.get(driver.id);
  const parked = askable(item);
  const answer = useHoursSave(async (offDuty: boolean, idempotencyKey) => {
    // The truck may have left since this was read, or somebody else have answered.
    let there: Parked | undefined;
    for await (const one of client.hos.availableAll({ limit: 200 }))
      if (one.driver.id === driver.id) there = askable(one);
    if (!there || !parked || asked(there) !== asked(parked))
      throw new Error("This changed meanwhile. Not saved. Check it again.");
    const body = offDuty ? there.ifOffDuty : there.ifOnDuty;
    return client.hos.hours.create({ ...body, driverId: driver.id }, { idempotencyKey });
  });
  if (!item)
    return (
      <p className="muted">
        {hours.data ? "No hours entered." : hours.error ? "Hours unavailable." : "Loading hours…"}
      </p>
    );
  const { now: left, estimate, unusable } = item;
  // The answer goes for every rest that was only estimated, so each is said.
  const rests = (estimate?.rests ?? []).filter(({ from }) => from !== parked?.from);
  const press = (offDuty: boolean) => answer.mutate(offDuty, { onSuccess: () => say("Hours saved.") });
  const counted = (long: number) =>
    `counted as a ${long >= 34 * 60 ? "34-hour restart" : "10-hour rest"}, not confirmed`;
  return (
    <>
      {left ? (
        <dl className="facts">
          <dt>Drive time left</dt>
          <dd>{duration(beforeRest(left))}</dd>
          <dt>Until break</dt>
          <dd>{duration(left.breakMinutes)}</dd>
          <dt>Shift window left</dt>
          <dd>{left.windowMinutes > 0 ? duration(left.windowMinutes) : "None"}</dd>
          <dt>Cycle left</dt>
          <dd>{duration(left.cycleMinutes)}</dd>
        </dl>
      ) : (
        <p className="muted">
          {unusable === "may_have_rested" && parked ? "Hours unknown." : WHY[unusable ?? "none"]}
        </p>
      )}
      {left && estimate && <p className="muted">Estimated. Truck seen {ago(estimate.seenAt, now)}.</p>}
      {rests.map(({ from, to }) => (
        <p key={from}>
          Parked <Recorded at={from} now={now} /> to <Recorded at={to} now={now} /> (
          {duration(minutes(from, to))}), {counted(minutes(from, to))}.
        </p>
      ))}
      {parked && estimate && (
        <p>
          Parked {parked.atStop && "at a stop "}
          {parked.to ? (
            <>
              <Recorded at={parked.from} now={now} /> to <Recorded at={parked.to} now={now} />
            </>
          ) : (
            <>
              since <Recorded at={parked.from} now={now} />
            </>
          )}{" "}
          ({duration(minutes(parked.from, parked.to ?? estimate.seenAt))}),{" "}
          {parked.counted === "rest"
            ? counted(minutes(parked.from, parked.to ?? estimate.seenAt))
            : "duty status unknown"}
          .
        </p>
      )}
      {mayEnter && (
        <div className="actions">
          {parked && (
            // Another question gets buttons of its own: a press meant for the last one doesn't land on them.
            <Fragment key={asked(parked)}>
              <button
                type="button"
                className="button quiet"
                disabled={!online || answer.isPending}
                onClick={() => press(true)}
              >
                {rests.length ? "Off duty each time" : parked.to ? "Was off duty" : "Still off duty"}
                <span className="hidden">, {driver.name}</span>
              </button>
              <button
                type="button"
                className="button quiet"
                disabled={!online || answer.isPending}
                onClick={() => press(false)}
              >
                {rests.length ? "On duty each time" : parked.to ? "Was on duty" : "On duty"}
                <span className="hidden">, {driver.name}</span>
              </button>
            </Fragment>
          )}
          <Opens about={`for ${driver.name}`} sheet={(close) => <EnterHours driver={driver} close={close} />}>
            Enter hours
          </Opens>
        </div>
      )}
      {answer.error && (
        <p className="problem" role="alert">
          {answer.error.message}
        </p>
      )}
    </>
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
