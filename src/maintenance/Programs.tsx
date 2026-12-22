import type { Body } from "@olliefms/sdk";
import { OllieApiError } from "@olliefms/sdk";
import { type FormEvent, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { NotFound, useInstall, useOnline, useTitle } from "../app.js";
import { openedOn } from "../save.js";
import { dayFull, dayOf } from "../time.js";
import { useCan } from "../trips/queries.js";
import { Glyph } from "../ui/Glyph.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { Reading } from "../ui/Reading.js";
import { Sheet } from "../ui/Sheet.js";
import { useSheets } from "../ui/Sheets.js";
import { findHolders, holderOf } from "../ui/units.js";
import { Readings, UnitLink } from "./Actions.js";
import { CATEGORIES, type Category, every, type Program, type UnitKind } from "./model.js";
import { useMaintenanceSave, useProgram, usePrograms } from "./queries.js";

const FOR: Record<UnitKind, string> = { truck: "Trucks", trailer: "Trailers" };

/** The lists of services that say what falls due on which trucks and trailers. */
export function Programs() {
  const query = usePrograms();
  return (
    <Reading query={query} what="Service plans">
      <section className="card list">
        <h2>Service plans</h2>
        {!query.data?.length && (
          <p className="muted">
            There are none yet. A service plan lists what is to be done and how often, by miles, engine hours
            or days, and the trucks or trailers it is for.
          </p>
        )}
        <ul>
          {query.data?.map((program) => (
            <li key={program.id}>
              <Link to={`/maintenance/programs/${program.id}`}>
                <strong>{program.name}</strong>
              </Link>
              <p className="muted">
                {FOR[program.appliesTo]}. {program.services.map(({ name }) => name).join(", ")}. On{" "}
                {program.units.length} of them.{program.archived && " Archived, so nothing in it comes due."}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </Reading>
  );
}

export function ProgramPage() {
  const { id = "" } = useParams();
  const query = useProgram(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/maintenance/programs">Service plans</Link>
      </p>
      <Reading query={query} what="Service plan">
        {query.data && <Detail key={id} program={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ program }: { program: Program }) {
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const show = useSheets();
  const today = dayOf(Date.now());
  const archive = useMaintenanceSave((archived: boolean, idempotencyKey) =>
    client.maintenance.programs.update(program.id, { archived }, { idempotencyKey }),
  );
  useTitle(program.name);
  return (
    <>
      <header className="top">
        <div>
          <h1>{program.name}</h1>
          <p className="muted">{FOR[program.appliesTo]}</p>
        </div>
        {may("maintenance.programs.update") && (
          <div className="actions">
            <Link className="button" to={`/maintenance/programs/${program.id}/edit`}>
              <Glyph>Edit</Glyph>
            </Link>
            <button
              type="button"
              className="button quiet"
              disabled={!online || archive.isPending}
              onClick={() => archive.mutate(!program.archived)}
            >
              <Glyph>{program.archived ? "Use it again" : "Archive"}</Glyph>
            </button>
          </div>
        )}
      </header>
      {archive.error && (
        <p className="problem" role="alert">
          {archive.error.message}
        </p>
      )}
      {program.archived && <p className="old">It is archived, so nothing in it comes due.</p>}
      {program.notes && <p className="notes">{program.notes}</p>}
      <div className="trip">
        <section className="card list">
          <h2>What is to be done</h2>
          <ul>
            {program.services.map((service) => (
              <li key={service.id}>
                <strong>{service.name}</strong>
                <p className="muted">{every(service)}</p>
              </li>
            ))}
          </ul>
        </section>
        <section className="card list">
          <div className="split">
            <h2>On {program.appliesTo === "truck" ? "these trucks" : "these trailers"}</h2>
            {may("maintenance.programs.units.add") && !program.archived && (
              <button
                type="button"
                className="button quiet"
                disabled={!online}
                onClick={() => show((close) => <AddUnit program={program} close={close} />)}
              >
                <Glyph>Add {program.appliesTo === "truck" ? "a truck" : "a trailer"}</Glyph>
              </button>
            )}
          </div>
          {!program.units.length && <p className="muted">None yet, so nothing in it comes due.</p>}
          <ul>
            {program.units.map((unit) => {
              const own = program.services.filter((service) => service.id in unit.overrides);
              const it = { kind: program.appliesTo, id: unit.unitId, number: unit.unitNumber };
              return (
                <li key={unit.unitId} className="split">
                  <div>
                    <UnitLink unit={it} />
                    <p className="muted">
                      Counted from {dayFull(unit.startedOn, today)}
                      {own.length > 0 && `. Has its own times for ${own.map(({ name }) => name).join(", ")}`}
                    </p>
                  </div>
                  <div className="actions">
                    {may("maintenance.programs.units.update") && !program.archived && (
                      <button
                        type="button"
                        className="button quiet"
                        disabled={!online}
                        onClick={() =>
                          show((close) => <ChangeStart program={program} unit={unit} close={close} />)
                        }
                      >
                        <Glyph>Change start</Glyph>
                        <span className="hidden"> of {unit.unitNumber}</span>
                      </button>
                    )}
                    {may("maintenance.programs.units.remove") && (
                      <button
                        type="button"
                        className="button quiet"
                        disabled={!online}
                        onClick={() =>
                          show((close) => (
                            <RemoveUnit
                              program={program}
                              id={unit.unitId}
                              number={unit.unitNumber}
                              close={close}
                            />
                          ))
                        }
                      >
                        <Glyph>Take off</Glyph>
                        <span className="hidden"> {unit.unitNumber}</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </>
  );
}

const NO_START = { startedOn: "", odometer: "", engineHours: "" };
type Start = typeof NO_START;

/** When a truck's services were last done, before anything here was recorded. */
function StartBoxes(props: { start: Start; required?: boolean; set: (change: Partial<Start>) => void }) {
  const { start, required = false, set } = props;
  return (
    <>
      <p className="muted">
        Say when its services were last done, and the readings then, so the next ones come due on time. Each
        is counted from there until you record it done.
      </p>
      <div className="pair">
        <label className="field">
          {required ? "Last done on" : "Last done on, empty for today"}
          <input
            type="date"
            required={required}
            value={start.startedOn}
            onChange={(e) => set({ startedOn: e.target.value })}
          />
        </label>
        <Readings readings={start} set={set} />
      </div>
    </>
  );
}

function AddUnit({ program, close }: { program: Program; close: () => void }) {
  const { client } = useInstall().session;
  const [picked, setPicked] = useState<Choice>();
  const [start, setStart] = useState(NO_START);
  const save = useMaintenanceSave((body: Body<"maintenance.programs.units.add">, idempotencyKey) =>
    client.maintenance.programs.units.add(program.id, body, { idempotencyKey }),
  );
  const truck = program.appliesTo === "truck";
  return (
    <Sheet
      title={`Put ${truck ? "a truck" : "a trailer"} on ${program.name}`}
      submit="Add it"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        picked &&
        save.mutate(
          {
            units: [
              {
                unitId: holderOf(picked).id,
                ...(start.startedOn ? { startedOn: start.startedOn } : {}),
                ...(start.odometer ? { startOdometer: Number(start.odometer) } : {}),
                ...(start.engineHours ? { startEngineHours: Number(start.engineHours) } : {}),
              },
            ],
          },
          { onSuccess: close },
        )
      }
    >
      <Pick
        label={truck ? "Truck" : "Trailer"}
        of={program.appliesTo}
        find={findHolders(client, [program.appliesTo])}
        value={picked}
        onChange={setPicked}
      />
      <StartBoxes start={start} set={(change) => setStart((now) => ({ ...now, ...change }))} />
    </Sheet>
  );
}

type Counted = Program["units"][number];
const startOf = (unit: Counted): Start => ({
  startedOn: unit.startedOn,
  odometer: unit.startOdometer?.toString() ?? "",
  engineHours: unit.startEngineHours?.toString() ?? "",
});

/** Corrects where a truck's services are counted from. */
function ChangeStart({ program, unit, close }: { program: Program; unit: Counted; close: () => void }) {
  const { client } = useInstall().session;
  const [was] = useState(() => startOf(unit));
  const [start, setStart] = useState(was);
  const [guard] = useState(() => openedOn("service plan"));
  const save = useMaintenanceSave(async (body: Body<"maintenance.programs.units.update">, idempotencyKey) => {
    await guard(idempotencyKey, async () => {
      const { units } = await client.maintenance.programs.get(program.id);
      const now = units.find(({ unitId }) => unitId === unit.unitId);
      return !now || JSON.stringify(startOf(now)) !== JSON.stringify(was);
    });
    return client.maintenance.programs.units.update(program.id, unit.unitId, body, { idempotencyKey });
  });
  const reading = (typed: string) => (typed ? Number(typed) : null);
  return (
    <Sheet
      title={`Where ${unit.unitNumber} is counted from`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const body = {
          ...(start.startedOn !== was.startedOn ? { startedOn: start.startedOn } : {}),
          ...(start.odometer !== was.odometer ? { startOdometer: reading(start.odometer) } : {}),
          ...(start.engineHours !== was.engineHours ? { startEngineHours: reading(start.engineHours) } : {}),
        };
        if (!Object.keys(body).length) return close();
        save.mutate(body, { onSuccess: close });
      }}
    >
      <StartBoxes start={start} required set={(change) => setStart((now) => ({ ...now, ...change }))} />
    </Sheet>
  );
}

function RemoveUnit(props: { program: Program; id: string; number: string; close: () => void }) {
  const { program, id, number, close } = props;
  const { client } = useInstall().session;
  const save = useMaintenanceSave((unitId: string, idempotencyKey) =>
    client.maintenance.programs.units.remove(program.id, unitId, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Take ${number} off ${program.name}?`}
      submit="Take it off"
      dismiss="Keep it"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => save.mutate(id, { onSuccess: close })}
    >
      <p className="muted">Its services stop coming due. What was done stays on record.</p>
    </Sheet>
  );
}

interface ServiceDraft {
  key: string;
  id?: string;
  name: string;
  category: Category;
  everyMiles: string;
  everyEngineHours: string;
  everyDays: string;
}
const numeral = (value: number | null) => (value === null ? "" : String(value));
const draftOf = (program: Program) => ({
  name: program.name,
  appliesTo: program.appliesTo,
  notes: program.notes ?? "",
  services: program.services.map(
    (service): ServiceDraft => ({
      key: service.id,
      id: service.id,
      name: service.name,
      category: service.category,
      everyMiles: numeral(service.everyMiles),
      everyEngineHours: numeral(service.everyEngineHours),
      everyDays: numeral(service.everyDays),
    }),
  ),
});
type ProgramDraft = ReturnType<typeof draftOf>;
const newService = (): ServiceDraft => ({
  key: crypto.randomUUID(),
  name: "",
  category: "preventive_maintenance",
  everyMiles: "",
  everyEngineHours: "",
  everyDays: "",
});
const often = (typed: string) => (typed ? Number(typed) : null);
const servicesOf = (form: ProgramDraft) =>
  form.services.map(({ id, name, category, everyMiles, everyEngineHours, everyDays }) => ({
    ...(id ? { id } : {}),
    name: name.trim(),
    category,
    everyMiles: often(everyMiles),
    everyEngineHours: often(everyEngineHours),
    everyDays: often(everyDays),
  }));

/** Only what was changed. The services are replaced whole, each kept by its id. */
export function programPatch(form: ProgramDraft, was: ProgramDraft): Body<"maintenance.programs.update"> {
  return {
    ...(form.name.trim() !== was.name ? { name: form.name.trim() } : {}),
    ...(form.notes.trim() !== was.notes ? { notes: form.notes.trim() || null } : {}),
    ...(JSON.stringify(servicesOf(form)) !== JSON.stringify(servicesOf(was))
      ? { services: servicesOf(form) }
      : {}),
  };
}

// As far as the server goes.
const MOST = { everyDays: 3650, everyMiles: 1_000_000, everyEngineHours: 100_000 };

export function ProgramForm({ editing = false }: { editing?: boolean }) {
  return editing ? <Edit /> : <Form />;
}
function Edit() {
  const { id = "" } = useParams();
  const query = useProgram(id, true);
  return (
    <Reading query={query} what="Service plan">
      {query.data && query.isFetchedAfterMount && <Form key={id} program={query.data} />}
    </Reading>
  );
}

function Form({ program: given }: { program?: Program }) {
  // As it was when opened: what others change meanwhile must not be written over.
  const [program] = useState(given);
  const { client } = useInstall().session;
  const go = useNavigate();
  const online = useOnline();
  const [was] = useState<ProgramDraft>(() =>
    program ? draftOf(program) : { name: "", appliesTo: "truck", notes: "", services: [newService()] },
  );
  const [form, setForm] = useState(was);
  const [guard] = useState(() => openedOn("service plan"));
  const title = program ? `Edit ${program.name}` : "New service plan";
  useTitle(title);
  const save = useMaintenanceSave(async (body: Body<"maintenance.programs.update">, idempotencyKey) => {
    if (!program)
      return client.maintenance.programs.create(body as Body<"maintenance.programs.create">, {
        idempotencyKey,
      });
    await guard(idempotencyKey, async () => {
      const theirs = programPatch(draftOf(await client.maintenance.programs.get(program.id)), was);
      return Object.keys(theirs).some((name) => name in body);
    });
    return client.maintenance.programs.update(program.id, body, { idempotencyKey });
  });
  const change = (key: string, more: Partial<ServiceDraft>) =>
    setForm((now) => ({
      ...now,
      services: now.services.map((service) => (service.key === key ? { ...service, ...more } : service)),
    }));
  const bare = form.services.some((s) => !s.everyMiles && !s.everyEngineHours && !s.everyDays);
  const [asked, setAsked] = useState(false);
  const another = useRef<HTMLButtonElement>(null);
  const back = program ? `/maintenance/programs/${program.id}` : "/maintenance/programs";
  const send = (e: FormEvent) => {
    e.preventDefault();
    setAsked(true);
    if (bare) return;
    const body = program
      ? programPatch(form, was)
      : {
          name: form.name.trim(),
          appliesTo: form.appliesTo,
          notes: form.notes.trim() || null,
          services: servicesOf(form),
        };
    if (!Object.keys(body).length) return go(back);
    save.mutate(body, { onSuccess: (saved) => go(`/maintenance/programs/${saved.id}`) });
  };
  const box = (
    service: ServiceDraft,
    name: "everyMiles" | "everyEngineHours" | "everyDays",
    label: string,
  ) => (
    <label className="field">
      {label}
      <input
        type="number"
        min={1}
        max={MOST[name]}
        value={service[name]}
        onChange={(e) => change(service.key, { [name]: e.target.value })}
      />
    </label>
  );
  return (
    <>
      <h1>{title}</h1>
      <form className="form" onSubmit={send}>
        <fieldset className="card">
          <legend>Service plan</legend>
          <label className="field">
            Name
            <input
              required
              maxLength={100}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </label>
          {!program && (
            <label className="field">
              It is for
              <select
                value={form.appliesTo}
                onChange={(e) => setForm({ ...form, appliesTo: e.target.value as UnitKind })}
              >
                {Object.entries(FOR).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            Notes
            <textarea
              rows={2}
              maxLength={10_000}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </label>
        </fieldset>
        {form.services.map((service, i) => (
          <fieldset key={service.key} className="card">
            <legend>Service {i + 1}</legend>
            <div className="pair">
              <label className="field">
                What is to be done
                <input
                  required
                  maxLength={100}
                  value={service.name}
                  onChange={(e) => change(service.key, { name: e.target.value })}
                />
              </label>
              <label className="field">
                Kind of work
                <select
                  value={service.category}
                  onChange={(e) => change(service.key, { category: e.target.value as Category })}
                >
                  {Object.entries(CATEGORIES).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="three">
              {box(service, "everyMiles", "Every so many miles")}
              {box(service, "everyEngineHours", "Or engine hours")}
              {box(service, "everyDays", "Or days")}
            </div>
            {form.services.length > 1 && (
              <button
                type="button"
                className="button quiet"
                onClick={() => {
                  setForm({ ...form, services: form.services.filter(({ key }) => key !== service.key) });
                  // The button that had the keyboard goes with the service.
                  another.current?.focus();
                }}
              >
                <Glyph>Remove service {i + 1}</Glyph>
              </button>
            )}
          </fieldset>
        ))}
        <p>
          <button
            type="button"
            ref={another}
            className="button quiet"
            onClick={() => setForm({ ...form, services: [...form.services, newService()] })}
          >
            <Glyph>Add another service</Glyph>
          </button>
        </p>
        {asked && bare && (
          <p className="problem" role="alert">
            Say how often each service is due, by miles, engine hours or days.
          </p>
        )}
        {save.error && (
          <p className="problem" role="alert">
            {save.error.message}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button" disabled={save.isPending || !online}>
            {save.isPending ? "Saving…" : program ? "Save changes" : "Add the service plan"}
          </button>
          <button type="button" className="button quiet" onClick={() => go(back)}>
            Cancel
          </button>
        </div>
      </form>
    </>
  );
}
