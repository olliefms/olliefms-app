import type { Body } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useInstall, useTitle } from "../app.js";
import { usePlaceNames, useTerminals } from "../fleet/queries.js";
import { useCan } from "../trips/queries.js";
import { findPlaces } from "../ui/AddPlace.js";
import { useAsked } from "../ui/asked.js";
import { useBoxes } from "../ui/boxes.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { ZONES, zoneName } from "../ui/zones.js";
import type { Terminal } from "./model.js";
import { READS, useSettingsSave } from "./queries.js";

export function Terminals() {
  const { client } = useInstall().session;
  const may = useCan();
  const query = useTerminals();
  const { params, set } = useAsked();
  const all = params.get("archived") === "true";
  useTitle("Terminals");
  const rows = (query.data ?? [])
    .filter(({ archived }) => all || !archived)
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
  const places = usePlaceNames(rows.map(({ facilityId }) => facilityId));
  return (
    <>
      <header className="top">
        <h1>Terminals</h1>
        {may("terminals.create") && (
          <Opens main sheet={(close) => <TerminalForm close={close} first={query.data?.length === 0} />}>
            Add terminal
          </Opens>
        )}
      </header>
      <p className="lead">The main terminal's time zone sets the fleet's day.</p>
      <search className="filters">
        <label className="field">
          Show
          <select value={all ? "true" : ""} onChange={(e) => set("archived", e.target.value)}>
            <option value="">Open</option>
            <option value="true">Include closed</option>
          </select>
        </label>
      </search>
      <Reading query={query} what="Terminals">
        <section className="card list" aria-label="Terminals">
          <ul>
            {rows.map((terminal) => (
              <li key={terminal.id} className="load acts">
                <span>
                  <strong>{terminal.name}</strong>
                  <span className="muted">{terminal.facilityId && places.get(terminal.facilityId)}</span>
                </span>
                <span className="muted">{zoneName(terminal.timezone)} time</span>
                <span>{terminal.archived ? "Closed" : terminal.isDefault ? "Main" : ""}</span>
                {may("terminals.update") && (
                  <span className="actions">
                    {!terminal.archived && (
                      <Opens
                        about={terminal.name}
                        sheet={(close) => (
                          <TerminalForm
                            terminal={terminal}
                            place={terminal.facilityId ? places.get(terminal.facilityId) : undefined}
                            close={close}
                          />
                        )}
                      >
                        Edit
                      </Opens>
                    )}
                    {!terminal.isDefault && (
                      <Opens
                        about={terminal.name}
                        sheet={(close) => (
                          <Sure
                            title={terminal.archived ? `Reopen ${terminal.name}?` : `Close ${terminal.name}?`}
                            submit={terminal.archived ? "Reopen" : "Close"}
                            dismiss="Cancel"
                            words={
                              terminal.archived
                                ? "Drivers and equipment can be assigned to it again."
                                : "Nothing new can be based there. Reassign its drivers and equipment first."
                            }
                            done={`${terminal.name} ${terminal.archived ? "reopened" : "closed"}.`}
                            change={(idempotencyKey) =>
                              client.terminals.update(
                                terminal.id,
                                { archived: !terminal.archived },
                                { idempotencyKey },
                              )
                            }
                            reads={READS}
                            close={close}
                          />
                        )}
                      >
                        {terminal.archived ? "Reopen" : "Close"}
                      </Opens>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {!rows.length && (
            <p className="muted" role="status">
              No terminals. Fleet days use UTC until you add one.
            </p>
          )}
        </section>
      </Reading>
    </>
  );
}

function TerminalForm(props: { terminal?: Terminal; place?: string; first?: boolean; close: () => void }) {
  const { client } = useInstall().session;
  const { close, first } = props;
  const [was] = useState(props.terminal);
  const [place, setPlace] = useState<Choice | undefined>(
    was?.facilityId ? { id: was.facilityId, label: props.place ?? "Current location" } : undefined,
  );
  const [main, setMain] = useState(was?.isDefault ?? first ?? false);
  const boxes = useBoxes({
    name: was?.name ?? "",
    timezone: was?.timezone ?? "",
    notes: was?.notes ?? "",
  });
  const { typed, changed } = boxes;
  // A place that has a time zone gives it to the terminal.
  const allowed = useCan()("facilities.get");
  const at = useQuery({
    queryKey: ["facilities", place?.id],
    enabled: allowed && !!place && place.zone === undefined,
    queryFn: () => client.facilities.get(place?.id ?? ""),
  });
  const given = place?.zone ?? (place && at.data?.id === place.id ? at.data.timezone : null) ?? undefined;
  const zones = Object.fromEntries(ZONES) as Record<string, string>;
  if (was && !zones[was.timezone]) zones[was.timezone] = zoneName(was.timezone);
  const save = useSettingsSave((body: Body<"terminals.update">, idempotencyKey) =>
    was
      ? client.terminals.update(was.id, body, { idempotencyKey })
      : client.terminals.create(body as Body<"terminals.create">, { idempotencyKey }),
  );
  return (
    <Sheet
      title={was ? `Edit ${was.name}` : "Add terminal"}
      submit={was ? "Save" : "Add"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const zone = given ?? typed("timezone");
        const body: Body<"terminals.update"> = {
          ...(changed("name") ? { name: typed("name") } : {}),
          ...(changed("notes") ? { notes: typed("notes") || null } : {}),
          ...((place?.id ?? null) !== (was?.facilityId ?? null) ? { facilityId: place?.id ?? null } : {}),
          ...(zone !== was?.timezone ? { timezone: zone } : {}),
          ...(main && !was?.isDefault ? { isDefault: true } : {}),
        };
        if (!Object.keys(body).length) return close();
        save.mutate(body, {
          onSuccess: (terminal) => {
            say(`${terminal.name} ${was ? "saved" : "added"}.`);
            close();
          },
        });
      }}
    >
      {boxes.line("name", "Name", { required: true })}
      <Pick
        label="Location"
        of="facilities"
        find={findPlaces(client)}
        value={place}
        onChange={setPlace}
        optional
      />
      {given ? (
        <p className="muted">Uses the location's time zone: {zoneName(given)} time.</p>
      ) : (
        boxes.choice("timezone", "Time zone", zones, "Choose one")
      )}
      {!was?.isDefault && !first && (
        <label>
          <input type="checkbox" checked={main} onChange={(e) => setMain(e.target.checked)} />
          Main terminal
        </label>
      )}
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
