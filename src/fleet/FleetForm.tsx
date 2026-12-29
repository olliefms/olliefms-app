import type { OllieClient } from "@olliefms/sdk";
import { type FormEvent, type ReactNode, useState } from "react";
import { useNavigate } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { OpenBonuses } from "../pay/OpenBonuses.js";
import { FleetPayEffect } from "../pay/Plans.js";
import { openedOn } from "../save.js";
import { useOn } from "../trips/queries.js";
import { useFleets } from "./groups.js";
import {
  type Box,
  begun,
  boxesOf,
  changes,
  type Draft,
  type Driver,
  draftOf,
  FORMS,
  fleetPath,
  type Group,
  type Kind,
  nameOf,
  STARTS,
  type Thing,
  WHOLE,
} from "./model.js";
import { readOne, useFleetSave, useTerminals } from "./queries.js";

const NEW: Record<Kind, string> = { truck: "New truck", trailer: "New trailer", driver: "New driver" };

type Changed = Record<string, unknown>;
/** The boxes are named by the server's own fields, which the three kinds don't share. */
const create = (client: OllieClient, kind: Kind, body: Changed, idempotencyKey: string): Promise<Thing> =>
  client[`${kind}s`].create(body as never, { idempotencyKey });
const update = (client: OllieClient, kind: Kind, id: string, body: Changed, idempotencyKey: string) =>
  client[`${kind}s`].update(id, body as never, { idempotencyKey }) as Promise<Thing>;

