import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { Link, NavLink, Route, Routes, useParams } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { ago, dayFull, dayOf } from "../time.js";
import { useCan, useNow, useTrucks } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { Glyph } from "../ui/Glyph.js";
import { readMore } from "../ui/more.js";
import { Reading } from "../ui/Reading.js";
import { useAllDrivers, useTrailers } from "../ui/units.js";
import { QuickAction } from "./Actions.js";
import { FleetForm } from "./FleetForm.js";
import { FleetFilter, useFleetName } from "./groups.js";
import {
  byNumber,
  CLASSED,
  type Driver,
  fleetPath,
  idle,
  type Kind,
  nameOf,
  type Thing,
  type Trailer,
  type Truck,
  trailerSays,
  truckSays,
} from "./model.js";
import { FleetLink, FleetPage } from "./pages.js";
import { mayAdd, mayRead, mayWrite, usePlaceNames, useThing, useThings } from "./queries.js";

const KINDS: Kind[] = ["truck", "trailer", "driver"];
const LISTS: Record<Kind, string> = { truck: "Trucks", trailer: "Trailers", driver: "Drivers" };
/** How many of a list the first page shows before somebody asks for the rest. */
const MOST = 12;

function Head({ view }: { view: Kind | "today" }) {
  const may = useCan();
  useTitle(view === "today" ? "Equipment & drivers" : LISTS[view]);
  const kind = view === "today" ? "truck" : view;
  return (
    <header className="top">
      <h1>Equipment & drivers</h1>
      <div className="actions">
        <nav className="views" aria-label="Views">
          <NavLink to="/fleet" end>
            Today
          </NavLink>
          {KINDS.filter((k) => may(mayRead[k])).map((k) => (
            <NavLink key={k} to={`/fleet/${k}s`}>
              {LISTS[k]}
            </NavLink>
          ))}
        </nav>
        {view !== "today" && may(mayAdd[kind]) && (
          <Link className="button" to={`/fleet/${kind}s/new`}>
            <Glyph>New {kind}</Glyph>
          </Link>
        )}
      </div>
    </header>
  );
}

