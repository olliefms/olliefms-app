import type { Body } from "@olliefms/sdk";
import { useState } from "react";
import { Link } from "react-router";
import { useInstall, useOnline } from "../app.js";
import { useFleetClock, useNamedWork, useNames } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { clock, dayFull } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { Fact } from "../ui/Facts.js";
import { Glyph } from "../ui/Glyph.js";
import { byName, type Choice, Pick } from "../ui/Pick.js";
import { say } from "../ui/Said.js";
import { Refusal, Sheet } from "../ui/Sheet.js";
import { findHolders, holderOf } from "../ui/units.js";
import { FLAGS, plazaSays, readBy, type Toll, tagKey } from "./model.js";
import { useAccounts, useTags, useTollSave } from "./queries.js";

type Patch = Body<"tolls.updateCharge">;
function useUpdate() {
  const { client } = useInstall().session;
  return useTollSave(({ id, body }: { id: string; body: Patch }, idempotencyKey) =>
    client.tolls.updateCharge(id, body, { idempotencyKey }),
  );
}

/** Says that a toll is right, in one press. */
export function Settle({ toll, words, done }: { toll: Toll; words: string; done: string }) {
  const online = useOnline();
  const save = useUpdate();
  return (
    <button
      type="button"
      className="button quiet"
      disabled={!online || save.isPending}
      onClick={() =>
        save.mutate(
          { id: toll.id, body: { review: "ok" } },
          { onSuccess: () => say(done), onError: (e) => say(e.message, true) },
        )
      }
    >
      <Glyph>{words}</Glyph>
      <span className="hidden">{` ${plazaSays(toll)}, ${money(toll.amount)}`}</span>
    </button>
  );
}

export function DisputeSheet({ toll, close }: { toll: Toll; close: () => void }) {
  const save = useUpdate();
  const boxes = useBoxes({ note: toll.reviewNote ?? "" });
  return (
    <Sheet
      title={`Dispute ${plazaSays(toll)}, ${money(toll.amount)}`}
      submit="Mark disputed"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          { id: toll.id, body: { review: "disputed", reviewNote: boxes.typed("note") || null } },
          {
            onSuccess: () => {
              say("Marked disputed.");
              close();
            },
          },
        )
      }
    >
      <p className="muted">It stays out of expenses until settled. Contact the toll company yourself.</p>
      {boxes.line("note", "Note", { most: 1000 })}
    </Sheet>
  );
}

function About({ toll }: { toll: Toll }) {
  const { zone: fleet, today } = useFleetClock();
  const accounts = useAccounts().data;
  const zone = accounts?.find(({ id }) => id === toll.accountId)?.timezone ?? fleet;
  const { flags = [] } = toll;
  return (
    <>
      {flags.length > 0 && !toll.review && (
        <ul className="old plain">
          {flags.map((flag) => (
            <li key={flag}>{FLAGS[flag].about}</li>
          ))}
        </ul>
      )}
      <dl className="facts">
        <Fact name="Date">
          {dayFull(toll.occurredOn, today)}
          {toll.occurredAt && `, ${clock(toll.occurredAt, zone)}`}
        </Fact>
        <Fact name="Agency">{toll.agency}</Fact>
        <Fact name="Billed to">{readBy(toll)}</Fact>
        <Fact name="Lane">{toll.lane}</Fact>
        <Fact name="Class">{toll.vehicleClass}</Fact>
        <Fact name="Posted">{toll.postedOn && dayFull(toll.postedOn, today)}</Fact>
        <Fact name="Transaction">{toll.reference}</Fact>
        <Fact name="Account">
          {accounts && accounts.length > 1 && accounts.find(({ id }) => id === toll.accountId)?.name}
        </Fact>
      </dl>
    </>
  );
}

/** One toll: what the toll company said of it, and whose it is. */
export function TollSheet({ toll, close }: { toll: Toll; close: () => void }) {
  const may = useCan();
  const title = `${plazaSays(toll)}, ${money(toll.amount)}`;
  if (!may("tolls.updateCharge") || toll.expenseId)
    return (
      <Refusal title={title} close={close}>
        <About toll={toll} />
        {toll.expenseId && (
          <p className="muted">
            Part of <Link to={`/expenses/${toll.expenseId}`}>an expense</Link>.
            {may("tolls.updateCharge") &&
              (toll.attached
                ? " Take its tolls off to change this one."
                : " Delete or void that expense to change this toll.")}
          </p>
        )}
      </Refusal>
    );
  return <Edit toll={toll} title={title} close={close} />;
}

