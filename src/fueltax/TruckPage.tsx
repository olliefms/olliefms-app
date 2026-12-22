import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { useFleetClock, useNames } from "../expenses/queries.js";
import { TAXED } from "../fleet/model.js";
import { plain } from "../problem.js";
import { clock, dayFull } from "../time.js";
import { useCan, useHolds } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { download } from "../ui/download.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { Again, ChangeSheet, TripSheetForm } from "./Actions.js";
import {
  byTruck,
  checkSays,
  isQuarter,
  miles,
  quarterDays,
  quarterName,
  quarterOf,
  quartersKept,
  type TripSheet,
  type TruckDay,
  toCheck,
  truckName,
  whole,
} from "./model.js";
import { placeName } from "./places.js";
import { READS, useDays, useMiles, useRecomputing, useTripSheets } from "./queries.js";

/** Which quarter a page is about: the one in its address, else this one. */
export function useQuarter() {
  const { params, set } = useAsked();
  const { today } = useFleetClock();
  const now = quarterOf(today);
  const asked = params.get("quarter") ?? "";
  const quarter = isQuarter(asked) ? asked : now;
  const back = quartersKept(today);
  const box = (
    <label className="field">
      Quarter
      <select value={quarter} onChange={(e) => set("quarter", e.target.value)}>
        {!back.includes(quarter) && <option value={quarter}>{quarterName(quarter)}</option>}
        {back.map((name) => (
          <option key={name} value={name}>
            {quarterName(name)}
          </option>
        ))}
      </select>
    </label>
  );
  return { quarter, today, box };
}