function Today() {
  const may = useCan();
  const now = useNow();
  const today = dayOf(now);
  const trucks = useTrucks();
  const trailers = useTrailers();
  const drivers = useAllDrivers();
  const reads = [trucks, trailers, drivers].filter((read) => read.isEnabled);
  // None of the lists says anything of the others, so all are read before anything is claimed.
  const missing =
    reads.find((read) => read.data === undefined) ?? reads.find((read) => read.error) ?? reads[0];
  const found = idle(trucks.data ?? [], trailers.data ?? [], drivers.data ?? [], today);
  const names = new Map(drivers.data?.map(({ id, name }) => [id, name]));
  const units = new Map(trailers.data?.map((trailer) => [trailer.id, trailer]));
  const numbers = new Map(trucks.data?.map(({ id, unitNumber }) => [id, unitNumber]));
  if (!missing) return null;
  const sees = { trucks: may("trucks.list"), trailers: may("trailers.list"), drivers: may("drivers.list") };
  return (
    <Reading query={missing} what="Fleet lists">
      <div className="today">
        <div>
          {found.unchecked.length > 0 && (
            <Rows title="Driver-added trailers to review" kind="trailer" things={found.unchecked}>
              {(trailer) => ({
                more: `${trailerSays(trailer as Trailer)}, added ${ago((trailer as Trailer).createdAt, now)}`,
                does: "checked",
              })}
            </Rows>
          )}
          {sees.trucks && (
            <Rows
              title="Unassigned trucks"
              kind="truck"
              things={found.empty.sort(byNumber)}
              empty="All trucks assigned."
            >
              {(truck) => ({
                more: (
                  <>
                    {truckSays(truck as Truck)}
                    <Pulled
                      ids={(truck as Truck).trailerIds}
                      units={units}
                      after={!!truckSays(truck as Truck)}
                    />
                  </>
                ),
                does: "seat",
              })}
            </Rows>
          )}
          {sees.drivers && (
            <Rows
              title="Unassigned drivers"
              kind="driver"
              things={found.walking.sort((a, b) => a.name.localeCompare(b.name))}
              empty="All drivers assigned."
            >
              {(driver) => ({ more: CLASSED[(driver as Driver).classification], does: "seat" })}
            </Rows>
          )}
          {(sees.trucks || sees.trailers) && (
            <section className="card list">
              <h2>Out of service{found.off.length > 0 && `, ${found.off.length}`}</h2>
              <ul>
                {found.off.map(({ kind, unit }) => (
                  <li key={unit.id} className="split beside">
                    <span>
                      <Link to={fleetPath(kind, unit.id)}>{nameOf(kind, unit)}</Link>
                      <span className="muted">
                        {" "}
                        {[unit.outOfServiceReason, unit.outOfServiceAt && ago(unit.outOfServiceAt, now)]
                          .filter(Boolean)
                          .join(", ")}
                        {"trailerIds" in unit ? (
                          <Pulled ids={unit.trailerIds} units={units} after />
                        ) : unit.truckId ? (
                          `, on truck ${numbers.get(unit.truckId) ?? ""}`
                        ) : (
                          <>
                            {unit.droppedAt ? ", " : ", never hooked"}
                            {unit.droppedAt && <Dropped trailer={unit} today={today} />}
                          </>
                        )}
                      </span>
                    </span>
                    <QuickAction kind={kind} thing={unit} does="back" />
                  </li>
                ))}
              </ul>
              {!found.off.length && <p className="muted">None.</p>}
            </section>
          )}
        </div>
        <div>
          {sees.trailers && (
            <Rows
              title="Unhooked trailers"
              kind="trailer"
              things={found.dropped.sort((a, b) => (b.droppedAt ?? "").localeCompare(a.droppedAt ?? ""))}
              empty={trailers.data?.length ? "All trailers in service are hooked." : "None."}
            >
              {(trailer) => ({
                more: trailerSays(trailer as Trailer),
                side: <Dropped trailer={trailer as Trailer} today={today} />,
              })}
            </Rows>
          )}
          {sees.trucks && (
            <section className="card list">
              <h2>Assignments{found.working.length > 0 && `, ${found.working.length} trucks`}</h2>
              <ul>
                {found.working.sort(byNumber).map((truck) => (
                  <li key={truck.id} className="lineup">
                    <Link to={fleetPath("truck", truck.id)}>
                      <strong>{truck.unitNumber}</strong>
                    </Link>
                    <span>
                      {truck.driverIds.map((id, i) => (
                        <span key={id}>
                          {i > 0 && " and "}
                          <FleetLink kind="driver" id={id} name={names.get(id) ?? "Driver"} />
                        </span>
                      ))}
                    </span>
                    <span className="muted">
                      {truck.outOfService && "Out of service"}
                      <Pulled ids={truck.trailerIds} units={units} after={truck.outOfService} />
                      {!truck.outOfService && !truck.trailerIds.length && "No trailer"}
                    </span>
                  </li>
                ))}
              </ul>
              {!found.working.length && <p className="muted">No assignments.</p>}
            </section>
          )}
        </div>
      </div>
    </Reading>
  );
}

/** The trailers a truck pulls, each leading to its own page. */
function Pulled({ ids, units, after }: { ids: string[]; units: Map<string, Trailer>; after?: boolean }) {
  return ids.map((id, i) => {
    const trailer = units.get(id);
    return (
      <Fragment key={id}>
        {(i > 0 || after) && ", "}
        <FleetLink kind="trailer" id={id} name={trailer ? nameOf("trailer", trailer) : "Trailer"} />
        {trailer?.outOfService && <span className="late"> out of service</span>}
      </Fragment>
    );
  });
}

/** Where a trailer behind no truck was left, and when. */
function Dropped({ trailer, today }: { trailer: Trailer; today: string }) {
  const places = usePlaceNames([trailer.droppedFacilityId]);
  return trailer.droppedAt
    ? `${places.get(trailer.droppedFacilityId ?? "") ?? "Location unknown"}, since ${dayFull(dayOf(trailer.droppedAt), today)}`
    : "Never hooked";
}

function Rows(props: {
  title: string;
  kind: Kind;
  things: Thing[];
  empty?: string;
  children: (thing: Thing) => { more: ReactNode; does?: "seat" | "checked"; side?: ReactNode };
}) {
  const { title, kind, things, empty, children } = props;
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  // The button goes away, so the keyboard moves on to the first row it brought.
  useEffect(() => {
    if (all) list.current?.children[MOST]?.querySelector("a")?.focus();
  }, [all]);
  return (
    <section className="card list">
      <h2>
        {title}
        {things.length > 0 && `, ${things.length}`}
      </h2>
      <ul ref={list}>
        {(all ? things : things.slice(0, MOST)).map((thing) => {
          const { more, does, side } = children(thing);
          return (
            <li key={thing.id} className="split">
              <span>
                <Link to={fleetPath(kind, thing.id)}>{nameOf(kind, thing)}</Link>{" "}
                <span className="muted">{more}</span>
              </span>
              {side && <span className="muted">{side}</span>}
              {does && <QuickAction kind={kind} thing={thing} does={does} />}
            </li>
          );
        })}
      </ul>
      {!all && things.length > MOST && (
        <button type="button" className="button quiet" onClick={() => setAll(true)}>
          Show all {things.length}
          <span className="hidden"> {title.toLowerCase()}</span>
        </button>
      )}
      {!things.length && <p className="muted">{empty}</p>}
    </section>
  );
}

