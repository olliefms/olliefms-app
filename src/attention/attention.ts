import type { Result } from "@olliefms/sdk";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useInstall } from "../app.js";
import { ago, duration, MINUTE, when } from "../time.js";
import { UNCONFIRMED } from "../trips/changes.js";
import { type HoursPlan, headline, isOpen, place, type Tone, type Trip } from "../trips/model.js";

// The server works out what needs somebody, and tells each person only what they can put right.

export type Item = Result<"attention.list">["items"][number];
type SectionId = Item["section"];

/** Sections shown row by row. The others are said as a count and a sum, so as many are read as the server lists. */
const ROWS = new Set<SectionId>(["trips", "loads", "maintenance", "compliance", "billing"]);
const mostOf = (section: SectionId) => (ROWS.has(section) ? 500 : 3000);

/** The menu's name for a section of the list, where it has another. */
const MENU: Partial<Record<SectionId, string>> = {
  driver_pay: "driver-pay",
  fuel_tax: "fuel-tax",
  equipment: "fleet",
};
export const menuId = (section: SectionId): string => MENU[section] ?? section;

/** The server asks not to be asked every few seconds; changes bring it sooner (live.ts). */
const EVERY = 2 * MINUTE;

export function useAttention(section: SectionId, enabled = true) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["attention", "list", section],
    enabled,
    refetchInterval: EVERY,
    queryFn: async ({ signal }) => {
      const items: Item[] = [];
      for await (const item of client.attention.listAll({ section, limit: 200 }, { signal })) {
        items.push(item);
        if (items.length === mostOf(section)) break;
      }
      return items;
    },
  });
}

function useCounted() {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["attention", "counts"],
    refetchInterval: EVERY,
    queryFn: () => client.attention.counts(),
  });
}

/**
 * The list of a section that an older server doesn't know, and would refuse to be asked for: null where it isn't
 * among those the server counts for this person. Until those are read, the reading of them stands in for it.
 */
export function useNewerAttention(section: SectionId, enabled: boolean) {
  const counted = useCounted();
  const known = !!counted.data?.sections.some((one) => one.section === section);
  const list = useAttention(section, enabled && known);
  if (!enabled || (counted.data && !known)) return null;
  if (known) return list;
  const { error, dataUpdatedAt, refetch } = counted;
  return { data: undefined, error, dataUpdatedAt, refetch };
}

/** Whether the server lists what waits for the office, as far as this person is given any of it. */
export const useListsOffice = (): boolean =>
  !!useCounted().data?.sections.some(({ section }) => MENU[section] || section === "accounting");

/** How many things the lists on screen hold, as "trips:4 loads:2". Of one cut short only the server knows. */
export const listed = (queries: QueryClient) =>
  queries
    .getQueryCache()
    .findAll({ queryKey: ["attention", "list"], type: "active" })
    .flatMap(({ queryKey, state }) =>
      Array.isArray(state.data) && state.data.length < mostOf(queryKey[2] as SectionId)
        ? [`${queryKey[2]}:${state.data.length}`]
        : [],
    )
    .join(" ");

/**
 * How many things wait in each section, by its name in the menu. A list on screen loses what is over at once, before
 * the server counts again, so the menu goes by the list and never disagrees with the page beside it.
 */
export function useCounts(): Map<string, number> {
  const { data } = useCounted();
  const queries = useQueryClient();
  const shown = useSyncExternalStore(
    useCallback((changed) => queries.getQueryCache().subscribe(changed), [queries]),
    () => listed(queries),
  );
  return useMemo(() => {
    const counts = new Map<string, number>(data?.sections.map(({ section, total }) => [section, total]));
    for (const one of shown.split(" ").filter(Boolean)) {
      const [section = "", total] = one.split(":");
      counts.set(section, Number(total));
    }
    return new Map([...counts].map(([section, total]) => [menuId(section as SectionId), total]));
  }, [data, shown]);
}

/** Kinds that say nothing of how the trip itself is going. */
export const BESIDE = new Set(["trip_unconfirmed", "trip_miles_missing"]);

