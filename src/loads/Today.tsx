import { useMemo } from "react";
import { useMe } from "../app.js";
import { type Item, useAttention } from "../attention/attention.js";
import { isOn } from "../features/model.js";
import { DAY, dayOf, midnight } from "../time.js";
import { useCan, useNow, useOpenTrips } from "../trips/queries.js";
import { NothingNext } from "../trips/Today.js";
import { NeedRow } from "../ui/NeedRow.js";
import { Reading } from "../ui/Reading.js";
import { LoadActions } from "./Actions.js";
import { type Load, loadStill, loadWords, phaseOf, startOf } from "./model.js";
import { NEWEST, useLoadsBetween, useUndated } from "./queries.js";
import { LoadRows } from "./Rows.js";

const AROUND = 7;

/** The first item about each load. */
export const byLoad = (items: Item[]): Map<string, Item> =>
  new Map([...items].reverse().map((item) => [item.subject.id, item]));

export function Today() {
  const now = useNow();
  const today = midnight(dayOf(now));
  const query = useLoadsBetween(today - AROUND * DAY, today + (AROUND + 1) * DAY, ["open"]);
  return (
    <Reading query={query} what="Loads">
      {query.data && <Board loads={query.data.loads} more={query.data.more} now={now} />}
    </Reading>
  );
}

function Board({ loads, more, now }: { loads: Load[]; more: boolean; now: number }) {
  const attention = useAttention("loads");
  const undated = useUndated();
  const trips = useOpenTrips();
  const may = useCan();
  const bills = isOn(useMe(), "invoicing");
  const byId = useMemo(() => new Map(loads.map((load) => [load.id, load])), [loads]);
  const items = (attention.data ?? []).filter((item) => {
    const load = byId.get(item.subject.id);
    return !load || loadStill(item, load);
  });
  const about = byLoad(items);
  const sorted = [...loads].sort((a, b) => (startOf(a) ?? 0) - (startOf(b) ?? 0));
  // One with no booked times is among the dated ones too when its trip expects to get there.
  const others = (undated.data ?? []).filter((load) => !byId.has(load.id));
  const inPhase = (...phases: string[]) => sorted.filter((load) => phases.includes(phaseOf(load)));
  return (
    <>
      {more && <p className="old">Not all loads are shown.</p>}
      <div className="today">
        <div>
          <section className="card list" aria-labelledby="needs">
            <h2 id="needs">
              {items.length
                ? `${items.length} need${items.length === 1 ? "s" : ""} attention`
                : !attention.data
                  ? "Needs attention"
                  : "Nothing needs attention"}
            </h2>
            <Reading query={attention} what="Needs attention">
              <ul>
                {items.map((item) => {
                  const load = byId.get(item.subject.id);
                  const { title, tone, more: why } = loadWords(item, load, now);
                  return (
                    <NeedRow
                      key={item.key}
                      to={`/loads/${item.subject.id}`}
                      title={title}
                      tone={tone}
                      facts={[
                        [!title.startsWith(item.subject.label) && item.subject.label, load?.customer?.name]
                          .filter(Boolean)
                          .join(", ")
                          .replace(/.$/, "$&."),
                        why,
                      ]}
                    >
                      <LoadActions
                        id={item.subject.id}
                        number={item.subject.label}
                        load={load}
                        about={item}
                      />
                    </NeedRow>
                  );
                })}
              </ul>
            </Reading>
          </section>
          {may("trucks.list") && trips.data && <NothingNext trips={trips.data.trips} />}
        </div>
        <div>
          <LoadRows
            title="Unassigned"
            loads={inPhase("uncovered")}
            now={now}
            items={about}
            empty="No unassigned loads in the next 7 days."
          />
          <LoadRows title="In transit" loads={inPhase("moving")} now={now} items={about} />
          <LoadRows title="Awaiting pickup" loads={inPhase("planned")} now={now} items={about} />
          <LoadRows
            title={bills ? "Delivered, not invoiced (7 days)" : "Delivered (7 days)"}
            loads={inPhase("delivered")}
            now={now}
            items={about}
          />
          <LoadRows
            title="No dates"
            loads={others.filter((load) => phaseOf(load) !== "extra")}
            now={now}
            note={`Newest ${NEWEST} open loads only.`}
          />
          <LoadRows
            title={bills ? "Billing only, not invoiced" : "Billing only"}
            loads={[...inPhase("extra"), ...others.filter((load) => phaseOf(load) === "extra")]}
            now={now}
            items={about}
            note={`Newest ${NEWEST} open loads only.`}
          />
        </div>
      </div>
    </>
  );
}
