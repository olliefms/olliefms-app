import { useState } from "react";
import { Link } from "react-router";
import { useInstall, useOnline } from "../app.js";
import { openedOn } from "../save.js";
import { dayOf } from "../time.js";
import { useCan, useMakesTrips, useTrucks } from "../trips/queries.js";
import { findPlaces } from "../ui/AddPlace.js";
import { Glyph } from "../ui/Glyph.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { useSheets } from "../ui/Sheets.js";
import { useAllDrivers, useTrailers } from "../ui/units.js";
import { useFleets } from "./groups.js";
import {
  byNumber,
  type Driver,
  fleetPath,
  type Kind,
  nameOf,
  type Thing,
  type Trailer,
  type Truck,
  trailerSays,
  works,
} from "./model.js";
import { mayWrite, useFleetSave } from "./queries.js";

// The server keeps who is seated, not who drives first: that is said on each trip.
const CREW = ["Driver", "Other driver"];
const SPOTS = ["Trailer", "Second trailer", "Third trailer"];

const same = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);
const sameCrew = (a: string[], b: string[]) => same([...a].sort(), [...b].sort());

/** When something entered late took effect. The server takes up to a week back. */
function Since({ value, set }: { value: string; set: (value: string) => void }) {
  return (
    <label className="field">
      Effective (default: now)
      <input type="datetime-local" value={value} onChange={(e) => set(e.target.value)} />
    </label>
  );
}
const effective = (since: string) => (since ? { effectiveAt: new Date(since).toISOString() } : {});

