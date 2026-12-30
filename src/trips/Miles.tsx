import { OllieApiError } from "@olliefms/sdk";
import { useState } from "react";
import { useInstall, useOnline } from "../app.js";
import { useAttention } from "../attention/attention.js";
import type { Load } from "../loads/model.js";
import { lacks } from "../pay/model.js";
import { usePaySave } from "../pay/queries.js";
import { openedOn, useSaveAbout } from "../save.js";
import { Glyph } from "../ui/Glyph.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import type { Trip } from "./model.js";
import { useCan } from "./queries.js";

const count = (miles: number) => miles.toLocaleString("en-US", { maximumFractionDigits: 1 });

type Source = "entered" | "calculated" | null | undefined;
type Suggested = Pick<NonNullable<Trip["suggestedMiles"]>, "status" | "review">;

/**
 * Whether miles somebody entered are too far from the road's to be only another way of counting them. The
 * server allows twice as much on its built-in map, and says which it was only by asking for a look.
 */
const farOff = (entered: number, road: number, share: number): boolean =>
  Math.abs(entered - road) > Math.max(5, road * share);

/** The road's miles where somebody should look at them: none are entered, or others by far. */
function toLookAt(
  miles: number | null,
  source: Source,
  road: number | null | undefined,
  about: Suggested | null | undefined,
): number | null {
  if (!about?.review || road === null || road === undefined) return null;
  if (miles === null) return road;
  // One review speaks for all of a trip's miles, and miles that are missing come first in it.
  return source === "entered" && farOff(miles, road, about.review === "differs" ? 0.1 : 0.2) ? road : null;
}

/** Miles and whose they are, and the road's beside them where somebody should look. */
export function Miles(props: {
  miles: number | null;
  source: Source;
  road: number | null | undefined;
  about: Suggested | null | undefined;
}) {
  const { miles, source, road, about } = props;
  const look = toLookAt(miles, source, road, about);
  return (
    <>
      {miles !== null
        ? count(miles)
        : about?.status === "pending" && look === null
          ? "Calculating…"
          : "Not entered"}
      {miles !== null && source === "calculated" && <span className="muted"> calculated</span>}
      {look !== null && <span className="suggested">Suggested: {count(look)}</span>}
    </>
  );
}

/** A trip's two miles. Once it is closed only missing ones matter, and cancelled, nobody drove its route. */
export function TripMilesOf({ trip, name }: { trip: Trip; name: Name }) {
  const loaded = name === "loadedMiles";
  const asked = trip.status !== "cancelled" && (trip.status !== "completed" || trip[name] === null);
  return (
    <Miles
      miles={trip[name]}
      source={loaded ? trip.loadedMilesSource : trip.deadheadMilesSource}
      road={loaded ? trip.suggestedMiles?.loaded : trip.suggestedMiles?.deadhead}
      about={asked ? trip.suggestedMiles : null}
    />
  );
}

/** Says where a number that was typed is the calculated one, which the server then goes on calculating. */
export const saysCalculated = (typed: unknown, source: Source) => {
  if (typeof typed === "number" && source === "calculated")
    say("Same as calculated, so they keep updating with the stops.");
};

/** What an empty box for miles stands for. */
export const milesHint = (miles: number | null | undefined, source: Source): string | undefined =>
  source === "calculated" && typeof miles === "number" ? `Calculated: ${count(miles)}` : undefined;

const WHY = {
  no_previous_trip: "Empty miles unknown: set the previous trip, or check the truck's position.",
  no_coordinates: "Miles not calculated: a stop has no map location.",
  no_route: "Miles not calculated: no route between two stops.",
  no_delivery: "Miles not calculated: load has no delivery.",
};

interface Offer {
  words: string;
  take: () => void;
}

