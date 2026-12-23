import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useInstall, useOnline } from "../app.js";
import { Changed } from "../history/History.js";
import { ago } from "../time.js";
import { Icon } from "../ui/Icon.js";
import { dial } from "../ui/phone.js";
import { Recorded } from "../ui/Recorded.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import {
  type Confirmation,
  changeLine,
  ENDED,
  type ToConfirm,
  type TripChange,
  UNCONFIRMED,
  zonesOf,
} from "./changes.js";
import { isOpen, type Trip } from "./model.js";
import {
  useCan,
  useChange,
  useDrivers,
  useEvery,
  useHolds,
  useNow,
  useOpenTrips,
  useTrip,
} from "./queries.js";

const KEY = ["trip-changes"];

/** What changed on this person's own trips since they last confirmed. */
export function useToConfirm() {
  const { client } = useInstall().session;
  const allowed = useCan()("me.tripChanges");
  return useQuery({
    queryKey: KEY,
    enabled: allowed,
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => (await client.me.tripChanges({ signal })).items,
  });
}

/** The changes a driver has to confirm: on all their trips, or on one. */
export function ToConfirmCards({ tripId }: { tripId?: string }) {
  const items = useToConfirm().data ?? [];
  return items
    .filter((item) => !tripId || item.tripId === tripId)
    .map((item) => <ToConfirmCard key={`${item.tripId} ${item.version}`} item={item} />);
}

function ToConfirmCard({ item }: { item: ToConfirm }) {
  const { tripId, tripNumber, version, what, since, changes } = item;
  const { client } = useInstall().session;
  const queries = useQueryClient();
  const online = useOnline();
  const may = useCan()("me.confirmTrip");
  const now = useNow();
  // Whoever may not read stops isn't told what changed, and so can't say that they know.
  const unseen = what === "changed" && !changes.length;
  const trip = useOpenTrips().data?.trips.find((one) => one.id === tripId);
  const save = useChange(tripId, async (shown: number) => {
    const { items } = await client.me.confirmTrip(tripId, { version: shown });
    // One being read since before this would bring back what was just confirmed.
    await queries.cancelQueries({ queryKey: KEY });
    // A change made meanwhile comes back in the answer, and waits in this one's place.
    queries.setQueryData<ToConfirm[]>(KEY, (was = []) => [
      ...items,
      ...was.filter((one) => one.tripId !== tripId),
    ]);
    queries.invalidateQueries({ queryKey: KEY });
    say(
      items.some((one) => one.tripId === tripId)
        ? `Confirmed. ${tripNumber} has changed again.`
        : `${tripNumber} confirmed.`,
    );
  });
  return (
    <section className="card to-confirm" aria-labelledby={`changed-${tripId}`}>
      <div className="split">
        <h2 id={`changed-${tripId}`} className="say tone-watch">
          {tripNumber} {what === "reassigned" && "is "}
          {what === "changed" ? "changed" : ENDED[what][0]}
        </h2>
        <span className="muted">{ago(since, now)}</span>
      </div>
      {unseen ? (
        <p>Call dispatch for the details.</p>
      ) : what === "changed" ? (
        <Lines changes={changes} trip={trip} now={now} />
      ) : (
        ENDED[what][1] && <p>{ENDED[what][1]}</p>
      )}
      {may && !unseen && (
        <div className="actions">
          <button
            type="button"
            className="button"
            disabled={!online || save.isPending}
            onClick={() => save.mutate(version)}
          >
            Got it<span className="hidden">, {tripNumber}</span>
          </button>
        </div>
      )}
      {save.error && (
        <p className="problem" role="alert">
          {save.error.message}
        </p>
      )}
    </section>
  );
}

function Lines({ changes, trip, now }: { changes: TripChange[]; trip: Trip | undefined; now: number }) {
  const zones = zonesOf(trip);
  return (
    <ul className="plain changes">
      {changes.map((change) => (
        <li key={`${change.what} ${change.stopId}`}>
          <Changed line={changeLine(change, zones, now)} />
        </li>
      ))}
    </ul>
  );
}

