import type { Result } from "@olliefms/sdk";
import { addDays, dayName } from "../time.js";

export type Hours = NonNullable<Result<"facilities.get">["hours"]>;
type Window = Hours["exceptions"][number]["windows"][number];
type Day = Hours["weekly"][number]["days"][number];

export const WEEK: [Day, string][] = [
  ["mon", "Mon"],
  ["tue", "Tue"],
  ["wed", "Wed"],
  ["thu", "Thu"],
  ["fri", "Fri"],
  ["sat", "Sat"],
  ["sun", "Sun"],
];

/** "Mon to Fri", "Mon, Wed", "Daily" */
export function daysSay(days: Day[]): string {
  if (days.length === 7) return "Daily";
  const runs: string[][] = [];
  let next = -1;
  for (const [i, [day, name]] of WEEK.entries()) {
    if (!days.includes(day)) continue;
    if (i === next) runs.at(-1)?.push(name);
    else runs.push([name]);
    next = i + 1;
  }
  return runs.map((run) => (run.length > 2 ? `${run[0]} to ${run.at(-1)}` : run.join(", "))).join(", ");
}

/** "8:00 am", from the "08:00" the server keeps. */
function time(hhmm: string): string {
  const [hour = 0, minute = "00"] = [Number(hhmm.slice(0, 2)), hhmm.slice(3, 5)];
  return `${hour % 12 || 12}:${minute} ${hour % 24 < 12 ? "am" : "pm"}`;
}

const windowSays = ({ opens, closes, for: what }: Window): string =>
  `${opens === "00:00" && closes === "24:00" ? "24 hours" : `${time(opens)} to ${time(closes)}`}${
    what === "pickup" ? ", pickups" : what === "delivery" ? ", deliveries" : ""
  }`;

/** A facility's hours, a line for each stretch, and the days that differ from `today` on. */
export function hoursSay({ weekly, exceptions }: Hours, today: string): string[] {
  return [
    ...weekly.map((entry) => `${daysSay(entry.days)} ${windowSays(entry)}`),
    ...exceptions
      // A night shift is listed on the day it starts, and runs into the next.
      .filter(
        ({ date, windows }) =>
          date >= today ||
          (date === addDays(today, -1) && windows.some(({ opens, closes }) => closes <= opens)),
      )
      .map(
        ({ date, windows, note }) =>
          `${dayName(date)}: ${windows.length ? windows.map(windowSays).join(" and ") : "closed"}${note ? ` (${note})` : ""}`,
      ),
  ];
}