/** A new truck, trailer or driver, or a change to one: only what is changed here is sent. */
export function FleetForm({ kind, thing: given }: { kind: Kind; thing?: Thing }) {
  // As it was when opened: what others change meanwhile must not be written over.
  const [thing] = useState(given);
  const { client } = useInstall().session;
  const on = useOn();
  const go = useNavigate();
  const online = useOnline();
  const terminals = useTerminals();
  const title = thing ? `Edit ${nameOf(kind, thing)}` : NEW[kind];
  useTitle(title);
  const [boxes] = useState(() =>
    boxesOf(kind).filter(
      // What this person isn't shown is left out by the server, and isn't theirs to write over.
      ({ name }) => !thing || (name.split(".")[0] as string) in thing,
    ),
  );
  const [was] = useState(() => draftOf(boxes, thing));
  const [now, setNow] = useState<Draft>(() => (thing ? withStarts(was) : { ...was, ...STARTS[kind] }));
  const [guard] = useState(() => openedOn(kind));
  const save = useFleetSave(async (body: Changed, idempotencyKey) => {
    if (!thing) return create(client, kind, body, idempotencyKey);
    await guard(idempotencyKey, async () => {
      const theirs = changes(boxes, draftOf(boxes, await readOne(client, kind, thing.id)), was);
      return Object.keys(theirs).some((name) => name in body);
    });
    return update(client, kind, thing.id, body, idempotencyKey);
  });
  const back = thing ? fleetPath(kind, thing.id) : `/fleet/${kind}s`;
  const send = (e: FormEvent) => {
    e.preventDefault();
    const body = changes(boxes, now, was);
    if (thing && !Object.keys(body).length) return go(back);
    save.mutate(body, { onSuccess: (saved) => go(fleetPath(kind, saved.id)) });
  };
  const set = (name: string, value: string) => setNow((all) => ({ ...all, [name]: value }));
  const shown = new Set(
    boxes.map(({ name }) => name).filter((name) => name !== "iftaCoverage" || on("ifta")),
  );
  const groups = FORMS[kind]
    .map(({ title, boxes }) => ({ title, boxes: boxes.filter(({ name }) => shown.has(name)) }))
    .filter(({ boxes }) => boxes.length);
  const home = now.terminalId ?? "";
  const bases = (terminals.data ?? []).filter((t) => !t.archived || t.id === home);
  const group = now.fleetId ?? "";
  const fleets = (useFleets().data ?? []).filter((one) => !one.archived || one.id === group);
  return (
    <>
      <h1>{title}</h1>
      <form className="form" onSubmit={send}>
        <Boxes groups={groups} now={now} set={set}>
          {(bases.length > 0 || home) && (
            <label className="field">
              Home terminal
              <select value={home} onChange={(e) => set("terminalId", e.target.value)}>
                <option value="">{thing ? "None" : "Default"}</option>
                {home && !bases.some(({ id }) => id === home) && <option value={home}>Current</option>}
                {bases.map(({ id, name, archived }) => (
                  <option key={id} value={id}>
                    {name}
                    {archived && ", no longer used"}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(fleets.length > 0 || group) && shown.has("fleetId") && (
            <label className="field">
              Fleet
              <select value={group} onChange={(e) => set("fleetId", e.target.value)}>
                <option value="">None</option>
                {group && !fleets.some(({ id }) => id === group) && <option value={group}>Current</option>}
                {fleets.map(({ id, name, archived }) => (
                  <option key={id} value={id}>
                    {name}
                    {archived && ", archived"}
                  </option>
                ))}
              </select>
            </label>
          )}
        </Boxes>
        {thing && kind === "driver" && group !== (was.fleetId ?? "") && (
          <>
            <FleetPayEffect drivers={[thing as Driver]} fleetId={group} />
            <OpenBonuses move />
          </>
        )}
        {save.error && (
          <p className="problem" role="alert">
            {save.error.message}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button" disabled={save.isPending || !online}>
            {save.isPending ? "Saving…" : thing ? "Save changes" : `Add ${kind}`}
          </button>
          <button type="button" className="button quiet" onClick={() => go(back)}>
            Cancel
          </button>
        </div>
      </form>
    </>
  );
}

/** The boxes of a form, in their groups. What is passed inside goes with the first group. */
export function Boxes(props: {
  groups: Group[];
  now: Draft;
  set: (name: string, value: string) => void;
  children?: ReactNode;
}) {
  const { groups, now, set, children } = props;
  return groups.map(({ title, boxes }, i) => (
    <fieldset key={title} className="card">
      <legend>{title}</legend>
      <div className={boxes[0]?.kind === "area" ? undefined : "pair"}>
        {boxes.map((box) => (
          <OneBox
            key={box.name}
            box={box}
            value={now[box.name] ?? ""}
            needed={neededNow(box, now)}
            set={(value) => set(box.name, value)}
          />
        ))}
        {i === 0 && children}
      </div>
    </fieldset>
  ));
}

/** Someone with no address yet is asked for one in this country first. */
export const withStarts = (was: Draft): Draft =>
  "mailingAddress.country" in was && !was["mailingAddress.country"]
    ? { ...was, "mailingAddress.country": "US" }
    : was;

function neededNow(box: Box, now: Draft): boolean {
  const [whole = "", part] = box.name.split(".");
  return !!box.required || (!!part && !!WHOLE[whole]?.includes(part) && begun(now, whole));
}

function OneBox(props: { box: Box; value: string; needed: boolean; set: (value: string) => void }) {
  const { box, value, needed, set } = props;
  const { label, kind = "line", options = [] } = box;
  if (kind === "letters")
    return (
      <fieldset className="ticks">
        <legend>{label}</legend>
        {options.map(([letter, name]) => (
          <label key={letter}>
            <input
              type="checkbox"
              checked={value.includes(letter)}
              onChange={(e) =>
                // Kept in the list's own order, so that ticking a box twice changes nothing.
                set(
                  options
                    .map(([l]) => l)
                    .filter((l) => (l === letter ? e.target.checked : value.includes(l)))
                    .join(""),
                )
              }
            />
            {letter}, {name.toLowerCase()}
          </label>
        ))}
      </fieldset>
    );
  if (kind === "area")
    return (
      <label className="field">
        {label}
        <textarea rows={4} maxLength={box.most} value={value} onChange={(e) => set(e.target.value)} />
      </label>
    );
  if (kind === "choice" || kind === "yesno")
    return (
      <label className="field">
        {label}
        <select required={needed} value={value} onChange={(e) => set(e.target.value)}>
          {(kind === "yesno" ? YES_NO : options).map(([v, words]) => (
            <option key={v} value={v}>
              {words}
            </option>
          ))}
        </select>
      </label>
    );
  return (
    <label className="field">
      {label}
      <input
        type={kind === "number" || kind === "date" ? kind : (box.type ?? "text")}
        required={needed}
        maxLength={box.most}
        min={box.min}
        max={box.max}
        step={box.step}
        pattern={box.pattern}
        title={box.hint}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
const YES_NO = [
  ["", "Not set"],
  ["yes", "Yes"],
  ["no", "No"],
] as const;
