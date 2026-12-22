import type { Result } from "@olliefms/sdk";
import type { Item } from "../attention/attention.js";
import { addDays, dayFull, days, daysBetween } from "../time.js";
import type { Tone } from "../trips/model.js";

export type Job = Result<"maintenance.get">;
export type Due = Result<"maintenance.due">["items"][number];
export type Defect = Result<"maintenance.defects.get">;
export type Program = Result<"maintenance.programs.get">;
export type Category = Job["category"];
export type UnitKind = Due["unitKind"];

export const CATEGORIES: Record<Category, string> = {
  preventive_maintenance: "Preventive maintenance",
  inspection: "Inspection",
  oil_change: "Oil change",
  tires: "Tires",
  brakes: "Brakes",
  engine: "Engine",
  electrical: "Electrical",
  body: "Body",
  reefer: "Reefer",
  recall: "Recall",
  repair: "Repair",
  other: "Other",
};
export const JOB_STATUS: Record<Job["status"], string> = {
  open: "To do",
  in_progress: "Being worked on",
  completed: "Done",
  cancelled: "Cancelled",
};

export interface Unit {
  kind: UnitKind;
  id: string;
  number: string;
}
export const unitName = ({ kind, number }: Pick<Unit, "kind" | "number">): string =>
  `${kind === "truck" ? "Truck" : "Trailer"} ${number}`;
export const unitPath = ({ kind, id }: Pick<Unit, "kind" | "id">): string => `/maintenance/${kind}s/${id}`;
export const unitOf = (record: Pick<Job, "truckId" | "trailerId" | "unitNumber">): Unit => ({
  kind: record.truckId ? "truck" : "trailer",
  id: record.truckId ?? record.trailerId ?? "",
  number: record.unitNumber,
});
export const unitOfDue = (due: Due): Unit => ({ kind: due.unitKind, id: due.unitId, number: due.unitNumber });
/** What the server is told of a unit: one id or the other. */
export const unitBody = ({ kind, id }: Unit) => (kind === "truck" ? { truckId: id } : { trailerId: id });

export const isOpenJob = (job: Pick<Job, "status">): boolean =>
  job.status === "open" || job.status === "in_progress";

const COUNT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
export const miles = (count: number): string => `${COUNT.format(count)} mi`;
const hours = (count: number): string => `${COUNT.format(count)} engine hours`;

/** How far off a service is by each way it is counted: "3 days ago", "in 420 mi". */
export function howFar(
  due: {
    dueOn?: string | null | undefined;
    milesLeft?: number | null | undefined;
    engineHoursLeft?: number | null | undefined;
    current?: Pick<Due["current"], "odometerReadOn" | "engineHoursReadOn">;
  },
  today: string,
): string[] {
  const parts: string[] = [];
  if (due.dueOn) {
    const left = daysBetween(today, due.dueOn);
    const near = left === 0 ? "today" : left < 0 ? `${days(-left)} ago` : `in ${days(left)}`;
    parts.push(`${dayFull(due.dueOn, today)}, ${near}`);
  }
  // It is as far as that on the day of the reading, and the unit can have run since.
  const counted = (
    left: number | null | undefined,
    say: (count: number) => string,
    on: string | null | undefined,
  ) => {
    if (left === null || left === undefined) return;
    const reading = !on
      ? "the last reading"
      : on >= today
        ? "today's reading"
        : `the reading of ${dayFull(on, today)}`;
    parts.push(`${left < 0 ? `${say(-left)} ago` : `in ${say(left)}`} by ${reading}`);
  };
  counted(due.milesLeft, miles, due.current?.odometerReadOn);
  counted(due.engineHoursLeft, hours, due.current?.engineHoursReadOn);
  return parts;
}

