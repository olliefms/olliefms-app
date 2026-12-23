import { OllieApiError } from "@olliefms/sdk";
import { useState } from "react";
import { useInstall, useOnline } from "../app.js";
import type { Load } from "../loads/model.js";
import { useLoadSave } from "../loads/queries.js";
import { usePaySave } from "../pay/queries.js";
import { openedOn } from "../save.js";
import { Glyph } from "../ui/Glyph.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import type { Trip } from "./model.js";
import { useCan, useTripSave } from "./queries.js";

const count = (miles: number) => miles.toLocaleString("en-US", { maximumFractionDigits: 1 });

type Source = "entered" | "calculated" | null | undefined;
type Suggested = Pick<NonNullable<Trip["suggestedMiles"]>, "status" | "review">;

/** Whether miles somebody entered are too far from the road's to be only another way of counting them. */
const farOff = (entered: number, road: number): boolean => Math.abs(entered - road) > Math.max(5, road * 0.1);

/** The road's miles where somebody should look at them: none are entered, or others by far. */
function toLookAt(
  miles: number | null,
  source: Source,
  road: number | null | undefined,
  about: Suggested | null | undefined,
): number | null {
  if (!about?.review || road === null || road === undefined) return null;
  if (miles === null) return road;
  return about.review === "differs" && source === "entered" && farOff(miles, road) ? road : null;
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

/** What an empty box for miles stands for. */
export const milesHint = (miles: number | null | undefined, source: Source): string | undefined =>
  source === "calculated" && typeof miles === "number" ? `Calculated: ${count(miles)}` : undefined;

const WHY = {
  no_previous_trip: "Empty miles not calculated: previous trip not set.",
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
type Take = Partial<{ [K in keyof Entered]: number }>;

/**
 * Takes the road's miles. In place of entered ones the number is given back to the server, so that it goes
 * on following the stops. Where the company has the server fill in nothing, it is entered instead.
 */
async function takeRoad<K extends string, R extends { [Name in K]?: number | null }>(
  take: { [Name in K]?: number },
  shown: { [Name in K]?: number | null },
  update: (body: { [Name in K]?: number | null }, step: string) => Promise<R>,
): Promise<R> {
  const names = Object.keys(take) as K[];
  const given = names.filter((name) => typeof shown[name] === "number");
  if (!given.length) return update(take, "");
  const only = (from: K[], value: (name: K) => number | null | undefined) =>
    Object.fromEntries(from.map((name) => [name, value(name)])) as { [Name in K]?: number | null };
  const now = await update(
    only(names, (name) => (given.includes(name) ? null : take[name])),
    "",
  );
  const empty = given.filter((name) => typeof now[name] !== "number");
  return empty.length
    ? update(
        only(empty, (name) => take[name]),
        "-enter",
      )
    : now;
}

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
  const save = useTripSave(async ({ take, shown }: { take: Take; shown: Entered }, idempotencyKey) => {
    await guard(idempotencyKey, async () => {
      const now = await client.trips.get(trip.id);
      if ((Object.keys(take) as (keyof Entered)[]).some((name) => now[name] !== shown[name]))
        throw changedMeanwhile();
      return false;
    });
    return takeRoad(take, shown, (body, step) =>
      client.trips.update(trip.id, body, { idempotencyKey: `${idempotencyKey}${step}` }),
    );
  });
  if (!trip.suggestedMiles) return null;
  if (trip.status === "completed" || trip.status === "cancelled") return <ClosedMiles trip={trip} />;
  const { loadedMiles, deadheadMiles } = trip;
  const { fill, replace } = milesToTake(trip);
  const use = (take: Take) => () =>
    save.mutate(
      { take, shown: { loadedMiles, deadheadMiles } },
      { onSuccess: () => say(`Suggested miles saved on ${trip.tripNumber}.`) },
    );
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
  const save = useLoadSave(
    async ({ miles, shown }: { miles: number; shown: number | null }, idempotencyKey) => {
      await guard(idempotencyKey, async () => {
        if (((await client.loads.get(load.id)).miles ?? null) !== shown) throw changedMeanwhile();
        return false;
      });
      return takeRoad({ miles }, { miles: shown }, (body, step) =>
        client.loads.update(load.id, body, { idempotencyKey: `${idempotencyKey}${step}` }),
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
              save.mutate(
                { miles: look, shown: now },
                { onSuccess: () => say(`Suggested miles saved on ${load.loadNumber}.`) },
              ),
          },
        ]
      : [];
  return <About suggested={load.suggestedMiles} offers={offers} busy={save.isPending} error={save.error} />;
}

/** A closed trip's miles change only as a correction to its pay, and are asked for while some are missing. */
function ClosedMiles({ trip }: { trip: Trip }) {
  const may = useCan()("trips.correctPay");
  const { suggestedMiles: about, status } = trip;
  if (!about?.review) return null;
  // Nobody drove the freight of a cancelled trip.
  const missing = (["loadedMiles", "deadheadMiles"] as const).filter(
    (name) => trip[name] === null && (name === "deadheadMiles" || status === "completed"),
  );
  if (!missing.length) return null;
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

function EnterMiles(props: { trip: Trip; missing: (keyof Entered)[]; close: () => void }) {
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