/** Who sits in a truck now. */
function Seat({ truck: given, close }: { truck: Truck; close: () => void }) {
  const [truck] = useState(given);
  const { client } = useInstall().session;
  const drivers = useAllDrivers();
  const trucks = useTrucks();
  const [ids, setIds] = useState(truck.driverIds);
  const [since, setSince] = useState("");
  const [guard] = useState(() => openedOn("truck"));
  const save = useFleetSave(async (body: { driverIds: string[]; effectiveAt?: string }, idempotencyKey) => {
    await guard(
      idempotencyKey,
      async () => !sameCrew((await client.trucks.get(truck.id)).driverIds, truck.driverIds),
    );
    return client.trucks.setRoster(truck.id, body, { idempotencyKey });
  });
  const today = dayOf(Date.now());
  const seated = new Map(trucks.data?.map(({ id, unitNumber }) => [id, unitNumber]));
  const chosen = ids.filter(Boolean);
  const list = (drivers.data ?? [])
    .filter((driver) => works(driver, today) || truck.driverIds.includes(driver.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <ReadingSheet query={drivers} what="Drivers" close={close}>
      <Sheet
        title={`Drivers of truck ${truck.unitNumber}`}
        submit="Save"
        busy={save.isPending}
        problem={save.error?.message}
        close={close}
        onSubmit={() => {
          if (sameCrew(chosen, truck.driverIds)) return close();
          save.mutate(
            { driverIds: chosen, ...effective(since) },
            {
              onSuccess: () => {
                const names = chosen.map((id) => list.find((driver) => driver.id === id)?.name);
                say(
                  names.length
                    ? `${names.join(" and ")} ${names.length > 1 ? "are" : "is"} assigned to truck ${truck.unitNumber}.`
                    : `Truck ${truck.unitNumber} unassigned.`,
                );
                close();
              },
            },
          );
        }}
      >
        {CREW.map((label, i) =>
          i > 0 && !ids[i - 1] ? null : (
            <label key={label} className="field">
              {label}
              <select
                value={ids[i] ?? ""}
                onChange={(e) =>
                  // With no first driver the second is the first.
                  setIds(CREW.map((_, n) => (n === i ? e.target.value : (ids[n] ?? ""))).filter(Boolean))
                }
              >
                <option value="">{i ? "None (solo)" : "None"}</option>
                {list
                  .filter(({ id }) => id === ids[i] || !ids.includes(id))
                  .map((driver) => (
                    <option key={driver.id} value={driver.id}>
                      {driver.name}
                      {driver.truckId &&
                        driver.truckId !== truck.id &&
                        `, now in truck ${seated.get(driver.truckId) ?? "another"}`}
                    </option>
                  ))}
              </select>
            </label>
          ),
        )}
        <p className="muted">Drivers are moved from their current truck.</p>
        <Since value={since} set={setSince} />
      </Sheet>
    </ReadingSheet>
  );
}

/** Puts a driver in a truck, alone or beside who is there. */
function PutInTruck({ driver, close }: { driver: Driver; close: () => void }) {
  const { client } = useInstall().session;
  const trucks = useTrucks();
  const drivers = useAllDrivers();
  const [truckId, setTruckId] = useState("");
  const [team, setTeam] = useState(false);
  const [since, setSince] = useState("");
  const names = new Map(drivers.data?.map(({ id, name }) => [id, name]));
  const crew = (truck: Truck) => truck.driverIds.map((id) => names.get(id) ?? "a driver").join(" and ");
  const list = (trucks.data ?? []).filter(({ id }) => id !== driver.truckId).sort(byNumber);
  // As it was when it was chosen: who is there is what the choice was made on.
  const [truck, setTruck] = useState<Truck>();
  const [guard] = useState(() => openedOn("truck"));
  const save = useFleetSave(
    async (body: { id: string; driverIds: string[]; effectiveAt?: string }, idempotencyKey) => {
      const { id, ...roster } = body;
      await guard(
        idempotencyKey,
        async () => !sameCrew((await client.trucks.get(id)).driverIds, truck?.driverIds ?? []),
      );
      return client.trucks.setRoster(id, roster, { idempotencyKey });
    },
  );
  return (
    <ReadingSheet query={trucks} what="Trucks" close={close}>
      <Sheet
        title={`Assign truck: ${driver.name}`}
        submit="Save"
        busy={save.isPending}
        problem={save.error?.message}
        close={close}
        onSubmit={() =>
          truck &&
          save.mutate(
            {
              id: truck.id,
              driverIds: team ? [...truck.driverIds, driver.id] : [driver.id],
              ...effective(since),
            },
            {
              onSuccess: () => {
                say(`${driver.name} assigned to truck ${truck.unitNumber}.`);
                close();
              },
            },
          )
        }
      >
        <label className="field">
          Truck
          <select
            required
            value={truckId}
            onChange={(e) => {
              const picked = list.find(({ id }) => id === e.target.value);
              setTruckId(e.target.value);
              setTruck(picked);
              setTeam(false);
            }}
          >
            <option value="">Choose one</option>
            {list.map((t) => (
              <option key={t.id} value={t.id}>
                {t.unitNumber}
                {t.driverIds.length ? `, with ${crew(t)}` : ", empty"}
                {t.outOfService && ", out of service"}
              </option>
            ))}
          </select>
        </label>
        {truck?.driverIds.length === 1 && (
          <label className="field">
            Current driver: {crew(truck)}
            <select value={team ? "team" : ""} onChange={(e) => setTeam(!!e.target.value)}>
              <option value="">Remove from truck</option>
              <option value="team">Keep as team driver</option>
            </select>
          </label>
        )}
        {truck && truck.driverIds.length > 1 && <p className="old">{crew(truck)} leave the truck.</p>}
        <Since value={since} set={setSince} />
      </Sheet>
    </ReadingSheet>
  );
}

/** What a truck pulls now, front to back. */
function Hook({ truck: given, close }: { truck: Truck; close: () => void }) {
  const [truck] = useState(given);
  const { client } = useInstall().session;
  const may = useCan();
  const trailers = useTrailers();
  const trucks = useTrucks();
  const [ids, setIds] = useState(truck.trailerIds);
  const [where, setWhere] = useState<Choice>();
  const [since, setSince] = useState("");
  const [guard] = useState(() => openedOn("truck"));
  const save = useFleetSave(
    async (body: { trailerIds: string[]; effectiveAt?: string; dropFacilityId?: string }, idempotencyKey) => {
      await guard(
        idempotencyKey,
        async () => !same((await client.trucks.get(truck.id)).trailerIds, truck.trailerIds),
      );
      return client.trucks.setTrailers(truck.id, body, { idempotencyKey });
    },
  );
  const list = [...(trailers.data ?? [])].sort(byNumber);
  const hooked = new Map(trucks.data?.map(({ id, unitNumber }) => [id, unitNumber]));
  const drops = truck.trailerIds.some((id) => !ids.includes(id));
  return (
    <ReadingSheet query={trailers} what="Trailers" close={close}>
      <Sheet
        title={`Trailers of truck ${truck.unitNumber}`}
        submit="Save"
        busy={save.isPending}
        problem={save.error?.message}
        close={close}
        onSubmit={() => {
          if (same(ids, truck.trailerIds)) return close();
          save.mutate(
            {
              trailerIds: ids,
              ...(drops && where ? { dropFacilityId: where.id } : {}),
              ...effective(since),
            },
            {
              onSuccess: () => {
                const numbers = ids.map((id) => list.find((trailer) => trailer.id === id)?.unitNumber);
                say(
                  `Truck ${truck.unitNumber} pulls ${numbers.length ? `trailer ${numbers.join(" and ")}` : "no trailer"}.`,
                );
                close();
              },
            },
          );
        }}
      >
        {SPOTS.map((label, i) =>
          i > 0 && !ids[i - 1] ? null : (
            <label key={label} className="field">
              {label}
              <select
                value={ids[i] ?? ""}
                onChange={(e) =>
                  setIds(SPOTS.map((_, n) => (n === i ? e.target.value : (ids[n] ?? ""))).filter(Boolean))
                }
              >
                <option value="">None</option>
                {list
                  .filter(({ id }) => id === ids[i] || !ids.includes(id))
                  .map((trailer) => (
                    <option key={trailer.id} value={trailer.id}>
                      {trailer.unitNumber}, {trailerSays(trailer)}
                      {trailer.truckId &&
                        trailer.truckId !== truck.id &&
                        `, now with truck ${hooked.get(trailer.truckId) ?? "another"}`}
                      {trailer.outOfService && ", out of service"}
                    </option>
                  ))}
              </select>
            </label>
          ),
        )}
        {drops && may("facilities.list") && (
          <Pick
            label="Drop location"
            of="facilities"
            optional
            value={where}
            onChange={setWhere}
            find={findPlaces(client)}
          />
        )}
        <Since value={since} set={setSince} />
      </Sheet>
    </ReadingSheet>
  );
}

function OutOfService(props: { kind: "truck" | "trailer"; unit: Truck | Trailer; close: () => void }) {
  const { kind, unit, close } = props;
  const { client } = useInstall().session;
  const [reason, setReason] = useState("");
  const save = useFleetSave((why: string, idempotencyKey): Promise<Thing> => {
    const body = { outOfService: true, ...(why ? { outOfServiceReason: why } : {}) };
    return client[`${kind}s`].update(unit.id, body, { idempotencyKey });
  });
  return (
    <Sheet
      title={`Take ${nameOf(kind, unit).toLowerCase()} out of service?`}
      submit="Take out of service"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(reason.trim(), {
          onSuccess: () => {
            say(`${nameOf(kind, unit)} is out of service.`);
            close();
          },
        })
      }
    >
      <p className="muted">Blocks dispatch until returned to service.</p>
      <label className="field">
        Reason
        <input required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
    </Sheet>
  );
}