/** How often a service is due. */
export function every(intervals: {
  everyMiles?: number | null | undefined;
  everyEngineHours?: number | null | undefined;
  everyDays?: number | null | undefined;
}): string {
  const parts = [
    intervals.everyMiles && miles(intervals.everyMiles),
    intervals.everyEngineHours && hours(intervals.everyEngineHours),
    intervals.everyDays && days(intervals.everyDays),
  ].filter(Boolean);
  return parts.length ? `Every ${parts.join(" or ")}${parts.length > 1 ? ", whichever is first" : ""}` : "";
}

const DUE_STATE: Record<Due["state"], { title: string; tone: Tone }> = {
  overdue: { title: "Overdue", tone: "bad" },
  due_soon: { title: "Due soon", tone: "watch" },
  ok: { title: "Not due yet", tone: "quiet" },
};
/** Which reading is missing: the one of the last time, or any since. */
function needs({ intervals, milesLeft, lastDone }: Due): string {
  const byMiles = !!intervals.everyMiles && milesLeft === null;
  const last = byMiles ? lastDone.odometer : lastDone.engineHours;
  const what = byMiles ? "odometer" : "engine hours";
  return last === null ? `Not counted: no ${what} for the last time` : `Needs an ${what} reading`;
}

/** What is lost by recording a service without the reading it is counted by. Empty: nothing. */
export function unread(
  intervals: Pick<Due["intervals"], "everyMiles" | "everyEngineHours">,
  done: { odometer: string; engineHours: string },
): string {
  if (intervals.everyMiles && !done.odometer)
    return "This service is counted in miles. Without the odometer reading, the next one can't come due by miles.";
  if (intervals.everyEngineHours && !done.engineHours)
    return "This service is counted in engine hours. Without their reading, the next one can't come due by them.";
  return "";
}

export function dueSays(due: Due): { title: string; tone: Tone } {
  if (due.openMaintenanceId) return { title: `${DUE_STATE[due.state].title}, planned`, tone: "watch" };
  if (due.needsReading && due.state === "ok") return { title: needs(due), tone: "watch" };
  return DUE_STATE[due.state];
}

/** How a job stands, in a few words. */
export function jobSays(job: Job, today: string): { title: string; tone: Tone } {
  if (job.status === "completed")
    return {
      title: job.completed ? `Done ${dayFull(job.completed.on, today)}` : JOB_STATUS.completed,
      tone: "good",
    };
  if (job.status === "cancelled") return { title: JOB_STATUS.cancelled, tone: "quiet" };
  if (job.status === "in_progress") return { title: JOB_STATUS.in_progress, tone: "watch" };
  if (!job.scheduledFor) return { title: "Not booked yet", tone: "watch" };
  return job.scheduledFor < today
    ? { title: `Was booked for ${dayFull(job.scheduledFor, today)}`, tone: "bad" }
    : { title: `Booked for ${dayFull(job.scheduledFor, today)}`, tone: "quiet" };
}

/** An item about service or a defect, in the shop's words. */
export function maintenanceWords(item: Item, today: string): { title: string; tone: Tone; more: string } {
  const { facts, subject } = item;
  if (item.kind === "defect_open") {
    const on = item.related.find(({ type }) => type === "truck" || type === "trailer");
    const unit = unitName({ kind: on?.type === "trailer" ? "trailer" : "truck", number: subject.label });
    return {
      title: facts.unsafe ? `${unit} was reported unsafe to drive` : `${unit} has a defect`,
      tone: facts.unsafe ? "bad" : "watch",
      more: facts.description ?? "",
    };
  }
  const unit = unitName({ kind: subject.type === "trailer" ? "trailer" : "truck", number: subject.label });
  const service = facts.serviceName ?? "service";
  const far = howFar(facts, today).join("; ");
  if (item.kind === "maintenance_overdue")
    return {
      title: `${unit} is overdue: ${service}`,
      tone: "bad",
      more: [far && `Due ${far}.`, facts.maintenanceId && "A job for it is open."].filter(Boolean).join(" "),
    };
  return { title: `${unit} is due soon: ${service}`, tone: "watch", more: far && `Due ${far}.` };
}

/** Fewer days than this between two readings say little of how far a truck runs in one. */
const ENOUGH_DAYS = 7;