/** The first, and so most urgent, item about each trip. */
export function useTripItems(): Map<string, Item> {
  const { data } = useAttention("trips");
  return useMemo(
    () =>
      new Map(
        [...(data ?? [])]
          // Whether a driver has confirmed a change says nothing of how the trip is going, nor do its miles.
          .filter(({ kind, subject }) => !BESIDE.has(kind) && subject.type === "trip")
          .reverse()
          .map((item) => [item.subject.id, item]),
      ),
    [data],
  );
}

const REST = {
  break: "30-minute break",
  split_rest: "Split rest period",
  rest: "10-hour rest",
  recap: "Recap wait",
  restart: "34-hour restart",
};

/** How a truck's tablet was when it was last heard from, as far as it said: "last on power, battery 80%". */
const tabletWas = ({ tabletOnPower, tabletBatteryPercent, tabletUnsent }: Item["facts"]): string =>
  [
    tabletOnPower === true && "on power",
    tabletOnPower === false && "not on power",
    typeof tabletBatteryPercent === "number" && `battery ${tabletBatteryPercent}%`,
    !!tabletUnsent && `${tabletUnsent} unsent`,
  ]
    .filter(Boolean)
    .join(", ")
    .replace(/^./, "last $&");

const related = (item: Item, type: Item["subject"]["type"]) =>
  item.related.filter((one) => one.type === type);

/**
 * A truck's tablet that has stopped calling the server. The trip is there only when the truck is at work and has
 * no other tablet that calls, so nothing is said without it: the truck can be on one all the same.
 */
export function tabletWords(item: Item, now = Date.now()) {
  const [truck] = related(item, "truck");
  const [trip] = related(item, "trip");
  const drivers = related(item, "driver").map(({ label }) => label);
  const { tabletSeenAt: seen } = item.facts;
  const whose = truck ? `truck ${truck.label}'s tablet` : "a truck's tablet";
  const was = tabletWas(item.facts);
  return {
    trip,
    title: seen
      ? `No contact from ${whose} for ${duration((now - Date.parse(seen)) / MINUTE)}`
      : `No contact from ${whose}${seen === null ? " since it was paired" : ""}`,
    facts: [
      trip && `${[trip.label, drivers.join(" and ")].filter(Boolean).join(", ")}.`,
      // A truck can have two, such as an old one that was never retired.
      `${item.subject.label}${was && `: ${was}`}.`,
    ],
  };
}

/** Whether what the list says of a quiet tablet's trip still holds. If not, the server is about to say what does. */
export function tabletStill(item: Item, trip: Trip | undefined): boolean {
  return !trip || (isOpen(trip) && trip.truck?.id === related(item, "truck")[0]?.id);
}