function Archive({ kind, thing, close }: { kind: Kind; thing: Thing; close: () => void }) {
  const { client } = useInstall().session;
  const save = useFleetSave(
    (_: null, idempotencyKey): Promise<Thing> =>
      client[`${kind}s`].update(thing.id, { archived: true }, { idempotencyKey }),
  );
  const name = nameOf(kind, thing);
  return (
    <Sheet
      title={`Archive ${name}?`}
      submit="Archive"
      dismiss="Cancel"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(null, {
          onSuccess: () => {
            say(`${name} archived.`);
            close();
          },
        })
      }
    >
      <p>{name} can't be assigned to trips. You can restore it later.</p>
    </Sheet>
  );
}

function SignsIn({ driver, close }: { driver: Driver; close: () => void }) {
  const { client } = useInstall().session;
  const [user, setUser] = useState<Choice>();
  const save = useFleetSave((principalId: string, idempotencyKey) =>
    client.drivers.update(driver.id, { principalId }, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`${driver.name}'s sign-in`}
      submit="Link"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        user &&
        save.mutate(user.id, {
          onSuccess: () => {
            say(`${driver.name} linked to ${user.label}.`);
            close();
          },
        })
      }
    >
      <p className="muted">The user can see this driver's trips, documents and pay.</p>
      <Pick
        label="Username"
        of="users"
        value={user}
        onChange={setUser}
        find={async (q, signal) => {
          // The server finds only a whole user name, so all are read and looked through here.
          const words = q.toLowerCase();
          const found: Choice[] = [];
          for await (const user of client.idp.users.listAll({ status: "active", limit: 200 }, { signal })) {
            const { principalId, username, displayName } = user;
            if (!principalId || !`${username} ${displayName}`.toLowerCase().includes(words)) continue;
            found.push({ id: principalId, label: username ?? displayName, more: displayName });
            if (found.length === 20) break;
          }
          return found;
        }}
      />
    </Sheet>
  );
}

