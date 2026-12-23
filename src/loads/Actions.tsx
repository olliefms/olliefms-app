import type { Body } from "@olliefms/sdk";
import { useState } from "react";
import { Link } from "react-router";
import { useInstall, useOnline } from "../app.js";
import type { Item } from "../attention/attention.js";
import { HOUR } from "../time.js";
import {
  useCan,
  useHolds,
  useNow,
  useOpenTrips,
  usePlaces,
  usePositions,
  useTrucks,
} from "../trips/queries.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { useSheets } from "../ui/Sheets.js";
import { useAllDrivers } from "../ui/units.js";
import {
  candidateSays,
  candidates,
  driverOf,
  driverSays,
  endsBefore,
  type Load,
  loadRoute,
  PAPERS,
  phaseOf,
  waiting,
} from "./model.js";
import { useLoad, useLoadSave } from "./queries.js";

type TripBody = Body<"trips.create">;
type PaperType = keyof typeof PAPERS;

/** The nearest trucks shown before the rest are asked for. */
const FIRST = 5;
const MOST_PLACES = 200;

/** Puts what no trip works yet of a load on a new trip. */
function PlanTrip({ load, close }: { load: Load; close: () => void }) {
  const { client } = useInstall().session;
  const now = useNow();
  const may = useCan();
  const trucks = useTrucks();
  const trips = useOpenTrips();
  const positions = usePositions();
  const [truckId, setTruckId] = useState("");
  const [driverId, setDriverId] = useState("");
  // A driver that came with the truck goes with it too. One picked by hand stays.
  const [picked, setPicked] = useState(false);
  const [all, setAll] = useState(false);
  // What it was opened about: others may put the load on a trip meanwhile, and the server says so.
  const [stops] = useState(() => waiting(load));
  const drivers = useAllDrivers();
  const from = Date.parse(stops[0]?.appointmentStart ?? "") || now;
  const end = stops.at(-1);
  const to = Math.max(from + HOUR, Date.parse(end?.appointmentEnd ?? end?.appointmentStart ?? "") || 0);
  const usable = (trucks.data ?? []).filter((truck) => !truck.outOfService);
  const planned = trips.data?.trips ?? [];
  const pickup = stops[0]?.facility.id;
  // Each place is a read of its own. A truck whose place isn't read is said to be of unknown distance.
  const places = usePlaces(
    pickup ? [pickup, ...endsBefore({ from, to }, usable, planned, now).slice(0, MOST_PLACES)] : [],
  );
  const ranked = candidates(
    { from, to, at: places.get(pickup ?? "") },
    usable,
    planned,
    new Map(
      (positions.data ?? []).flatMap(({ truck, position }) => (position ? [[truck.id, position]] : [])),
    ),
    places,
    now,
  );
  const names = new Map(drivers.data?.map((driver) => [driver.id, driver.name]));
  const seated = (ids: string[]) => ids.map((id) => names.get(id) ?? "a driver").join(" and ");
  const chosen = ranked.find(({ truck }) => truck.id === truckId)?.truck;
  const save = useLoadSave((body: TripBody, idempotencyKey) => client.trips.create(body, { idempotencyKey }));
  const choose = (id: string, lately: { id: string }[] = []) => {
    setTruckId(id);
    if (picked) return;
    const [last, ...others] = lately.filter((driver) => names.has(driver.id));
    setDriverId(last && !others.length ? last.id : "");
  };
  const whole = stops.length === load.stops?.length;
  return (
    <Sheet
      title={`Plan trip: ${load.loadNumber}`}
      submit="Create trip"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            stops: stops.map((stop) => ({ loadStopId: stop.id })),
            ...(truckId ? { truckId } : {}),
            ...(driverId ? { driverId } : {}),
            ...(whole && load.miles ? { loadedMiles: load.miles } : {}),
          },
          {
            onSuccess: (trip) => {
              const with_ = [
                trip.truck && `truck ${trip.truck.unitNumber}`,
                ...trip.drivers.map((driver) => driver.name),
              ].filter(Boolean);
              say(
                `${trip.tripNumber} created${with_.length ? `, with ${with_.join(" and ")}` : ", no truck"}.`,
              );
              close();
            },
          },
        )
      }
    >
      <p className="muted">
        {loadRoute(load)}
        {!whole && `, unassigned ${stops.length === 1 ? "stop" : `${stops.length} stops`} only`}.
      </p>
      {may("trucks.list") && (
        <Reading query={trucks} what="Trucks">
          <fieldset className="choose">
            <legend>Truck</legend>
            <label>
              <input type="radio" name="truck" checked={!truckId} onChange={() => choose("")} />
              <span>Unassigned</span>
            </label>
            {(all ? ranked : ranked.slice(0, FIRST)).map((c) => (
              <label key={c.truck.id}>
                <input
                  type="radio"
                  name="truck"
                  checked={truckId === c.truck.id}
                  onChange={() => choose(c.truck.id, c.truck.driverIds.length ? [] : driverOf(c)?.drivers)}
                />
                <span>
                  <strong>{c.truck.unitNumber}</strong>
                  {", "}
                  {c.truck.driverIds.length ? seated(c.truck.driverIds) : driverSays(c)}
                  <span className={c.fits ? "muted" : "say tone-watch"}>
                    {trips.data ? candidateSays(c, from, now) : ""}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          {!all && ranked.length > FIRST && (
            <button type="button" className="button quiet" onClick={() => setAll(true)}>
              Show {ranked.length - FIRST} more
            </button>
          )}
        </Reading>
      )}
      {drivers.data && (
        <label className="field">
          Driver
          <select
            value={driverId}
            onChange={(e) => {
              setDriverId(e.target.value);
              setPicked(!!e.target.value);
            }}
          >
            <option value="">
              {chosen?.driverIds.length ? `${seated(chosen.driverIds)}, from the truck` : "Unassigned"}
            </option>
            {[...drivers.data]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((driver) => (
                <option key={driver.id} value={driver.id}>
                  {driver.name}
                </option>
              ))}
          </select>
        </label>
      )}
    </Sheet>
  );
}

function AddPaper(props: { id: string; number: string; type?: PaperType | undefined; close: () => void }) {
  const { client } = useInstall().session;
  const [type, setType] = useState<PaperType>(props.type ?? "rate_confirmation");
  const [files, setFiles] = useState<File[]>([]);
  // The key goes by what can be compared: a file by itself says nothing.
  const save = useLoadSave((_: string, idempotencyKey) =>
    client.documents.create(
      { metadata: { type, links: [{ kind: "load", id: props.id }] }, pages: files },
      { idempotencyKey },
    ),
  );
  return (
    <Sheet
      title={`Add document: ${props.number}`}
      submit="Add"
      busy={save.isPending}
      problem={save.error?.message}
      close={props.close}
      onSubmit={() =>
        save.mutate([type, ...files.map((f) => `${f.name} ${f.size} ${f.lastModified}`)].join("\n"), {
          onSuccess: () => {
            say(`${PAPERS[type]} added to ${props.number}.`);
            props.close();
          },
        })
      }
    >
      <label className="field">
        Document type
        <select value={type} onChange={(e) => setType(e.target.value as PaperType)}>
          {Object.entries(PAPERS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        PDF or page images
        <input
          type="file"
          required
          multiple
          accept="application/pdf,image/*"
          onChange={(e) => setFiles([...(e.target.files ?? [])])}
        />
      </label>
    </Sheet>
  );
}

const CANCELLED: [Body<"loads.cancel">["reason"], string][] = [
  ["customer_cancelled", "Customer canceled"],
  ["tonu", "TONU (truck ordered, not used)"],
  ["no_driver_available", "No driver available"],
  ["equipment_failure", "Equipment failed"],
  ["weather", "Weather"],
  ["other", "Other"],
];

function Cancel({ id, number, close }: { id: string; number: string; close: () => void }) {
  const { client } = useInstall().session;
  const [form, setForm] = useState<Body<"loads.cancel">>({ reason: "customer_cancelled" });
  const save = useLoadSave((body: Body<"loads.cancel">, idempotencyKey) =>
    client.loads.cancel(id, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Cancel ${number}`}
      submit="Cancel load"
      dismiss="Keep it"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => save.mutate(form, { onSuccess: close })}
    >
      <label className="field">
        Reason
        <select
          value={form.reason}
          onChange={(e) => setForm({ ...form, reason: e.target.value as typeof form.reason })}
        >
          {CANCELLED.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Note
        <textarea
          rows={3}
          maxLength={2000}
          required={form.reason === "other"}
          value={form.note ?? ""}
          onChange={(e) => setForm({ ...form, note: e.target.value || null })}
        />
      </label>
    </Sheet>
  );
}

/**
 * What this person can do to a load next. On the list, only what its item asks for: the
 * load itself is read when it is needed and wasn't among those shown.
 */
export function LoadActions(props: { id: string; number: string; load?: Load | undefined; about?: Item }) {
  const { id, number, load, about } = props;
  const may = useCan();
  const online = useOnline();
  const holds = useHolds();
  const show = useSheets();
  const { client } = useInstall().session;
  const reinstate = useLoadSave((_: null, idempotencyKey) => client.loads.reinstate(id, { idempotencyKey }));
  const phase = load && phaseOf(load);
  const freight = load?.kind !== "administrative";
  const plan =
    may("trips.create") &&
    (about ? about.kind === "load_uncovered" : phase === "uncovered" && !!load?.stops?.length);
  const missing = about?.kind === "load_papers_missing" ? about.facts.missingDocuments?.[0] : undefined;
  const wanted = missing && missing in PAPERS ? (missing as PaperType) : undefined;
  const add = may("documents.create") && (about ? !!missing : !!phase);
  // Of a cancelled load only the charges matter still, such as the fee for a truck not used.
  const edit =
    may("loads.update") &&
    (about ? about.kind === "load_rate_missing" : phase !== "cancelled" || holds("rates:write"));
  // Refused while a trip carries any of it.
  const cancel =
    !about && load?.status === "open" && !load.stops?.some((stop) => stop.trip) && may("loads.cancel");
  const button = (words: string, sheet: Parameters<typeof show>[0], quiet = true) => (
    <button
      type="button"
      className={`button${quiet ? " quiet" : ""}`}
      disabled={!online}
      onClick={() => show(sheet)}
    >
      <Glyph>{words}</Glyph>
    </button>
  );
  return (
    <>
      <div className="actions">
        {plan && button("Plan trip", (close) => <PlanLoad id={id} load={load} close={close} />, !!about)}
        {add &&
          button(wanted ? `Add ${PAPERS[wanted].toLowerCase()}` : "Add document", (close) => (
            <AddPaper id={id} number={number} type={wanted} close={close} />
          ))}
        {edit && (
          <Link className="button quiet" to={`/loads/${id}/edit`}>
            <Glyph>{about ? "Enter rate" : "Edit"}</Glyph>
          </Link>
        )}
        {cancel &&
          button(freight ? "Cancel load" : "Cancel", (close) => (
            <Cancel id={id} number={number} close={close} />
          ))}
        {!about && load?.status === "cancelled" && may("loads.reinstate") && (
          <button
            type="button"
            className="button quiet"
            disabled={!online || reinstate.isPending}
            onClick={() => reinstate.mutate(null)}
          >
            <Glyph>Restore</Glyph>
          </button>
        )}
      </div>
      {reinstate.error && (
        <p className="problem" role="alert">
          {reinstate.error.message}
        </p>
      )}
    </>
  );
}

function PlanLoad({ id, load, close }: { id: string; load?: Load | undefined; close: () => void }) {
  return load ? <PlanTrip load={load} close={close} /> : <PlanRead id={id} close={close} />;
}
function PlanRead({ id, close }: { id: string; close: () => void }) {
  const query = useLoad(id);
  return (
    <ReadingSheet query={query} what="Load" close={close}>
      {query.data && <PlanTrip load={query.data} close={close} />}
    </ReadingSheet>
  );
}
