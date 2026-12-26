import type { Body } from "@olliefms/sdk";
import { Fragment, useState } from "react";
import { Link } from "react-router";
import { useInstall, useTitle } from "../app.js";
import { type FleetGroup, useFleets } from "../fleet/groups.js";
import { type Kind, nameOf, type Thing } from "../fleet/model.js";
import { mayRead, mayWrite, useFleetSave } from "../fleet/queries.js";
import { useSaveAbout } from "../save.js";
import { useCan, useTrucks } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { useBoxes } from "../ui/boxes.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Refusal, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { useAllDrivers, useTrailers } from "../ui/units.js";

const READS = ["fleets"];
const KINDS: Kind[] = ["driver", "truck", "trailer"];
/** The server moves so many of a kind at once, and all of them or none. */
const MOST = 200;
const countSays = (count: number, kind: Kind) => `${count} ${kind}${count === 1 ? "" : "s"}`;
const membersOf = (fleet: FleetGroup) => KINDS.map((kind) => [kind, fleet[`${kind}s`]] as const);

export function Fleets() {
  const may = useCan();
  const query = useFleets();
  const { params, set } = useAsked();
  const all = params.get("archived") === "true";
  useTitle("Fleets");
  const rows = (query.data ?? []).filter(({ archived }) => all || !archived);
  const fills = KINDS.some((kind) => may(mayWrite[kind]) && may(mayRead[kind]));
  return (
    <>
      <header className="top">
        <h1>Fleets</h1>
        {may("fleets.create") && query.data && (
          <Opens main sheet={(close) => <FleetSheet close={close} />}>
            Add fleet
          </Opens>
        )}
      </header>
      {query.data?.some(({ archived }) => archived) && (
        <search className="filters">
          <label className="field">
            Show
            <select value={all ? "true" : ""} onChange={(e) => set("archived", e.target.value)}>
              <option value="">Active</option>
              <option value="true">Include archived</option>
            </select>
          </label>
        </search>
      )}
      <Reading query={query} what="Fleets">
        <section className="card list" aria-label="Fleets">
          <ul>
            {rows.map((fleet) => (
              <li key={fleet.id} className="load acts">
                <span>
                  <strong>{fleet.name}</strong>
                  <span className="muted notes">{fleet.notes}</span>
                </span>
                <span>
                  {/* One piece of text, or the row would set each apart. */}
                  <span>
                    {membersOf(fleet).map(([kind, count], i) => (
                      <Fragment key={kind}>
                        {i > 0 && ", "}
                        {count > 0 && may(mayRead[kind]) ? (
                          <Link to={`/fleet/${kind}s?fleet=${fleet.id}`}>{countSays(count, kind)}</Link>
                        ) : (
                          countSays(count, kind)
                        )}
                      </Fragment>
                    ))}
                  </span>
                </span>
                <span>{fleet.archived ? "Archived" : ""}</span>
                <span className="actions">
                  {!fleet.archived && fills && (
                    <Opens
                      about={` to ${fleet.name}`}
                      sheet={(close) => <AddMembers fleet={fleet} close={close} />}
                    >
                      Add members
                    </Opens>
                  )}
                  {!fleet.archived && may("fleets.update") && (
                    <Opens
                      about={` ${fleet.name}`}
                      sheet={(close) => <FleetSheet fleet={fleet} close={close} />}
                    >
                      Edit
                    </Opens>
                  )}
                  {may("fleets.update") && <Archive fleet={fleet} />}
                </span>
              </li>
            ))}
          </ul>
          {!rows.length && (
            <p className="muted" role="status">
              None. Optional groups of drivers and equipment.
            </p>
          )}
        </section>
      </Reading>
    </>
  );
}

function Archive({ fleet }: { fleet: FleetGroup }) {
  const { client } = useInstall().session;
  const { id, name, archived } = fleet;
  const left = membersOf(fleet).filter(([, count]) => count > 0);
  return (
    <Opens
      about={` ${name}`}
      sheet={(close) =>
        !archived && left.length ? (
          <Refusal title={`Can't archive ${name}`} close={close}>
            <p>Move its {left.map(([kind, count]) => countSays(count, kind)).join(", ")} out first.</p>
          </Refusal>
        ) : (
          <Sure
            title={archived ? `Restore ${name}?` : `Archive ${name}?`}
            submit={archived ? "Restore" : "Archive"}
            dismiss="Cancel"
            words={archived ? "It can take members again." : "It can be restored later."}
            done={`${name} ${archived ? "restored" : "archived"}.`}
            change={(idempotencyKey) => client.fleets.update(id, { archived: !archived }, { idempotencyKey })}
            reads={READS}
            close={close}
          />
        )
      }
    >
      {archived ? "Restore" : "Archive"}
    </Opens>
  );
}

