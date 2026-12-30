import { useQuery } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { duration } from "../time.js";

/** Minutes after an appointment that a truck may still come and not be late. */
const CHOICES = [15, 30, 45, 60, 90, 120, 180, 240, 360, 480, 720, 1440, 2880, 4320, 10_080];

export const graceSays = (minutes: number): string =>
  minutes >= 1440 && minutes % 1440 === 0
    ? `${minutes / 1440} day${minutes === 1440 ? "" : "s"}`
    : // Hours in full: rounded to days, it would be another grace.
      minutes >= 6000
      ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}`
      : duration(minutes);

type Given = { minutes: number; source: "stop" | "load" | "customer" | null } | null | undefined;

/** "2h (customer)". Undefined where nobody set one, or it isn't for this reader. */
export const graceOf = (grace: Given): string | undefined =>
  grace?.source ? `${grace.minutes ? graceSays(grace.minutes) : "None"} (${grace.source})` : undefined;

/** What a box holds of a stop: only its own, not what it takes from the load or the customer. */
export const ownGrace = (grace: Given): string => (grace?.source === "stop" ? String(grace.minutes) : "");

/** What a stop goes by without one of its own, where that is known. */
export const graceDefault = (grace: Given): string =>
  !grace || grace.source === "stop"
    ? "Default"
    : `Default: ${grace.minutes ? graceSays(grace.minutes) : "none"}`;

/** Whether the server keeps one: an older one would drop it without a word. */
export function useKeepsGrace(record?: object): boolean {
  const { client } = useInstall().session;
  const first = useQuery({
    queryKey: ["customers", "grace"],
    enabled: !record,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async ({ signal }) => (await client.customers.list({ limit: 1 }, { signal })).items[0] ?? null,
  }).data;
  const known = record ?? first;
  return !!known && "arrivalGraceMinutes" in known;
}

/** Blank: what applies without one, said by `usual`. Over a default, 0 means strict. */
export function GraceBox(props: {
  value: string;
  set: (value: string) => void;
  usual?: string;
  disabled?: boolean;
}) {
  const { value, set, usual, disabled } = props;
  const minutes = Number(value);
  // One set by a program can be any number of minutes.
  const choices =
    minutes && !CHOICES.includes(minutes) ? [...CHOICES, minutes].sort((a, b) => a - b) : CHOICES;
  return (
    <label className="field">
      Arrival grace
      <select value={value} disabled={disabled} onChange={(e) => set(e.target.value)}>
        <option value="">{usual ?? "None"}</option>
        {usual !== undefined && <option value="0">None (strict)</option>}
        {choices.map((choice) => (
          <option key={choice} value={choice}>
            {graceSays(choice)}
          </option>
        ))}
      </select>
    </label>
  );
}