function About(props: {
  suggested: Suggested & { issues: (keyof typeof WHY)[] };
  offers: Offer[];
  busy: boolean;
  error: Error | null;
}) {
  const { suggested, offers, busy, error } = props;
  const online = useOnline();
  return (
    <>
      {suggested.review === "incomplete" &&
        suggested.issues.map((issue) => (
          <p key={issue} className="muted">
            {WHY[issue]}
          </p>
        ))}
      {offers.length > 0 && (
        <div className="actions">
          {offers.map(({ words, take }) => (
            <button
              key={words}
              type="button"
              className="button quiet"
              disabled={busy || !online}
              onClick={take}
            >
              <Glyph>{words}</Glyph>
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="problem" role="alert">
          {error.message}
        </p>
      )}
    </>
  );
}

const replaces = (entered: number, suggested: number, what: string) =>
  `Replace ${count(entered)} with ${count(suggested)} ${what}`;
/** Miles are pay, so what somebody entered since this was shown is never written over. */
const changedMeanwhile = () => new Error("Someone else changed the miles. Not saved.");

type Entered = Pick<Trip, "loadedMiles" | "deadheadMiles">;
type Name = keyof Entered;
type Take = Partial<Record<Name, number>>;

/** A record's miles by name, and the road's. */
export type Known<K extends string> = Record<K, { miles: number | null; road: number | null }>;
const known = (trip: Trip): Known<Name> => ({
  loadedMiles: { miles: trip.loadedMiles, road: trip.suggestedMiles?.loaded ?? null },
  deadheadMiles: { miles: trip.deadheadMiles, road: trip.suggestedMiles?.deadhead ?? null },
});
const knownLoad = (load: Load): Known<"miles"> => ({
  miles: { miles: load.miles ?? null, road: load.suggestedMiles?.miles ?? null },
});

/**
 * Takes the road's miles. The server is asked to fill them in, so that they go on following the stops. Where
 * the company has it fill in nothing they are entered instead, as the answer has them: the stops may have
 * changed since the page was read. Miles still being worked out are left to the server.
 */
export async function takeRoad<K extends string, R>(
  names: K[],
  update: (body: { [Name in K]?: number | null }, step: string) => Promise<R>,
  read: (answer: R) => Known<K>,
): Promise<R> {
  const body = (from: K[], value: (name: K) => number | null) =>
    Object.fromEntries(from.map((name) => [name, value(name)])) as { [Name in K]?: number | null };
  const answer = await update(
    body(names, () => null),
    "",
  );
  const now = read(answer);
  const left = names.filter((name) => now[name].miles === null && now[name].road !== null);
  if (!left.length) return answer;
  try {
    return await update(
      body(left, (name) => now[name].road),
      "-enter",
    );
  } catch {
    throw new Error("The old miles were cleared, but the new ones weren't saved. Try again.");
  }
}

/** Refuses where the miles, or the road they were offered from, are no longer what was shown. */
function unchanged<K extends string>(names: K[], now: Known<K>, shown: Known<K>): false {
  if (names.some((name) => now[name].miles !== shown[name].miles || now[name].road !== shown[name].road))
    throw changedMeanwhile();
  return false;
}
const taken = <K extends string>(names: K[], now: Known<K>, what: string) =>
  say(
    names.some((name) => now[name].miles === null)
      ? `Miles for ${what} are being calculated.`
      : `Miles for ${what} saved.`,
  );

/** What can be taken of the road's miles: what isn't entered at once, and what is far off, one by one. */
export function milesToTake(trip: Trip): { fill: Take; replace: Take[] } {
  const about = trip.suggestedMiles;
  const fill: Take = {};
  const replace: Take[] = [];
  for (const [name, source, road] of [
    ["loadedMiles", trip.loadedMilesSource, about?.loaded],
    ["deadheadMiles", trip.deadheadMilesSource, about?.deadhead],
  ] as const) {
    const look = toLookAt(trip[name], source, road, about);
    if (look === null) continue;
    if (trip[name] === null) fill[name] = look;
    else replace.push({ [name]: look });
  }
  return { fill, replace };
}

export function TripMiles({ trip }: { trip: Trip }) {
  const { client } = useInstall().session;
  const may = useCan()("trips.update");
  const [guard] = useState(() => openedOn("trip"));
  const save = useSaveAbout(
    ["trips", "plans", "routes", "loads", "attention"],
    async ({ names, shown }: { names: Name[]; shown: Known<Name> }, idempotencyKey) => {
      await guard(idempotencyKey, async () =>
        unchanged(names, known(await client.trips.get(trip.id)), shown),
      );
      return takeRoad(
        names,
        (body, step) => client.trips.update(trip.id, body, { idempotencyKey: `${idempotencyKey}${step}` }),
        known,
      );
    },
  );
  if (trip.status === "completed" || trip.status === "cancelled") return <ClosedMiles trip={trip} />;
  if (!trip.suggestedMiles) return null;
  const { loadedMiles, deadheadMiles } = trip;
  const { fill, replace } = milesToTake(trip);
  const use = (take: Take) => () => {
    const names = Object.keys(take) as Name[];
    save.mutate(
      { names, shown: known(trip) },
      { onSuccess: (now) => taken(names, known(now), trip.tripNumber) },
    );
  };
  const offers = [
    ...(Object.keys(fill).length ? [{ words: "Use suggested miles", take: use(fill) }] : []),
    ...replace.map((take) => ({
      words:
        take.loadedMiles === undefined
          ? replaces(deadheadMiles ?? 0, take.deadheadMiles ?? 0, "empty miles")
          : replaces(loadedMiles ?? 0, take.loadedMiles, "loaded miles"),
      take: use(take),
    })),
  ];
  return (
    <About
      suggested={trip.suggestedMiles}
      offers={may ? offers : []}
      busy={save.isPending}
      error={save.error}
    />
  );
}

export function LoadMiles({ load }: { load: Load }) {
  const { client } = useInstall().session;
  const may = useCan()("loads.update");
  const [guard] = useState(() => openedOn("load"));
  const now = load.miles ?? null;
  const save = useSaveAbout(
    ["loads", "routes", "attention", "trips"],
    async (shown: Known<"miles">, idempotencyKey) => {
      await guard(idempotencyKey, async () =>
        unchanged(["miles"], knownLoad(await client.loads.get(load.id)), shown),
      );
      return takeRoad(
        ["miles"],
        (body, step) => client.loads.update(load.id, body, { idempotencyKey: `${idempotencyKey}${step}` }),
        knownLoad,
      );
    },
  );
  if (!load.suggestedMiles || load.status !== "open") return null;
  const look = toLookAt(now, load.milesSource, load.suggestedMiles.miles, load.suggestedMiles);
  const offers =
    may && look !== null
      ? [
          {
            words: now === null ? "Use suggested miles" : replaces(now, look, "loaded miles"),
            take: () =>
              save.mutate(knownLoad(load), {
                onSuccess: (saved) => taken(["miles"], knownLoad(saved), load.loadNumber),
              }),
          },
        ]
      : [];
  return <About suggested={load.suggestedMiles} offers={offers} busy={save.isPending} error={save.error} />;
}

/** A closed trip's miles change only as a correction to its pay, and are asked for while some are missing. */
function ClosedMiles({ trip }: { trip: Trip }) {
  const may = useCan()("trips.correctPay");
  const { suggestedMiles: about, status } = trip;
  // What "needs attention" asks for can be entered here, also where nobody's pay goes by it.
  const asked = useAttention("trips", may && status === "completed").data?.find(
    ({ kind, subject }) => kind === "trip_miles_missing" && subject.id === trip.id,
  )?.facts.missingMiles;
  if (!about?.review && !asked) return null;
  // Nobody drove the freight of a cancelled trip.
  const missing = (["loadedMiles", "deadheadMiles"] as const).filter(
    (name) =>
      trip[name] === null &&
      (name === "deadheadMiles" || status === "completed") &&
      (!asked || asked.includes(name === "loadedMiles" ? "loaded" : "deadhead")),
  );
  // Miles that nobody's pay goes by may stay missing, and once that pay is settled they have to.
  const unpaid = trip.pay?.length && !trip.pay.some((pay) => lacks(pay).miles.length || lacks(pay).others);
  if (!missing.length || (unpaid && !asked)) return null;
  return (
    <>
      <p className="late">
        {status === "cancelled" ? "Enter the empty miles driven, 0 for none." : "Miles missing."}
      </p>
      {may && (
        <div className="actions">
          <Opens sheet={(close) => <EnterMiles trip={trip} missing={missing} close={close} />}>
            Enter miles
          </Opens>
        </div>
      )}
    </>
  );
}

function EnterMiles(props: { trip: Trip; missing: Name[]; close: () => void }) {
  const { close } = props;
  const { client } = useInstall().session;
  const [{ trip, missing }] = useState(props);
  const road = { loadedMiles: trip.suggestedMiles?.loaded, deadheadMiles: trip.suggestedMiles?.deadhead };
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      missing.map((name) => [name, trip.status === "completed" ? String(road[name] ?? "") : ""]),
    ),
  );
  const save = usePaySave(
    async (miles: Take, idempotencyKey) => {
      const was = Object.fromEntries(missing.map((name) => [name, null]));
      try {
        await client.trips.correctPay(trip.id, { ...miles, was }, { idempotencyKey });
      } catch (e) {
        if (e instanceof OllieApiError && e.code === "trip-pay-changed") throw changedMeanwhile();
        throw e;
      }
    },
    ["trips", "plans", "attention"],
  );
  return (
    <Sheet
      title={`Miles for ${trip.tripNumber}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(Object.fromEntries(missing.map((name) => [name, Number(typed[name])])), {
          onSuccess: () => {
            say(`Miles for ${trip.tripNumber} saved.`);
            close();
          },
        })
      }
    >
      <div className="pair">
        {missing.map((name) => (
          <label key={name} className="field">
            {name === "loadedMiles" ? "Loaded miles" : "Empty miles"}
            <input
              type="number"
              inputMode="decimal"
              required
              min={0}
              max={99_999}
              step={0.1}
              value={typed[name] ?? ""}
              onChange={(e) => setTyped({ ...typed, [name]: e.target.value })}
            />
          </label>
        ))}
      </div>
    </Sheet>
  );
}
