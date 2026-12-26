import type { Body, Result } from "@olliefms/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useInstall, useOnline } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import type { Driver } from "../fleet/model.js";
import { MEASURES, type Measure } from "../pay/bonuses.js";
import { none } from "../pay/queries.js";
import { openedOn, useSaveAbout } from "../save.js";
import { addDays, dayFull } from "../time.js";
import { useCan, useTrucks } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { useBoxes } from "../ui/boxes.js";
import { Pager, usePiece } from "../ui/Pages.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { useAllDrivers, useEveryDriver } from "../ui/units.js";
import { useEvery } from "./queries.js";

export type SafetyRecord = Result<"safetyRecords.get">;
type Kind = SafetyRecord["kind"];
type Finding = NonNullable<SafetyRecord["finding"]>;

const KINDS: Record<Kind, { label: string; findings: Partial<Record<Finding, string>> }> = {
  accident: {
    label: "Accident",
    findings: { preventable: "Preventable", not_preventable: "Not preventable" },
  },
  roadside_inspection: {
    label: "Roadside inspection",
    findings: { clean: "Clean", violations: "Violations found" },
  },
  violation: { label: "Violation", findings: { upheld: "Upheld", dismissed: "Dismissed" } },
  complaint: { label: "Complaint", findings: { upheld: "Upheld", dismissed: "Dismissed" } },
};
const kindLabels = Object.fromEntries(
  Object.entries(KINDS).map(([kind, { label }]) => [kind, label]),
) as Record<Kind, string>;

/** These can change what a bonus comes to. */
const useSafetySave = <T, R>(change: (input: T, idempotencyKey: string) => Promise<R>) =>
  useSaveAbout(["safety", "pay"], change);

const MOST = 500;
/** null on a server from before the safety record. */
export function useSafetyRecords(ask: { driverId?: string; kind?: Kind; undecided?: "true" } = {}) {
  const { client } = useInstall().session;
  const allowed = useCan()("safetyRecords.list");
  return useQuery({
    queryKey: ["safety", "records", ask],
    enabled: allowed,
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const records: SafetyRecord[] = [];
      let cursor: string | undefined;
      do {
        const page = await client.safetyRecords
          .list({ ...ask, limit: 200, ...(cursor ? { cursor } : {}) }, { signal })
          .catch(none);
        if (!page) return null;
        records.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor && records.length < MOST);
      return { records, more: !!cursor };
    },
  });
}

