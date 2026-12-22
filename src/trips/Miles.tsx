import { useState } from "react";
import { useInstall, useOnline } from "../app.js";
import type { Load } from "../loads/model.js";
import { useLoadSave } from "../loads/queries.js";
import { openedOn } from "../save.js";
import { Glyph } from "../ui/Glyph.js";
import { say } from "../ui/Said.js";
import type { Trip } from "./model.js";
import { useCan, useTripSave } from "./queries.js";

const count = (miles: number) => miles.toLocaleString("en-US", { maximumFractionDigits: 1 });

/** Miles as they were entered, and beside them what the server makes the road to be, where that differs. */
export function Miles(props: { entered: number | null; suggested: number | null | undefined }) {
  const { entered, suggested } = props;
  return (
    <>
      {entered === null ? "Not entered" : count(entered)}
      {suggested !== null && suggested !== undefined && suggested !== entered && (
        <span className="suggested">Suggested: {count(suggested)}</span>
      )}
    </>
  );
}

const WHY = {
  no_previous_trip:
    "Empty miles can't be suggested until the trip says which one it follows, as they start where that one ended.",
  no_coordinates: "Some miles can't be suggested, because a stop hasn't been found on the map.",
  no_route: "Some miles can't be suggested, because no road was found between two stops.",
  no_delivery: "Miles can't be suggested until the load has a delivery.",
};

interface Offer {
  words: string;
  take: () => void;
}

function About(props: {
  suggested: { status: string; issues: (keyof typeof WHY)[] };
  offers: Offer[];
  busy: boolean;
  error: Error | null;
}) {
  const { suggested, offers, busy, error } = props;
  const online = useOnline();
  return (
    <>
      {suggested.status === "pending" && <p className="muted">Working out the road miles…</p>}
      {suggested.issues.map((issue) => (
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
const changedMeanwhile = () =>
  new Error("Somebody else entered other miles meanwhile. Nothing is saved. Look at them first.");

type Entered = Pick<Trip, "loadedMiles" | "deadheadMiles">;
type Take = Partial<{ [K in keyof Entered]: number }>;

/** What can be taken of a trip's suggested miles: what isn't entered at once, and what is, one by one. */
export function milesToTake(trip: Trip): { fill: Take; replace: Take[] } {
  const { loaded = null, deadhead = null } = trip.suggestedMiles ?? {};
  const fill: Take = {};
  const replace: Take[] = [];
  for (const [name, miles] of [
    ["loadedMiles", loaded],
    ["deadheadMiles", deadhead],
  ] as const) {
    if (miles === null || miles === trip[name]) continue;
    if (trip[name] === null) fill[name] = miles;
    else replace.push({ [name]: miles });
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
    return client.trips.update(trip.id, take, { idempotencyKey });
  });
  if (!trip.suggestedMiles || trip.status === "completed" || trip.status === "cancelled") return null;
  const { loadedMiles, deadheadMiles } = trip;
  const { fill, replace } = milesToTake(trip);
  const use = (take: Take) => () =>
    save.mutate(
      { take, shown: { loadedMiles, deadheadMiles } },
      { onSuccess: () => say(`The suggested miles are entered on ${trip.tripNumber}.`) },
    );
  const offers = [
    ...(Object.keys(fill).length ? [{ words: "Use the suggested miles", take: use(fill) }] : []),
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
  const entered = load.miles ?? null;
  const save = useLoadSave(
    async ({ miles, shown }: { miles: number; shown: number | null }, idempotencyKey) => {
      await guard(idempotencyKey, async () => {
        if (((await client.loads.get(load.id)).miles ?? null) !== shown) throw changedMeanwhile();
        return false;
      });
      return client.loads.update(load.id, { miles }, { idempotencyKey });
    },
  );
  if (!load.suggestedMiles || load.status !== "open") return null;
  const { miles } = load.suggestedMiles;
  const offers =
    may && miles !== null && miles !== entered
      ? [
          {
            words: entered === null ? "Use the suggested miles" : replaces(entered, miles, "loaded miles"),
            take: () =>
              save.mutate(
                { miles, shown: entered },
                { onSuccess: () => say(`The suggested miles are entered on ${load.loadNumber}.`) },
              ),
          },
        ]
      : [];
  return <About suggested={load.suggestedMiles} offers={offers} busy={save.isPending} error={save.error} />;
}