function Unlink({ driver, close }: { driver: Driver; close: () => void }) {
  const { client } = useInstall().session;
  const save = useFleetSave((_: null, idempotencyKey) =>
    client.drivers.update(driver.id, { principalId: null }, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Unlink ${driver.name}'s user account?`}
      submit="Unlink"
      dismiss="Cancel"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(null, {
          onSuccess: () => {
            say(`${driver.name}'s user account unlinked.`);
            close();
          },
        })
      }
    >
      <p>The user no longer sees this driver's trips, documents and pay.</p>
    </Sheet>
  );
}

/** One quick thing to do about a truck, trailer or driver, for a row in a list. */
export function QuickAction(props: { kind: Kind; thing: Thing; does: "seat" | "back" | "checked" }) {
  const { kind, thing, does } = props;
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const show = useSheets();
  const patch = useFleetSave(
    (body: object, idempotencyKey): Promise<Thing> =>
      kind === "trailer"
        ? client.trailers.update(thing.id, body, { idempotencyKey })
        : client.trucks.update(thing.id, body, { idempotencyKey }),
  );
  if (does === "seat" ? !(may("trucks.setRoster") && may("drivers.list")) : !may(mayWrite[kind])) return null;
  const act = () => {
    if (does === "seat")
      show((close) =>
        kind === "driver" ? (
          <PutInTruck driver={thing as Driver} close={close} />
        ) : (
          <Seat truck={thing as Truck} close={close} />
        ),
      );
    else
      patch.mutate(does === "back" ? { outOfService: false } : { needsReview: false }, {
        onSuccess: () =>
          say(`${nameOf(kind, thing)} is ${does === "back" ? "back in service" : "confirmed"}.`),
      });
  };
  const words = {
    seat: kind === "driver" ? "Assign truck" : "Choose a driver",
    back: "Back in service",
    checked: "Confirm",
  }[does];
  return (
    <>
      <button
        type="button"
        className="button quiet"
        aria-label={`${words}, ${nameOf(kind, thing)}`}
        disabled={!online || patch.isPending}
        onClick={act}
      >
        <Glyph>{words}</Glyph>
      </button>
      {patch.error && (
        <p className="problem" role="alert">
          {patch.error.message}
        </p>
      )}
    </>
  );
}