function RecordSheet({ record: given, close }: { record?: SafetyRecord; close: () => void }) {
  const [record] = useState(given);
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const drivers = useAllDrivers().data ?? [];
  const trucks = useTrucks().data ?? [];
  const boxes = useBoxes({
    driverId: "",
    kind: record?.kind ?? "accident",
    occurredOn: record?.occurredOn ?? today,
    finding: record?.finding ?? "",
    level: record?.level ? String(record.level) : "",
    truckId: record?.truckId ?? "",
    reference: record?.reference ?? "",
    description: record?.description ?? "",
  });
  const { typed, changed, now } = boxes;
  const kind = now.kind as Kind;
  const [guard] = useState(() => openedOn("record"));
  const save = useSafetySave(async (body: Body<"safetyRecords.update">, idempotencyKey) => {
    if (!record)
      return client.safetyRecords.create(
        { ...body, driverId: typed("driverId"), kind } as Body<"safetyRecords.create">,
        { idempotencyKey },
      );
    await guard(
      idempotencyKey,
      async () => (await client.safetyRecords.get(record.id)).updatedAt !== record.updatedAt,
    );
    return client.safetyRecords.update(record.id, body, { idempotencyKey });
  });
  const label = KINDS[kind].label;
  return (
    <Sheet
      title={record ? `Edit ${label.toLowerCase()}` : "Add safety record"}
      submit={record ? "Save" : "Add"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const all = {
          occurredOn: typed("occurredOn"),
          finding: typed("finding") || null,
          level: kind === "roadside_inspection" && typed("level") ? Number(typed("level")) : null,
          truckId: typed("truckId") || null,
          reference: typed("reference") || null,
          description: typed("description") || null,
        };
        const body = Object.fromEntries(
          Object.entries(all).filter(([name, value]) => (record ? changed(name) : value !== null)),
        ) as Body<"safetyRecords.update">;
        if (!Object.keys(body).length) return close();
        save.mutate(body, {
          onSuccess: () => {
            say(`${label} ${record ? "saved" : "added"}.`);
            close();
          },
        });
      }}
    >
      {!record && (
        <div className="pair">
          <label className="field">
            Driver
            <select required value={now.driverId} onChange={(e) => boxes.set("driverId", e.target.value)}>
              <option value="">Choose…</option>
              {drivers
                .toSorted((a, b) => a.name.localeCompare(b.name))
                .map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
            </select>
          </label>
          <label className="field">
            Type
            <select
              value={kind}
              onChange={(e) => {
                boxes.set("kind", e.target.value);
                boxes.set("finding", "");
              }}
            >
              {Object.entries(kindLabels).map(([value, words]) => (
                <option key={value} value={value}>
                  {words}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <div className="pair">
        {boxes.day("occurredOn", "Date", { required: true, max: today })}
        <label className="field">
          Finding
          <select value={now.finding} onChange={(e) => boxes.set("finding", e.target.value)}>
            <option value="">Undecided</option>
            {Object.entries(KINDS[kind].findings).map(([value, words]) => (
              <option key={value} value={value}>
                {words}
              </option>
            ))}
          </select>
        </label>
        {kind === "roadside_inspection" && (
          <label className="field">
            Level
            <input
              type="number"
              min={1}
              max={8}
              value={now.level}
              onChange={(e) => boxes.set("level", e.target.value)}
            />
          </label>
        )}
        {trucks.length > 0 && (
          <label className="field">
            Truck
            <select value={now.truckId} onChange={(e) => boxes.set("truckId", e.target.value)}>
              <option value="">None</option>
              {record?.truckId && !trucks.some(({ id }) => id === record.truckId) && (
                <option value={record.truckId}>Archived truck</option>
              )}
              {trucks.map(({ id, unitNumber }) => (
                <option key={id} value={id}>
                  {unitNumber}
                </option>
              ))}
            </select>
          </label>
        )}
        {boxes.line("reference", "Report number", { most: 100 })}
      </div>
      <label className="field">
        Description
        <textarea
          rows={3}
          maxLength={5000}
          value={now.description}
          onChange={(e) => boxes.set("description", e.target.value)}
        />
      </label>
      {kind === "accident" && (
        <p className="muted">Judge the driving, never the reporting (29 CFR 1904.35).</p>
      )}
    </Sheet>
  );
}

function VoidRecord({ record, close }: { record: SafetyRecord; close: () => void }) {
  const { client } = useInstall().session;
  const boxes = useBoxes({ reason: "" });
  const save = useSafetySave((reason: string, idempotencyKey) =>
    client.safetyRecords.void(record.id, { reason }, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Void ${KINDS[record.kind].label.toLowerCase()}?`}
      submit="Void"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(boxes.typed("reason"), {
          onSuccess: () => {
            say("Record voided.");
            close();
          },
        })
      }
    >
      <p>It can't be restored.</p>
      {boxes.line("reason", "Reason", { required: true, most: 500 })}
    </Sheet>
  );
}

/** Accidents, inspections, violations and complaints, and what the company found. */
export function Safety() {
  const may = useCan();
  const { today } = useFleetClock();
  const { params, set } = useAsked();
  const everyone = useEveryDriver().data;
  const drivers = everyone?.filter(({ archived }) => !archived);
  const trucks = useTrucks().data;
  const driverId = params.get("driver") ?? "";
  const kind = params.get("kind") ?? "";
  const undecided = params.get("status") === "undecided";
  const query = useSafetyRecords({
    ...(driverId ? { driverId } : {}),
    ...(kind in KINDS ? { kind: kind as Kind } : {}),
    ...(undecided ? { undecided: "true" } : {}),
  });
  const nameOf = (id: string) => everyone?.find((one) => one.id === id)?.name ?? "Driver";
  const records = (query.data?.records ?? []).toSorted((a, b) => b.occurredOn.localeCompare(a.occurredOn));
  const list = usePiece(records);
  return (
    <>
      <search className="filters">
        <label className="field">
          Driver
          <select value={driverId} onChange={(e) => set("driver", e.target.value)}>
            <option value="">All</option>
            {driverId && !drivers?.some(({ id }) => id === driverId) && (
              <option value={driverId}>{nameOf(driverId)}</option>
            )}
            {drivers
              ?.toSorted((a, b) => a.name.localeCompare(b.name))
              .map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </select>
        </label>
        <label className="field">
          Type
          <select value={kind in KINDS ? kind : ""} onChange={(e) => set("kind", e.target.value)}>
            <option value="">All</option>
            {Object.entries(kindLabels).map(([value, words]) => (
              <option key={value} value={value}>
                {words}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Finding
          <select value={undecided ? "undecided" : ""} onChange={(e) => set("status", e.target.value)}>
            <option value="">All</option>
            <option value="undecided">Undecided</option>
          </select>
        </label>
      </search>
      <Reading query={query} what="Safety records">
        {query.data?.more && <p className="old">Showing the newest {records.length}.</p>}
        {records.length ? (
          <section className="card list loads">
            <h2 className="hidden">Safety records</h2>
            <ul>
              {list.rows.map((record) => {
                const { id, finding, level, reference, truckId, description, voided } = record;
                const about = ` ${KINDS[record.kind].label.toLowerCase()}, ${nameOf(record.driverId)}`;
                const unit = truckId && trucks?.find((one) => one.id === truckId)?.unitNumber;
                return (
                  <li key={id} className="load acts">
                    <span>
                      <strong>{KINDS[record.kind].label}</strong>
                      <span className="muted">{nameOf(record.driverId)}</span>
                    </span>
                    <span>
                      <span>{dayFull(record.occurredOn, today)}</span>
                      <span>
                        {voided
                          ? `Voided: ${voided.reason}`
                          : ((finding && KINDS[record.kind].findings[finding]) ?? "Undecided")}
                      </span>
                      <span className="muted">
                        {[level && `Level ${level}`, unit && `Truck ${unit}`, reference, description]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                    </span>
                    <span className="amount">
                      {!voided && may("safetyRecords.update") && (
                        <Opens about={about} sheet={(close) => <RecordSheet record={record} close={close} />}>
                          Edit
                        </Opens>
                      )}
                      {!voided && may("safetyRecords.void") && (
                        <Opens about={about} sheet={(close) => <VoidRecord record={record} close={close} />}>
                          Void
                        </Opens>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : (
          <p className="card muted">No records.</p>
        )}
        <Pager list={list} what="safety records" />
      </Reading>
    </>
  );
}
export function AddSafetyRecord() {
  // Without the drivers there is nobody to add one for.
  if (!useCan()("drivers.list")) return null;
  return (
    <Opens main sheet={(close) => <RecordSheet close={close} />}>
      Add record
    </Opens>
  );
}

// ---- monthly scores ----

type Scores = Result<"driverMeasures.list">;
type Scored = Scores["items"][number]["measure"];
const SCORED: Record<Scored, { least?: number; most: number; step: number }> = {
  fuel_mpg: { least: 0.01, most: 100, step: 0.01 },
  idle_percent: { most: 100, step: 0.01 },
  speeding_events: { most: 1_000_000, step: 1 },
  hard_braking_events: { most: 1_000_000, step: 1 },
  safety_score: { most: 100, step: 0.01 },
};
const scored = Object.keys(SCORED) as Scored[];
const AT_ONCE = 1000;

/** What was typed in a box, and what the server had there when that began. */
interface Typed {
  value: string;
  was: string;
}
type Boxes = Record<string, Typed>;
const same = (a: string, b: string) => a === b || (!!a && !!b && Number(a) === Number(b));

/** Who worked at the end of a month, and so can have a score and a bonus for it. */
const workedIn = ({ hiredOn, terminatedOn, archivedAt }: Driver, month: string) =>
  (!hiredOn || hiredOn.slice(0, 7) <= month) &&
  !(terminatedOn && terminatedOn <= `${month}-01`) &&
  !(archivedAt && archivedAt.slice(0, 7) <= month);

function ScoreTable(props: {
  scores: Scores;
  month: string;
  typed: Boxes;
  setTyped: (change: (was: Boxes) => Boxes) => void;
}) {
  const { scores, month, typed, setTyped } = props;
  const { client } = useInstall().session;
  const queries = useQueryClient();
  const online = useOnline();
  const may = useCan();
  const edits = may("driverMeasures.put");
  const { data: drivers = [] } = useEveryDriver();
  const has = new Map(scores.items.map((one) => [`${one.driverId} ${one.measure}`, String(one.value)]));
  const now = (key: string) => has.get(key) ?? "";
  const rows = drivers
    .filter(
      (driver) => workedIn(driver, month) || scores.items.some(({ driverId }) => driverId === driver.id),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  const changes = Object.entries(typed).filter(
    ([key, { value, was }]) => !same(value, was) && !same(value, now(key)),
  );
  // Somebody else saved another score meanwhile: saving would undo it.
  const crossed = changes.filter(([key, { was }]) => !same(was, now(key)));
  const save = useSafetySave((body: Body<"driverMeasures.put">, idempotencyKey) =>
    client.driverMeasures.put(body, { idempotencyKey }),
  );
  const send = (e: FormEvent) => {
    e.preventDefault();
    const sent = changes.slice(0, AT_ONCE);
    if (!sent.length) return;
    const items = sent.map(([key, { value }]) => {
      const [driverId = "", measure = ""] = key.split(" ");
      return { driverId, measure: measure as Scored, value: value ? Number(value) : null };
    });
    save.mutate(
      { month, items },
      {
        onSuccess: (saved) => {
          queries.setQueryData(["safety", "scores", month], saved);
          const left = changes.length - sent.length;
          say(left ? `${sent.length} scores saved. Save again for the other ${left}.` : "Scores saved.");
          // What was typed while this was under way stays.
          setTyped((all) => {
            const rest = { ...all };
            for (const [key, { value }] of sent) {
              const box = rest[key];
              if (box && box.value !== value) rest[key] = { ...box, was: value };
              else delete rest[key];
            }
            return rest;
          });
        },
      },
    );
  };
  if (!may("drivers.list")) return <p className="card muted">Your role can't see drivers.</p>;
  if (!rows.length) return <p className="card muted">No drivers.</p>;
  return (
    <form className="card" onSubmit={send}>
      <div className="wide">
        <table className="scores">
          <thead>
            <tr>
              <th scope="col">Driver</th>
              {scored.map((measure) => (
                <th key={measure} scope="col" className="number">
                  {MEASURES[measure as Measure].label}
                  {measure === "idle_percent" && ", %"}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ id, name }) => (
              <tr key={id}>
                <th scope="row">{name}</th>
                {scored.map((measure) => {
                  const key = `${id} ${measure}`;
                  const { label } = MEASURES[measure as Measure];
                  const { least = 0, most, step } = SCORED[measure];
                  return (
                    <td key={measure} className="number" data-label={label}>
                      {edits ? (
                        <input
                          type="number"
                          inputMode="decimal"
                          aria-label={`${label}, ${name}`}
                          // A script can have sent what can't be typed here: only what was typed is checked.
                          {...(typed[key] ? { min: least, max: most, step } : { step: "any" })}
                          value={typed[key]?.value ?? now(key)}
                          onChange={(e) => {
                            const { value } = e.target;
                            setTyped((all) => {
                              const was = all[key]?.was ?? now(key);
                              const { [key]: _, ...rest } = all;
                              return value === was ? rest : { ...rest, [key]: { value, was } };
                            });
                          }}
                        />
                      ) : (
                        now(key)
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {save.error && (
        <p className="problem" role="alert">
          {save.error.message}
        </p>
      )}
      {crossed.length > 0 && (
        <p className="old" role="status">
          Changed by somebody else since:{" "}
          {crossed
            .slice(0, 5)
            .map(([key]) => {
              const [driverId, measure] = key.split(" ");
              const name = drivers.find(({ id }) => id === driverId)?.name;
              return `${name}, ${MEASURES[measure as Measure].label.toLowerCase()} is now ${now(key) || "blank"}`;
            })
            .join("; ")}
          . Saving replaces it.
        </p>
      )}
      {edits && (
        <div className="actions">
          <button type="submit" className="button" disabled={!changes.length || save.isPending || !online}>
            {save.isPending ? "Saving…" : "Save"}
          </button>
        </div>
      )}
    </form>
  );
}

/** What cameras, ELDs and fuel cards say of each driver in a month, typed in here or sent by a script. */
export function ScoresView() {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const { params, set } = useAsked();
  // The month that is over is the one to fill in.
  const last = addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
  const asked = params.get("month") ?? "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : last;
  const months = Array.from({ length: 13 }, (_, i) =>
    new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - i, 1))
      .toISOString()
      .slice(0, 7),
  );
  // Kept by the month, so that a look at another one loses nothing.
  const [typed, setTyped] = useState<Record<string, Boxes>>({});
  const unsaved = (one: string) => Object.keys(typed[one] ?? {}).length > 0;
  const query = useQuery({
    queryKey: ["safety", "scores", month],
    refetchInterval: useEvery(),
    queryFn: () => client.driverMeasures.list({ month }),
  });
  return (
    <>
      <search className="filters">
        <label className="field">
          Month
          <select value={month} onChange={(e) => set("month", e.target.value)}>
            {[...new Set([...months, month])].map((one) => (
              <option key={one} value={one}>
                {new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(
                  new Date(`${one}-15T12:00:00Z`),
                )}
                {unsaved(one) && " (not saved)"}
              </option>
            ))}
          </select>
        </label>
      </search>
      <Reading query={query} what="Scores">
        {query.data && (
          <ScoreTable
            key={month}
            scores={query.data}
            month={month}
            typed={typed[month] ?? {}}
            setTyped={(change) => setTyped((all) => ({ ...all, [month]: change(all[month] ?? {}) }))}
          />
        )}
      </Reading>
    </>
  );
}