function Edit({ toll, title, close }: { toll: Toll; title: string; close: () => void }) {
  const { client } = useInstall().session;
  const may = useCan();
  const names = useNames();
  const { trip: known } = useNamedWork({ tripId: toll.tripId });
  const id = toll.truckId ?? toll.trailerId;
  const was = id
    ? { id: `${toll.truckId ? "truck" : "trailer"}:${id}`, label: names.get(id) ?? "Current" }
    : undefined;
  const [unit, setUnit] = useState<Choice | undefined>(was);
  const named = (one: string | null, label: string | undefined) =>
    one ? { id: one, label: label ?? "Current" } : undefined;
  const driven = named(toll.driverId, toll.driverId ? names.get(toll.driverId) : undefined);
  const [driver, setDriver] = useState<Choice | undefined>(driven);
  const [trip, setTrip] = useState<Choice | null>();
  const chosenTrip = trip === undefined ? named(toll.tripId, known?.tripNumber) : (trip ?? undefined);
  const [touched, setTouched] = useState({ driver: false, trip: false });
  const boxes = useBoxes({ review: toll.review ?? "", note: toll.reviewNote ?? "" });
  const other = unit?.id !== was?.id;

  // A transponder nobody has entered yet: named once, all its tolls find their truck.
  const number = toll.tagNumber ?? "";
  const tags = useTags({ accountId: toll.accountId }, !!number && !was && may("tolls.createTag"));
  const strange = !!number && !!tags.data && !tags.data.some((tag) => tagKey(tag.number) === tagKey(number));
  const [keep, setKeep] = useState(true);

  const save = useTollSave(
    async ({ body, tag }: { body: Patch; tag: Body<"tolls.createTag"> | undefined }, key) => {
      if (tag) await client.tolls.createTag(tag, { idempotencyKey: `${key}-tag` });
      if (Object.keys(body).length) await client.tolls.updateCharge(toll.id, body, { idempotencyKey: key });
    },
  );
  const submit = () => {
    const held = unit && holderOf(unit);
    const tag =
      held && other && strange && keep
        ? {
            accountId: toll.accountId,
            number,
            vehicles: [held.kind === "truck" ? { truckId: held.id } : { trailerId: held.id }],
          }
        : undefined;
    const named = touched.driver || touched.trip;
    const vehicle = {
      truckId: held?.kind === "truck" ? held.id : null,
      trailerId: held?.kind === "trailer" ? held.id : null,
    };
    const body: Patch = {
      // Whatever somebody said of this one before gives way to the transponder too.
      ...(tag && !named ? { rematch: true as const } : other ? vehicle : {}),
      ...(touched.driver ? { driverId: driver?.id ?? null } : {}),
      ...(touched.trip ? { tripId: chosenTrip?.id ?? null } : {}),
      ...(boxes.changed("review")
        ? { review: (boxes.typed("review") || null) as "ok" | "disputed" | null }
        : {}),
      ...(boxes.changed("note") ? { reviewNote: boxes.typed("note") || null } : {}),
    };
    if (!tag && !Object.keys(body).length) return close();
    save.mutate(
      { body, tag },
      {
        onSuccess: () => {
          say(tag ? `Transponder ${number} saved. Its tolls are matched.` : "Saved.");
          close();
        },
      },
    );
  };
  return (
    <Sheet
      title={title}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={submit}
    >
      <About toll={toll} />
      <Pick
        label="Truck or trailer"
        of="toll-unit"
        optional
        value={byName(unit, was)}
        onChange={(choice) => {
          setUnit(choice);
          // Another vehicle brings its own driver and trip.
          if (!touched.driver) setDriver(undefined);
          if (!touched.trip) setTrip(null);
        }}
        find={findHolders(client, ["truck", "trailer"])}
      />
      {strange && unit && (
        <div className="ticks">
          <label>
            <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
            Transponder {number} belongs to {unit.label}
          </label>
        </div>
      )}
      <div className="pair">
        {may("drivers.list") && (
          <Pick
            label="Driver"
            of="toll-driver"
            optional
            placeholder={other ? "From the truck" : undefined}
            value={byName(driver, driven)}
            onChange={(choice) => {
              setDriver(choice);
              setTouched((all) => ({ ...all, driver: true }));
            }}
            find={async (q, signal) =>
              (await findHolders(client, ["driver"])(q, signal)).map((one) => ({
                ...one,
                id: holderOf(one).id,
              }))
            }
          />
        )}
        {may("trips.list") && (
          <Pick
            label="Trip"
            of="toll-trip"
            optional
            placeholder={other ? "From the truck" : undefined}
            value={chosenTrip}
            onChange={(choice) => {
              setTrip(choice ?? null);
              setTouched((all) => ({ ...all, trip: true }));
            }}
            find={async (q, signal) =>
              (
                await client.trips.list({ limit: 10, order: "newest", ...(q ? { q } : {}) }, { signal })
              ).items.map(({ id, tripNumber, drivers }) => ({
                id,
                label: tripNumber,
                more: drivers.map(({ name }) => name).join(" and "),
              }))
            }
          />
        )}
      </div>
      <div className="pair">
        {boxes.choice("review", "Review", { "": "Not reviewed", ok: "Approved", disputed: "Disputed" })}
        {boxes.line("note", "Note", { most: 1000 })}
      </div>
    </Sheet>
  );
}
