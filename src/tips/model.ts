import type { Result } from "@olliefms/sdk";
import { ago, DAY } from "../time.js";
import type { Stop, Trip } from "../trips/model.js";

export type Tip = Result<"trips.tips">["items"][number]["tips"][number];
export type Topic = Tip["topic"];
export type Answer = NonNullable<Tip["answer"]>;

/** What a tip can be about, and the quick answers it takes, as the server has them. */
export const TOPICS: Record<Topic, { name: string; answers?: Partial<Record<Answer, string>> }> = {
  hazard: { name: "Hazard" },
  entrance: { name: "Entrance" },
  check_in: { name: "Check-in" },
  waiting: { name: "Truck waiting", answers: { on_site: "On site", nearby: "Nearby", none: "None" } },
  backing: { name: "Backing", answers: { easy: "Easy", tight: "Tight", blind_side: "Blind side" } },
  restroom: { name: "Restroom", answers: { inside: "Inside", portable: "Portable", none: "None" } },
  overnight_parking: {
    name: "Overnight parking",
    answers: { yes: "Yes", ask_first: "Ask first", no: "No" },
  },
  lumper: { name: "Lumper", answers: { required: "Required", optional: "Optional", none: "None" } },
  scale: { name: "Scale", answers: { yes: "Yes", no: "No" } },
  safety_gear: { name: "Safety gear" },
  other: { name: "Other" },
};

export const tipTitle = ({ topic, answer }: Pick<Tip, "topic" | "answer">): string => {
  const { name, answers } = TOPICS[topic] ?? { name: topic };
  return answer ? `${name}: ${answers?.[answer] ?? answer}` : name;
};

const DOUBTS: Record<Tip["doubts"][number], string> = {
  reported: "reported out of date",
  conflicting: "drivers disagree",
  moved: "facility has moved since",
};

/** Why not to rely on a tip, or nothing. */
export function tipDoubt({ status, doubts }: Pick<Tip, "status" | "doubts">): string {
  if (status === "current") return "";
  const why = doubts.map((doubt) => DOUBTS[doubt]).join(", ");
  return `${status === "outdated" ? "Out of date" : "Disputed"}${why ? `: ${why}` : ""}`;
}

/** Who wrote or reported something, as the office is told: a driver, or the drivers of a truck's tablet. */
export type By = Partial<Pick<Tip, "driverId" | "onBehalfOf">>;
export const writers = ({ driverId, onBehalfOf }: By, names: Map<string, string>): string =>
  (driverId ? [driverId] : (onBehalfOf ?? [])).flatMap((id) => names.get(id) ?? []).join(" and ");

/** Who vouches for a tip, and how long ago that was. */
export const tipAge = (tip: Tip, now: number, who = ""): string =>
  [
    tip.source === "office" ? "Office" : who || "Driver",
    `confirmed ${ago(tip.lastConfirmedAt, now)}`,
    tip.confirmations > 0 && `${tip.confirmations} other${tip.confirmations === 1 ? "" : "s"} agree`,
  ]
    .filter(Boolean)
    .join(" · ");

/** For this long after a visit the server takes a tip about it. */
const TELL_WITHIN = 30 * DAY;

/** Whether somebody on this trip may still tell of a stop: they were sent there, and not long ago. */
export function mayTell(
  trip: Pick<Trip, "dispatch" | "completion" | "cancellation">,
  stop: Pick<Stop, "skipped" | "actualArrival" | "actualDeparture">,
  now: number,
): boolean {
  if (!trip.dispatch || (stop.skipped && !stop.actualArrival)) return false;
  const left =
    stop.actualDeparture ??
    stop.actualArrival ??
    trip.completion?.completedAt ??
    trip.cancellation?.cancelledAt;
  return !left || now - Date.parse(left) <= TELL_WITHIN;
}

export interface TipDraft {
  topic: Topic;
  answer: string;
  text: string;
  place: Tip["place"];
}
export const draftOf = (tip?: Tip): TipDraft => ({
  topic: tip?.topic ?? "entrance",
  answer: tip?.answer ?? "",
  text: tip?.text ?? "",
  place: tip?.place ?? null,
});

/** What of a draft the server is to be told: all that a new tip has, or what a changed one says otherwise. */
export function tipBody(now: TipDraft, was?: TipDraft) {
  const say = (draft: TipDraft) => ({
    topic: draft.topic,
    answer: (draft.answer || null) as Answer | null,
    text: draft.text.trim() || null,
    place: draft.place,
  });
  const [next, before] = [say(now), was && say(was)];
  return {
    ...(!before || next.topic !== before.topic ? { topic: next.topic } : {}),
    ...((before ? next.answer !== before.answer : next.answer) ? { answer: next.answer } : {}),
    ...((before ? next.text !== before.text : next.text) ? { text: next.text } : {}),
    ...((before ? JSON.stringify(next.place) !== JSON.stringify(before.place) : next.place)
      ? { place: next.place }
      : {}),
  };
}