function FleetSheet({ fleet, close }: { fleet?: FleetGroup; close: () => void }) {
  const { client } = useInstall().session;
  const [was] = useState(fleet);
  const boxes = useBoxes({ name: was?.name ?? "", notes: was?.notes ?? "" });
  const { typed, changed } = boxes;
  const save = useSaveAbout(READS, (body: Body<"fleets.update">, idempotencyKey) =>
    was
      ? client.fleets.update(was.id, body, { idempotencyKey })
      : client.fleets.create(body as Body<"fleets.create">, { idempotencyKey }),
  );
  return (
    <Sheet
      title={was ? `Edit ${was.name}` : "Add fleet"}
      submit={was ? "Save" : "Add"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const body: Body<"fleets.update"> = {
          ...(changed("name") ? { name: typed("name") } : {}),
          ...(changed("notes") ? { notes: typed("notes") || null } : {}),
        };
        if (!Object.keys(body).length) return close();
        save.mutate(body, {
          onSuccess: ({ name }) => {
            say(`${name} ${was ? "saved" : "added"}.`);
            close();
          },
        });
      }}
    >
      {boxes.line("name", "Name", { required: true })}
      <label className="field">
        Notes
        <textarea
          rows={3}
          maxLength={10_000}
          value={boxes.now.notes ?? ""}
          onChange={(e) => boxes.set("notes", e.target.value)}
        />
      </label>
    </Sheet>
  );
}

/** Puts many in a fleet at once, each out of the one it was in. */
function AddMembers({ fleet, close }: { fleet: FleetGroup; close: () => void }) {
  const { client } = useInstall().session;
  const may = useCan();
  const fleets = useFleets();
  const reads = { driver: useAllDrivers(), truck: useTrucks(), trailer: useTrailers() };
  const kinds = KINDS.filter((kind) => may(mayWrite[kind]) && may(mayRead[kind]));
  const [kind, setKind] = useState<Kind>(kinds[0] ?? "driver");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Record<Kind, string[]>>({ driver: [], truck: [], trailer: [] });
  const save = useFleetSave((body: Body<"fleets.addMembers">, idempotencyKey) =>
    client.fleets.addMembers(fleet.id, body, { idempotencyKey }),
  );
  const names = new Map(fleets.data?.map(({ id, name }) => [id, name]));
  const all = ((reads[kind].data ?? []) as Thing[]).filter(({ fleetId }) => fleetId !== fleet.id);
  const words = q.trim().toLowerCase();
  const shown = all
    .filter((thing) => nameOf(kind, thing).toLowerCase().includes(words))
    .sort((a, b) => nameOf(kind, a).localeCompare(nameOf(kind, b), undefined, { numeric: true }));
  const count = KINDS.reduce((sum, one) => sum + picked[one].length, 0);
  const over = KINDS.find((one) => picked[one].length > MOST);
  const turn = (ids: string[], on: boolean) =>
    setPicked((was) => ({
      ...was,
      [kind]: [...was[kind].filter((id) => !ids.includes(id)), ...(on ? ids : [])],
    }));
  return (
    <Sheet
      title={`Add to ${fleet.name}`}
      submit={count ? `Add ${count}` : "Add"}
      busy={save.isPending}
      problem={save.error?.message ?? (over && `At most ${MOST} ${over}s at once.`)}
      close={close}
      onSubmit={() => {
        if (!count) return close();
        if (over) return;
        save.mutate(
          {
            ...(picked.driver.length ? { driverIds: picked.driver } : {}),
            ...(picked.truck.length ? { truckIds: picked.truck } : {}),
            ...(picked.trailer.length ? { trailerIds: picked.trailer } : {}),
          },
          {
            onSuccess: () => {
              say(`${count} added to ${fleet.name}.`);
              close();
            },
          },
        );
      }}
    >
      <div className="pair">
        <label className="field">
          Type
          <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            {kinds.map((one) => (
              <option key={one} value={one}>
                {{ driver: "Drivers", truck: "Trucks", trailer: "Trailers" }[one]}
                {picked[one].length > 0 && ` (${picked[one].length})`}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Search
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <Reading query={reads[kind]} what="The list">
        <div className="ticks many">
          {shown.length > 1 && (
            <label>
              <input
                type="checkbox"
                checked={shown.every(({ id }) => picked[kind].includes(id))}
                onChange={(e) =>
                  turn(
                    shown.map(({ id }) => id),
                    e.target.checked,
                  )
                }
              />
              All {shown.length}
            </label>
          )}
          {shown.map((thing) => (
            <label key={thing.id}>
              <input
                type="checkbox"
                checked={picked[kind].includes(thing.id)}
                onChange={(e) => turn([thing.id], e.target.checked)}
              />
              <span>
                {nameOf(kind, thing)}{" "}
                {thing.fleetId && <span className="muted">{names.get(thing.fleetId) ?? "Other fleet"}</span>}
              </span>
            </label>
          ))}
          {!shown.length && <p className="muted">None.</p>}
        </div>
      </Reading>
    </Sheet>
  );
}