/** What this person can do about a truck, trailer or driver, on its own page. */
export function FleetActions({ kind, thing }: { kind: Kind; thing: Thing }) {
  const makes = useMakesTrips();
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const show = useSheets();
  const patch = useFleetSave(
    (body: object, idempotencyKey): Promise<Thing> =>
      client[`${kind}s`].update(thing.id, body, { idempotencyKey }),
  );
  const change = may(mayWrite[kind]);
  const seats = may("trucks.setRoster") && may("drivers.list") && may("trucks.list");
  const fleets = useFleets();
  const gone = !!fleets.data?.find(({ id }) => id === thing.fleetId)?.archived;
  // Whether its fleet is archived has to be known before it is restored into it.
  const unsure = !!thing.archived && !!thing.fleetId && fleets.isLoading;
  // The button pressed goes with what it was for, so what came of it is said, and has the keyboard.
  const tell = (body: object, what: string) =>
    patch.mutate(body, { onSuccess: () => say(`${nameOf(kind, thing)} ${what}.`) });
  const button = (words: string, act: () => void, quiet = true) => (
    <button
      type="button"
      className={`button${quiet ? " quiet" : ""}`}
      disabled={!online || patch.isPending || unsure}
      onClick={act}
    >
      <Glyph>{words}</Glyph>
    </button>
  );
  const sheet = (words: string, make: Parameters<typeof show>[0]) => button(words, () => show(make));
  if (thing.archived)
    return (
      <div className="actions">
        {change &&
          button(
            "Restore",
            // The server takes nobody back into an archived fleet.
            () =>
              gone
                ? tell({ archived: false, fleetId: null }, "restored, without its archived fleet")
                : tell({ archived: false }, "restored"),
            false,
          )}
        <Problem error={patch.error} />
      </div>
    );
  return (
    <>
      <div className="actions">
        {kind === "truck" && makes && (
          <Link className="button" to={`/trips/new?truck=${thing.id}`}>
            <Glyph>New trip</Glyph>
          </Link>
        )}
        {kind === "truck" &&
          seats &&
          sheet("Change drivers", (close) => <Seat truck={thing as Truck} close={close} />)}
        {kind === "truck" &&
          may("trucks.setTrailers") &&
          sheet("Change trailers", (close) => <Hook truck={thing as Truck} close={close} />)}
        {kind === "driver" &&
          seats &&
          works(thing as Driver, dayOf(Date.now())) &&
          sheet((thing as Driver).truckId ? "Change truck" : "Assign truck", (close) => (
            <PutInTruck driver={thing as Driver} close={close} />
          ))}
        {change && (
          <Link className="button quiet" to={`${fleetPath(kind, thing.id)}/edit`}>
            <Glyph>Edit</Glyph>
          </Link>
        )}
        {change &&
          "outOfService" in thing &&
          (thing.outOfService
            ? button("Back in service", () => tell({ outOfService: false }, "is back in service"))
            : sheet("Take out of service", (close) => (
                <OutOfService kind={kind as "truck" | "trailer"} unit={thing} close={close} />
              )))}
        {change &&
          "needsReview" in thing &&
          thing.needsReview &&
          button("Confirm", () => tell({ needsReview: false }, "confirmed"), false)}
        {change &&
          kind === "driver" &&
          // Only for somebody who could link it again.
          may("idp.users.list") &&
          ((thing as Driver).principalId
            ? sheet("Unlink user account", (close) => <Unlink driver={thing as Driver} close={close} />)
            : sheet("Link user account", (close) => <SignsIn driver={thing as Driver} close={close} />))}
        {change && sheet("Archive", (close) => <Archive kind={kind} thing={thing} close={close} />)}
      </div>
      <Problem error={patch.error} />
    </>
  );
}
const Problem = ({ error }: { error: Error | null }) =>
  error && (
    <p className="problem" role="alert">
      {error.message}
    </p>
  );
