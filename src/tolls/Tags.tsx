import { useState } from "react";
import { Link } from "react-router";
import { useInstall } from "../app.js";
import { useFleetClock, useNames } from "../expenses/queries.js";
import { Outdated, openedOn } from "../save.js";
import { boxValue, here, momentOf, when } from "../time.js";
import { useBoxes } from "../ui/boxes.js";
import { Fact } from "../ui/Facts.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { say } from "../ui/Said.js";
import { Sheet, Zoned } from "../ui/Sheet.js";
import { listed } from "../ui/Table.js";
import { findHolders, holderOf } from "../ui/units.js";
import { moved, spanAt, type Tag, unitOf } from "./model.js";
import { useAccounts, useTags, useTollSave } from "./queries.js";

/** What a transponder is in now. */
export function whereIs(tag: Tag, names: Map<string, string>, now = Date.now()): string {
  const span = spanAt(tag, now);
  const unit = span && unitOf(span);
  return unit ? (names.get(unit.id) ?? (unit.kind === "truck" ? "Truck" : "Trailer")) : "";
}

/** Adds a transponder, or says that it moved. */
export function TagSheet({ accountId, tag, close }: { accountId: string; tag?: Tag; close: () => void }) {
  const { client } = useInstall().session;
  const names = useNames();
  const { zone } = useFleetClock();
  const [opened] = useState(tag);
  const [now] = useState(Date.now);
  // The last one stands, also when it only starts tomorrow.
  const last = opened?.vehicles.at(-1);
  const current = last && (!last.until || Date.parse(last.until) > now) ? unitOf(last) : undefined;
  const was = current
    ? { id: `${current.kind}:${current.id}`, label: names.get(current.id) ?? "Current" }
    : undefined;
  const [unit, setUnit] = useState<Choice | undefined>(was);
  const boxes = useBoxes({
    number: opened?.number ?? "",
    note: opened?.note ?? "",
    how: "moved",
    at: boxValue(now, zone),
  });
  const other = unit?.id !== was?.id;
  const asks = other && !!last;
  const [problem, setProblem] = useState("");
  const [guard] = useState(() => openedOn("transponder"));
  const save = useTollSave(
    async (body: { number: string; note: string | null; vehicles?: Tag["vehicles"] }, key) => {
      if (!opened) return client.tolls.createTag({ accountId, ...body }, { idempotencyKey: key });
      await guard(key, async () => {
        for await (const one of client.tolls.listTagsAll({ accountId, limit: 200 }))
          if (one.id === opened.id) return one.updatedAt !== opened.updatedAt;
        throw new Outdated("This transponder was deleted.");
      });
      return client.tolls.updateTag(opened.id, body, { idempotencyKey: key });
    },
  );
  const submit = () => {
    setProblem("");
    const held = unit && holderOf(unit);
    const to = held && {
      truckId: held.kind === "truck" ? held.id : null,
      trailerId: held.kind === "trailer" ? held.id : null,
    };
    const [day = "", time = ""] = boxes.typed("at").split("T");
    const vehicles = other
      ? moved(
          opened?.vehicles ?? [],
          to,
          asks && boxes.now.how === "moved"
            ? { at: new Date(momentOf(day, time, zone)).toISOString() }
            : "correct",
        )
      : undefined;
    if (vehicles === null)
      return setProblem("It was put in its last vehicle after that. Choose a later time.");
    save.mutate(
      { number: boxes.typed("number"), note: boxes.typed("note") || null, ...(vehicles ? { vehicles } : {}) },
      {
        onSuccess: () => {
          say(
            vehicles ? "Transponder saved. Tolls not in an expense are matched again." : "Transponder saved.",
          );
          close();
        },
      },
    );
  };
  const past = opened?.vehicles.filter((span) => span.from || span.until) ?? [];
  return (
    <Sheet
      title={opened ? `Transponder ${opened.number}` : "Add transponder"}
      submit="Save"
      busy={save.isPending}
      problem={problem || save.error?.message}
      close={close}
      onSubmit={submit}
    >
      {boxes.line("number", "Number", { required: true, most: 60 })}
      <Pick
        label="Truck or trailer"
        of="toll-unit"
        optional
        value={unit}
        onChange={setUnit}
        find={findHolders(client, ["truck", "trailer"])}
      />
      {asks && (
        <div className="pair">
          {boxes.choice("how", "Change", { moved: "Moved", correct: "Was entered wrong" })}
          {boxes.now.how === "moved" && (
            <label className="field">
              {zone === here ? "Since" : <Zoned words="Since" zone={zone} />}
              <input
                type="datetime-local"
                required
                value={boxes.now.at ?? ""}
                onChange={(e) => boxes.set("at", e.target.value)}
              />
            </label>
          )}
        </div>
      )}
      {boxes.line("note", "Note", { most: 500 })}
      {past.length > 0 && (
        <details>
          <summary>History</summary>
          <dl className="facts">
            {past.map((span) => (
              <Fact key={`${span.from} ${span.until}`} name={names.get(unitOf(span)?.id ?? "") ?? "Vehicle"}>
                {[
                  span.from && `from ${when(span.from, zone)}`,
                  span.until && `until ${when(span.until, zone)}`,
                ]
                  .filter(Boolean)
                  .join(" ")}
              </Fact>
            ))}
          </dl>
        </details>
      )}
    </Sheet>
  );
}

/** The transponders in a truck or trailer, among its other facts. */
export function TagsIn({ kind, id }: { kind: "truck" | "trailer"; id: string }) {
  const accounts = useAccounts().data;
  const tags = useTags(kind === "truck" ? { truckId: id } : { trailerId: id }, !!accounts).data ?? [];
  const inIt = tags.filter((tag) => {
    const span = spanAt(tag, Date.now());
    return span && unitOf(span)?.id === id;
  });
  return (
    <Fact name={inIt.length > 1 ? "Transponders" : "Transponder"}>
      {listed(
        inIt.map((tag) => (
          <Link key={tag.id} to={`/expenses/tolls/accounts/${tag.accountId}`}>
            {tag.number} ({accounts?.find((one) => one.id === tag.accountId)?.name})
          </Link>
        )),
      )}
    </Fact>
  );
}