/**
 * The day a service counted in miles falls due if the truck goes on as it has since the last one.
 * Undefined where there is too little to go by.
 */
export function guessedDay(due: Due, today: string): string | undefined {
  const { dueAtMiles, milesLeft, lastDone } = due;
  const readOn = due.current.odometerReadOn;
  if (dueAtMiles === null || milesLeft === null || lastDone.odometer === null || !readOn) return undefined;
  // Both the pace and what is left are as of the reading, which can be days old.
  const since = daysBetween(lastDone.on, readOn);
  const run = dueAtMiles - milesLeft - lastDone.odometer;
  if (since < ENOUGH_DAYS || run <= 0) return undefined;
  const ahead = Math.ceil(milesLeft / (run / since));
  // Years away is as good as never, and the calendar ends somewhere.
  if (ahead > 3650) return undefined;
  const day = addDays(readOn, ahead);
  return day < today ? today : day;
}

export type EntryKind = "overdue" | "working" | "booked" | "due" | "guess";
export interface Entry {
  key: string;
  kind: EntryKind;
  unit: Unit;
  what: string;
  to: string;
}
export const ENTRY: Record<EntryKind, string> = {
  overdue: "Overdue",
  working: "Being worked on",
  booked: "Booked",
  due: "Due by date",
  guess: "Due by miles, estimated",
};

export interface Inspected extends Unit {
  inspectionDueOn: string | null;
}

/** What falls on each day: work booked, what comes due, and today all that is late already. */
export function calendar(
  jobs: Job[],
  due: Due[],
  inspected: Inspected[],
  today: string,
): Map<string, Entry[]> {
  const on = new Map<string, Entry[]>();
  const put = (day: string, entry: Entry) => {
    const at = day < today ? today : day;
    on.set(at, [...(on.get(at) ?? []), day < today ? { ...entry, kind: "overdue" } : entry]);
  };
  const planned = new Set<string>();
  for (const job of jobs) {
    if (!isOpenJob(job) || !job.scheduledFor) continue;
    planned.add(job.id);
    // Work that has started isn't late for its day: it is going on today.
    const working = job.status === "in_progress";
    put(working ? today : job.scheduledFor, {
      key: job.id,
      kind: working ? "working" : "booked",
      unit: unitOf(job),
      what: job.description,
      to: `/maintenance/jobs/${job.id}`,
    });
  }
  for (const service of due) {
    // Work on a day already stands there for the service it does.
    if (service.openMaintenanceId && planned.has(service.openMaintenanceId)) continue;
    const unit = unitOfDue(service);
    const entry = {
      key: `${unit.id} ${service.serviceId}`,
      unit,
      what: service.serviceName,
      to: unitPath(unit),
    };
    if (service.state === "overdue") {
      put(today, { ...entry, kind: "overdue" });
      continue;
    }
    const guess = guessedDay(service, today);
    if (service.dueOn && (!guess || service.dueOn <= guess)) put(service.dueOn, { ...entry, kind: "due" });
    else if (guess) put(guess, { ...entry, kind: "guess" });
  }
  const inspecting = new Set(
    jobs.filter((job) => job.annualInspection && planned.has(job.id)).map((job) => unitOf(job).id),
  );
  for (const { inspectionDueOn, ...unit } of inspected)
    if (inspectionDueOn && !inspecting.has(unit.id))
      put(inspectionDueOn, {
        key: `${unit.id} inspection`,
        kind: "due",
        unit,
        what: "Annual inspection",
        to: unitPath(unit),
      });
  return on;
}

/** The services that have no place on a calendar, for want of a day or of anything to guess it by. */
export const undated = (due: Due[], today: string): Due[] =>
  due.filter(
    (service) =>
      service.state !== "overdue" &&
      !service.openMaintenanceId &&
      !service.dueOn &&
      !guessedDay(service, today),
  );

/** The Sunday a week starts on. */
export const sunday = (day: string): string => addDays(day, -new Date(`${day}T12:00:00Z`).getUTCDay());