export function TruckPage() {
  const { id = "" } = useParams();
  const { quarter, today, box } = useQuarter();
  const { from, to } = quarterDays(quarter);
  const may = useCan();
  const sum = useMiles(from, to, id);
  const [mine] = byTruck(sum.data ?? []);
  const known = truckName(useNames(), id);
  const days = useDays(id, from, to);
  const sheets = useTripSheets(id, from, to);
  // Somebody who may not read trucks learns the number from the miles or the sheets.
  const unit = mine?.unitNumber ?? sheets.data?.[0]?.unitNumber;
  const name = unit ? `Truck ${unit}` : known;
  const truck = { id, name };
  useTitle(`${name}'s miles`);
  const recomputing = useRecomputing(quarter);
  return (
    <>
      <p>
        <Link to={`/fuel-tax/miles?quarter=${quarter}`}>Miles by truck</Link>
      </p>
      <header className="top">
        <h1>{name}'s miles</h1>
        {may("ifta.tripSheets.create") && (
          <Opens main sheet={(close) => <TripSheetForm truck={truck} close={close} />}>
            Enter a trip sheet
          </Opens>
        )}
      </header>
      <search className="filters">{box}</search>
      {recomputing && (
        <p className="old" role="status">
          Miles in this quarter are being worked out again, so these may still move.
        </p>
      )}
      <div className="trip">
        <Reading query={days} what="Days">
          {days.data && <Days days={days.data} truck={truck} today={today} />}
        </Reading>
        <div>
          <Reading query={sum} what="Miles by state">
            <section className="card">
              <h2>By state</h2>
              {mine ? (
                <>
                  <dl className="facts">
                    {mine.states.map((state) => (
                      <div key={state.jurisdiction}>
                        <dt>{placeName(state.jurisdiction)}</dt>
                        <dd>
                          {whole(state.miles)}
                          {state.exemptMiles > 0 && `, ${whole(state.exemptMiles)} not taxed`}
                        </dd>
                      </div>
                    ))}
                    <div className="total">
                      <dt>In all</dt>
                      <dd>{whole(mine.miles)}</dd>
                    </div>
                  </dl>
                  {mine.coverage !== "own" && <p className="old">{NOT_OURS[mine.coverage]}</p>}
                </>
              ) : (
                <p className="muted">No miles in this quarter.</p>
              )}
            </section>
          </Reading>
          <Reading query={sheets} what="Trip sheets">
            {!!sheets.data?.length && <SheetRows sheets={sheets.data} today={today} />}
          </Reading>
          <section className="card">
            <h2>From positions</h2>
            <div className="actions">
              <Again from={from} to={to} truck={truck} />
              <Positions truck={truck} quarter={quarter} />
            </div>
            {!may("ifta.recomputeDistance") && !may("positions.latest") && (
              <p className="muted">The server works these miles out every hour.</p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
const NOT_OURS = {
  carrier: `Fuel tax for it is filed by the carrier it is leased to, so these miles aren't on your return.`,
  none: `Its fuel tax is set to "${TAXED.none}", so these miles aren't on your return.`,
};

/** A day's states, the most miles first: "TN 212, AR 40". */
const statesSay = (day: TruckDay) =>
  [...day.jurisdictions]
    .sort((a, b) => b.miles - a.miles)
    .map((state) => `${placeName(state.jurisdiction)} ${whole(state.miles)}`)
    .join(", ");

function Days(props: { days: TruckDay[]; truck: { id: string; name: string }; today: string }) {
  const { truck, today } = props;
  const [params, setParams] = useSearchParams();
  const only = params.get("check") === "yes";
  const all = [...props.days].reverse();
  const check = all.filter(toCheck);
  const days = only ? check : all;
  return (
    <section className="card list" aria-labelledby="days">
      <div className="split">
        <h2 id="days">Day by day</h2>
        {check.length > 0 && (
          <label>
            <input
              type="checkbox"
              checked={only}
              onChange={(e) =>
                setParams(
                  (was) => {
                    if (e.target.checked) was.set("check", "yes");
                    else was.delete("check");
                    return was;
                  },
                  { replace: true },
                )
              }
            />
            Only the {check.length} to check
          </label>
        )}
      </div>
      {!days.length && (
        <p className="muted">
          {only
            ? "Nothing is left to check."
            : "No positions in this quarter. Miles from trip sheets are listed with the sheets."}
        </p>
      )}
      <ul>
        {days.map((day) => (
          <Day key={day.day} day={day} truck={truck} today={today} />
        ))}
      </ul>
    </section>
  );
}

function Day({ day, truck, today }: { day: TruckDay; truck: { id: string; name: string }; today: string }) {
  const may = useCan();
  const { zone } = useFleetClock();
  const said = dayFull(day.day, today);
  const { tripSheetId, crossings } = day;
  return (
    <li>
      <div className="split">
        <strong>{said}</strong>
        <span className="amount">{day.source === "gps" ? miles(day.miles) : "Trip sheet"}</span>
      </div>
      {day.source === "gps" ? (
        <p className="muted">{statesSay(day) || "It didn't move."}</p>
      ) : (
        <p className="muted">
          The trip sheet counts for this day.
          {day.miles > 0 && ` Its positions say ${miles(day.miles)}: ${statesSay(day)}.`}
        </p>
      )}
      {toCheck(day) && <p className="suggested left">{checkSays(day)}</p>}
      {crossings.length > 0 && (
        <details>
          <summary>
            {crossings.length} border{crossings.length === 1 ? "" : "s"} crossed
          </summary>
          <ul className="plain">
            {crossings.map((crossing, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a day's crossings only ever come whole, in order
              <li key={i}>
                {placeName(crossing.from)} to {placeName(crossing.to)}
                {crossing.at && `, ${crossing.estimated ? "about " : ""}${clock(crossing.at, zone)}`}
                {crossing.odometer !== null && `, odometer ${whole(crossing.odometer)}`}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="actions">
        {day.source === "gps" && may("ifta.tripSheets.create") && (
          <Opens about={said} sheet={(close) => <TripSheetForm truck={truck} day={day} close={close} />}>
            Correct
          </Opens>
        )}
        {tripSheetId && may("ifta.tripSheets.update") && (
          <Opens about={`for ${said}`} sheet={(close) => <ChangeSheet id={tripSheetId} close={close} />}>
            Change the trip sheet
          </Opens>
        )}
      </div>
    </li>
  );
}

function SheetRows({ sheets, today }: { sheets: TripSheet[]; today: string }) {
  const { client } = useInstall().session;
  const may = useCan();
  const daysSay = ({ startOn, endOn }: TripSheet) =>
    startOn === endOn ? dayFull(startOn, today) : `${dayFull(startOn, today)} to ${dayFull(endOn, today)}`;
  const live = sheets.filter(({ archived }) => !archived);
  const aside = sheets.filter(({ archived }) => archived);
  const row = (sheet: TripSheet) => {
    const said = daysSay(sheet);
    const { archived } = sheet;
    return (
      <li key={sheet.id}>
        <div className="split">
          <strong>{said}</strong>
          <span className="amount">{miles(sheet.miles)}</span>
        </div>
        <p className="muted">
          {sheet.lines.map((line) => `${placeName(line.jurisdiction)} ${whole(line.miles)}`).join(", ")}
          {sheet.route && `. ${sheet.route}`}
          {sheet.notes && `. ${sheet.notes}`}
        </p>
        {may("ifta.tripSheets.update") && (
          <div className="actions">
            {!archived && (
              <Opens about={`, ${said}`} sheet={(close) => <ChangeSheet id={sheet.id} close={close} />}>
                Change
              </Opens>
            )}
            <Opens
              about={`, ${said}`}
              sheet={(close) => (
                <Sure
                  reads={READS}
                  title={archived ? "Count this trip sheet again?" : "Set this trip sheet aside?"}
                  submit={archived ? "Count it" : "Set it aside"}
                  dismiss="Leave it"
                  words={
                    archived
                      ? `Its miles count for ${said} in place of what positions say.`
                      : `For ${said}, what positions say counts again. The sheet is kept, and can be counted again.`
                  }
                  done={archived ? "The trip sheet counts again." : "The trip sheet is set aside."}
                  change={(idempotencyKey) =>
                    client.ifta.tripSheets.update(sheet.id, { archived: !archived }, { idempotencyKey })
                  }
                  close={close}
                />
              )}
            >
              {archived ? "Count it again" : "Set aside"}
            </Opens>
          </div>
        )}
      </li>
    );
  };
  return (
    <section className="card list" aria-labelledby="sheets">
      <h2 id="sheets">Trip sheets</h2>
      {live.length ? <ul>{live.map(row)}</ul> : <p className="muted">None counts in this quarter.</p>}
      {aside.length > 0 && (
        <details>
          <summary>{aside.length} set aside</summary>
          <ul>{aside.map(row)}</ul>
        </details>
      )}
    </section>
  );
}

/** Every position of the quarter, as an auditor may ask for them. */
function Positions({ truck, quarter }: { truck: { id: string; name: string }; quarter: string }) {
  const { client } = useInstall().session;
  const online = useOnline();
  const holds = useHolds();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  if (!holds("positions:read")) return null;
  const get = async () => {
    setProblem("");
    setBusy(true);
    try {
      await download(client.ifta.truckPositionsCsv(truck.id, { quarter }), `${truck.name} ${quarter}.csv`);
    } catch (e) {
      setProblem(plain(e, "They can't be downloaded."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="button quiet" disabled={!online || busy} onClick={get}>
        <Glyph>{busy ? "Downloading…" : "Download its positions"}</Glyph>
      </button>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}