/** For the office: which drivers know of the trip's changes, and what the others still don't. */
export function Confirmations({ trip, now }: { trip: Trip; now: number }) {
  const mine = new Set((useToConfirm().data ?? []).map((item) => item.driver.id));
  const shown = (trip.confirmations ?? []).filter(
    ({ driver, waiting, confirmed }) => (waiting || confirmed) && !mine.has(driver.id),
  );
  if (!shown.length) return null;
  return (
    <section className="card" aria-labelledby="confirmations">
      <h2 id="confirmations">Driver confirmations</h2>
      <ul className="plain">
        {shown.map((one) => (
          <li key={one.driver.id}>
            <Standing trip={trip} one={one} now={now} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Standing({ trip, one, now }: { trip: Trip; one: Confirmation; now: number }) {
  const { driver, onTrip, waiting, confirmed } = one;
  // Nothing waits any more once a trip is over, whether or not its driver ever confirmed the last change.
  const missed = !isOpen(trip) && confirmed && confirmed.version < (trip.planVersion ?? 0);
  if (!waiting)
    return (
      <span>
        {driver.name}{" "}
        <span className="muted">
          {missed && "last "}confirmed {confirmed && <Recorded at={confirmed.at} now={now} />}
          {missed && ", before the trip's last change"}
          {confirmed?.via === "office" && ", entered by the office"}
          {confirmed?.via === "tablet" && ", on the truck tablet"}
        </span>
      </span>
    );
  return (
    <>
      <div className="split">
        <span>
          <strong className="say tone-watch">
            {driver.name} hasn't confirmed {UNCONFIRMED[waiting.what]}
          </strong>{" "}
          <span className="muted">{ago(waiting.since, now)}</span>
        </span>
        {/* Those on the trip can be called from the top of its page. */}
        <ConfirmActions tripId={trip.id} driver={driver} call={!onTrip} />
      </div>
      <Lines changes={waiting.changes} trip={trip} now={now} />
    </>
  );
}

type Driver = Confirmation["driver"];

/** Calling a driver about a change, and saying that they know. */
export function ConfirmActions(props: { tripId: string; driver: Driver; call?: boolean }) {
  const { tripId, driver, call = true } = props;
  const may = useCan()("trips.confirmFor");
  // Whoever may not read stops isn't told what changed, or who knows of it.
  const told = useHolds()("stops:read");
  const [phone] = useDrivers({ drivers: call ? [driver] : [] }).map((one) => one.phone);
  return (
    <div className="actions">
      {phone && (
        <a className="button quiet" href={dial(phone)}>
          <Icon name="phone" size={18} /> Call {driver.name.split(" ")[0]}
        </a>
      )}
      {may && told && (
        <Opens
          about={driver.name}
          sheet={(close) => <ConfirmFor tripId={tripId} driver={driver} close={close} />}
        >
          Mark confirmed
        </Opens>
      )}
    </div>
  );
}

function ConfirmFor({ tripId, driver, close }: { tripId: string; driver: Driver; close: () => void }) {
  const query = useTrip(tripId, true);
  const read = query.isPlaceholderData || !query.isFetchedAfterMount ? undefined : query.data;
  return (
    <ReadingSheet query={{ ...query, data: read }} what="Changes" close={close}>
      {read && <ConfirmShown read={read} driver={driver} close={close} />}
    </ReadingSheet>
  );
}

function ConfirmShown({ read, driver, close }: { read: Trip; driver: Driver; close: () => void }) {
  const { client } = useInstall().session;
  const now = useNow();
  // What is said to be known is what was on the screen, whatever changes meanwhile.
  const [trip] = useState(read);
  const waiting = trip.confirmations?.find((one) => one.driver.id === driver.id)?.waiting;
  const save = useChange(trip.id, (version: number, idempotencyKey) =>
    client.trips.confirmFor(trip.id, driver.id, { version }, { idempotencyKey }),
  );
  const version = trip.planVersion;
  return (
    <Sheet
      title={`Mark ${driver.name} confirmed`}
      submit="Mark confirmed"
      busy={save.isPending}
      waiting={!waiting || version === null}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        version !== null &&
        save.mutate(version, {
          onSuccess: () => {
            close();
            say(`${driver.name} marked confirmed on ${trip.tripNumber}.`);
          },
        })
      }
    >
      {waiting ? (
        <>
          <p className="muted">{trip.tripNumber}. For a driver you told yourself.</p>
          {waiting.what === "changed" ? (
            <Lines changes={waiting.changes} trip={trip} now={now} />
          ) : (
            <p>
              {waiting.what === "reassigned"
                ? "Taken off the trip."
                : `The trip was ${ENDED[waiting.what][0]}.`}
            </p>
          )}
        </>
      ) : (
        <p>Already confirmed.</p>
      )}
    </Sheet>
  );
}