function All({ kind }: { kind: Kind }) {
  const { params, q, set, box } = useAsked();
  const archived = params.get("archived") === "true";
  const fleetId = params.get("fleet") ?? "";
  const fleetName = useFleetName();
  const things = useThings(kind, { q, archived, fleetId });
  const trucks = useTrucks(kind !== "truck");
  const drivers = useAllDrivers();
  const today = dayOf(useNow());
  const numbers = new Map(trucks.data?.map(({ id, unitNumber }) => [id, unitNumber]));
  const names = new Map(drivers.data?.map(({ id, name }) => [id, name]));
  const rows = things.data?.pages.flatMap((page) => page.items) ?? [];
  const row = (thing: Thing): [about: string, where: string, state: string] => {
    if ("driverIds" in thing)
      return [
        truckSays(thing),
        thing.driverIds.map((id) => names.get(id) ?? "Driver").join(" and ") || "No driver",
        thing.outOfService ? "Out of service" : "",
      ];
    const number = thing.truckId && numbers.get(thing.truckId);
    const where = number ? `Truck ${number}` : thing.truckId ? "Assigned truck" : "No truck";
    if ("name" in thing)
      return [
        CLASSED[thing.classification],
        where,
        thing.terminatedOn
          ? `${thing.terminatedOn <= today ? "Left" : "Leaves"} ${dayFull(thing.terminatedOn, today)}`
          : "",
      ];
    return [
      trailerSays(thing),
      where,
      thing.outOfService ? "Out of service" : thing.needsReview ? "Review" : "",
    ];
  };
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input
            type="search"
            maxLength={100}
            placeholder={kind === "driver" ? "Name" : "Unit number"}
            {...box}
          />
        </label>
        <label className="field">
          Show
          <select value={archived ? "true" : ""} onChange={(e) => set("archived", e.target.value)}>
            <option value="">Active</option>
            <option value="true">Archived</option>
          </select>
        </label>
        <FleetFilter value={fleetId} set={(id) => set("fleet", id)} />
      </search>
      <Reading query={things} what={LISTS[kind]}>
        <section className="card list loads">
          <ul>
            {rows.map((thing) => {
              const [about, where, state] = row(thing);
              return (
                <li key={thing.id} className="load">
                  <span>
                    <Link to={fleetPath(kind, thing.id)}>
                      <strong>{"name" in thing ? thing.name : thing.unitNumber}</strong>
                    </Link>
                    <span className="muted">
                      {[about, !fleetId && fleetName(thing)].filter(Boolean).join(", ")}
                    </span>
                  </span>
                  <span className="muted">{!archived && where}</span>
                  <span className="late">{state}</span>
                </li>
              );
            })}
          </ul>
          {!rows.length && (
            <p className="muted" role="status">
              There are no such {LISTS[kind].toLowerCase()}.
            </p>
          )}
        </section>
        {things.hasNextPage && (
          <button
            type="button"
            className="button quiet"
            disabled={things.isFetchingNextPage}
            onClick={() => readMore(things)}
          >
            {things.isFetchingNextPage ? "Loading…" : "Show more"}
          </button>
        )}
      </Reading>
    </>
  );
}

function Edit({ kind }: { kind: Kind }) {
  const { id = "" } = useParams();
  const query = useThing(kind, id, true);
  // What was read before can be old, and a form keeps what it is opened on.
  return (
    <Reading query={query} what={LISTS[kind].slice(0, -1)}>
      {query.data && query.isFetchedAfterMount && <FleetForm key={id} kind={kind} thing={query.data} />}
    </Reading>
  );
}

export function FleetSection() {
  const may = useCan();
  return (
    <Routes>
      <Route
        index
        element={
          <>
            <Head view="today" />
            <Today />
          </>
        }
      />
      {KINDS.filter((kind) => may(mayRead[kind])).map((kind) => (
        <Route key={kind} path={`${kind}s`}>
          <Route
            index
            element={
              <>
                <Head view={kind} />
                <All key={kind} kind={kind} />
              </>
            }
          />
          {may(mayAdd[kind]) && <Route path="new" element={<FleetForm key={kind} kind={kind} />} />}
          <Route path=":id" element={<FleetPage kind={kind} />} />
          {may(mayWrite[kind]) && <Route path=":id/edit" element={<Edit kind={kind} />} />}
        </Route>
      ))}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