/** An item about a trip in a dispatcher's words. The trip, where it was read, names the city. */
export function tripWords(
  item: Item,
  trip?: Trip,
  now = Date.now(),
): { title: string; tone: Tone; more: string } {
  const { facts } = item;
  const stop = trip?.stops?.find((s) => s.id === facts.stopId);
  const where = stop ? place(stop, trip) : (facts.stopName ?? "its next stop");
  const late = duration(facts.minutesLate ?? 0);
  const say = (title: string, tone: Tone, more = "") => ({ title, tone, more });
  switch (item.kind) {
    case "trip_late":
      // No hours are entered: this is what even the best case comes to.
      if (facts.basis === "best_case")
        return say(`At least ${late} late to ${where}`, "bad", "Even with a fully rested driver.");
      if (facts.opensAt && Date.parse(facts.opensAt) > now) {
        const opens = `Opens ${when(facts.opensAt, stop?.timezone, now)}.`;
        if (facts.basis === "passed") return say(`${late}+ late to ${where}`, "bad", opens);
        return say(
          `${facts.minutesLate ? `${late} late to ${where}, which` : where} is closed at the ETA`,
          "bad",
          opens,
        );
      }
      if (facts.basis === "passed") return say(`${late}+ late to ${where}`, "bad");
      if (facts.basis === "plan")
        return say(
          `Projected ${late} late to ${where}`,
          "bad",
          facts.hoursEstimated ? "Based on estimated hours." : "Based on driving time.",
        );
      return say(`${late} late to ${where}`, "bad");
    case "trip_hours_short":
      return say(
        `Short on hours, about ${late} late to ${where}`,
        "bad",
        [
          facts.rest && `${REST[facts.rest]} comes first.`,
          facts.hoursEstimated && "Hours are estimated.",
          facts.splitHelps && "A split sleeper rest would keep it on time.",
        ]
          .filter(Boolean)
          .join(" "),
      );
    case "trip_silent": {
      const { tabletSeenAt: seen, minutesSilent = 0 } = facts;
      // The tablet can call all along and still give no position.
      const calls = !!seen && now - Date.parse(seen) < (minutesSilent - 10) * MINUTE;
      const was = tabletWas(facts);
      return say(
        facts.minutesSilent === undefined
          ? "No recent contact"
          : `No ${calls ? "position or check call" : "contact"} for ${duration(facts.minutesSilent)}`,
        "watch",
        [
          `Next: ${where}.`,
          seen && `Truck tablet seen ${ago(seen, now)}${was && `, ${was}`}.`,
          seen === null && "Truck tablet not seen since it was paired.",
        ]
          .filter(Boolean)
          .join(" "),
      );
    }
    case "trip_held":
      return say(`At ${where} for ${duration(facts.minutesHeld ?? 0)}`, "watch");
    case "trip_unassigned":
      return say(
        facts.missing?.length ? `No ${facts.missing.join(" or ")} yet for ${where}` : `Unassigned, ${where}`,
        "watch",
      );
    case "trip_dispatch_due": {
      const due = facts.eta ?? facts.appointmentStart;
      return say("Not dispatched", "watch", due ? `Due at ${where} ${when(due, stop?.timezone, now)}.` : "");
    }
    case "trip_unconfirmed":
      return say(
        `${item.related[0]?.label ?? "The driver"} hasn't confirmed ${UNCONFIRMED[facts.toConfirm ?? "changed"]}`,
        item.urgency === "now" ? "bad" : "watch",
        `Waiting ${duration(facts.minutesWaiting ?? 0)}.`,
      );
    case "trip_miles_missing": {
      const { missingMiles = [], deliveredAt } = facts;
      return say(
        `Missing ${missingMiles.length === 1 ? (missingMiles[0] === "loaded" ? "loaded " : "empty ") : ""}miles`,
        "quiet",
        deliveredAt ? `Delivered ${when(deliveredAt, trip?.stops?.at(-1)?.timezone, now)}.` : "",
      );
    }
    default:
      return say("Needs review", "watch");
  }
}

/**
 * Whether an item can still be true of the trip as it is now. The list is read less
 * often than the trips, so a trip may have moved on from what it says.
 */
export function stillTrue(item: Item, trip: Trip): boolean {
  if (item.kind === "trip_unconfirmed") {
    const driver = item.related[0]?.id;
    return trip.confirmations?.some((one) => one.driver.id === driver && one.waiting) ?? true;
  }
  if (item.kind === "trip_miles_missing")
    return trip.status !== "cancelled" && (trip.loadedMiles === null || trip.deadheadMiles === null);
  if (!isOpen(trip)) return false;
  if (item.kind === "trip_unassigned") return trip.status === "planned";
  if (item.kind === "trip_dispatch_due") return trip.status === "assigned";
  const stop = trip.stops?.find((s) => s.id === item.facts.stopId);
  if (!stop) return true;
  if (stop.skipped || stop.actualDeparture) return false;
  // A new ETA is on the trip at once, and in the list up to half a minute later.
  if (item.kind === "trip_late" && item.facts.basis === "eta" && !stop.actualArrival) {
    const apart = (stop.runningLateMinutes ?? 0) - (item.facts.minutesLate ?? 0);
    if (Math.abs(apart) > 1) return false;
  }
  return item.kind === "trip_held" || !stop.actualArrival;
}

/** How a trip is going: what the server says needs somebody, else what its own times say. */
export const tripSays = (trip: Trip, item: Item | undefined, now: number, plan?: HoursPlan) =>
  item && item.kind !== "trip_dispatch_due" && stillTrue(item, trip)
    ? tripWords(item, trip, now)
    : headline(trip, now, plan);
