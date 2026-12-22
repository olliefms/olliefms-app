import { useInstall, useOnline } from "../app.js";
import type { Load } from "../loads/model.js";
import { useLoadSave } from "../loads/queries.js";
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

function About(props: {
  suggested: { status: string; issues: (keyof typeof WHY)[] };
  use: (() => void) | undefined;
  busy: boolean;
  error: Error | null;
}) {
  const { suggested, use, busy, error } = props;
  const online = useOnline();
  return (
    <>
      {suggested.status === "pending" && <p className="muted">Working out the road miles…</p>}
      {suggested.issues.map((issue) => (
        <p key={issue} className="muted">
          {WHY[issue]}
        </p>
      ))}
      {use && (
        <button type="button" className="button quiet" disabled={busy || !online} onClick={use}>
          {busy ? "Saving…" : "Use the suggested miles"}
        </button>
      )}
      {error && (
        <p className="problem" role="alert">
          {error.message}
        </p>
      )}
    </>
  );
}

/** What of a trip's suggested miles isn't what was entered. */
export function milesToTake(trip: Trip): { loadedMiles?: number; deadheadMiles?: number } {
  const { loaded = null, deadhead = null } = trip.suggestedMiles ?? {};
  return {
    ...(loaded === null || loaded === trip.loadedMiles ? {} : { loadedMiles: loaded }),
    ...(deadhead === null || deadhead === trip.deadheadMiles ? {} : { deadheadMiles: deadhead }),
  };
}

export function TripMiles({ trip }: { trip: Trip }) {
  const { client } = useInstall().session;
  const may = useCan()("trips.update");
  const save = useTripSave((body: ReturnType<typeof milesToTake>, idempotencyKey) =>
    client.trips.update(trip.id, body, { idempotencyKey }),
  );
  if (!trip.suggestedMiles || trip.status === "completed" || trip.status === "cancelled") return null;
  const take = milesToTake(trip);
  return (
    <About
      suggested={trip.suggestedMiles}
      use={may && Object.keys(take).length ? () => save.mutate(take) : undefined}
      busy={save.isPending}
      error={save.error}
    />
  );
}

export function LoadMiles({ load }: { load: Load }) {
  const { client } = useInstall().session;
  const may = useCan()("loads.update");
  const save = useLoadSave((miles: number, idempotencyKey) =>
    client.loads.update(load.id, { miles }, { idempotencyKey }),
  );
  if (!load.suggestedMiles || load.status !== "open") return null;
  const { miles } = load.suggestedMiles;
  return (
    <About
      suggested={load.suggestedMiles}
      use={may && miles !== null && miles !== load.miles ? () => save.mutate(miles) : undefined}
      busy={save.isPending}
      error={save.error}
    />
  );
}
