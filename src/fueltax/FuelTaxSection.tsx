import { useState } from "react";
import { Link, NavLink, Route, Routes } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { useAttention, useNewerAttention } from "../attention/attention.js";
import { useRecords } from "../compliance/queries.js";
import { useFleetClock } from "../expenses/queries.js";
import { TAXED } from "../fleet/model.js";
import { money } from "../loads/model.js";
import { dayFull } from "../time.js";
import { useCan } from "../trips/queries.js";
import { Glyph } from "../ui/Glyph.js";
import { NeedRow } from "../ui/NeedRow.js";
import { Reading } from "../ui/Reading.js";
import { Opens } from "../ui/Sheets.js";
import { SetUp, TripSheetForm } from "./Actions.js";
import {
  byTruck,
  dueDay,
  dueSays,
  isQuarter,
  lateness,
  quarterBefore,
  quarterDays,
  quarterMonths,
  quarterName,
  quarterOf,
  quartersKept,
  type Return,
  returnSays,
  whole,
} from "./model.js";
import { placeName } from "./places.js";
import { useMiles, useProfile, useReturn, useReturns, useSince } from "./queries.js";
import { ReturnPage } from "./ReturnPage.js";
import { TruckPage, useQuarter } from "./TruckPage.js";
import { Worries } from "./Worries.js";

const VIEWS = { today: "This quarter", returns: "Returns", miles: "Miles" };

function Views({ view }: { view: keyof typeof VIEWS }) {
  const may = useCan();
  useTitle(view === "today" ? "Fuel tax" : `Fuel tax ${VIEWS[view].toLowerCase()}`);
  return (
    <>
      <header className="top">
        <h1>Fuel tax</h1>
        <div className="actions">
          <nav className="views" aria-label="Views">
            <NavLink to="/fuel-tax" end>
              {VIEWS.today}
            </NavLink>
            <NavLink to="/fuel-tax/returns">{VIEWS.returns}</NavLink>
            <NavLink to="/fuel-tax/miles">{VIEWS.miles}</NavLink>
          </nav>
          {may("ifta.tripSheets.create") && may("trucks.list") && view !== "returns" && (
            <Opens main={view === "miles"} sheet={(close) => <TripSheetForm close={close} />}>
              Add trip sheet
            </Opens>
          )}
        </div>
      </header>
      {view === "today" ? <Today /> : view === "returns" ? <Returns /> : <ByTruck />}
    </>
  );
}

function Today() {
  const { today } = useFleetClock();
  const now = quarterOf(today);
  const last = quarterBefore(now);
  const current = useReturn(now);
  const before = useReturn(last);
  const profile = useProfile();
  // A server from before fuel tax had a list of its own keeps it with compliance.
  const own = useNewerAttention("fuel_tax", true);
  const older = useAttention("compliance", !own);
  const attention = own ?? older;
  const records = useRecords();
  const may = useCan();
  // Older ones nobody filed are known only to the server, which tells whoever can file them.
  const owed = new Set(
    (attention.data ?? []).filter(({ kind }) => kind === "ifta_return_due").map(({ subject }) => subject.id),
  );
  if (profile.data && before.data?.status === "draft" && before.data.draft.trucks.length) owed.add(last);
  if (before.data && before.data.status !== "draft") owed.delete(last);
  const changed = before.data?.status === "changed_since_filed" ? before.data : undefined;
  const license = records.data?.records.find(({ id }) => id === profile.data?.licenseRecordId);
  const renewed = license?.renewedById && records.data?.records.find(({ id }) => id === license.renewedById);
  const due = [...owed].filter(isQuarter).sort();
  const warnings = current.data?.draft.warnings ?? [];
  return (
    <>
      <Reading query={profile} what="Fuel tax setup">
        {profile.data === null && <NotSetUp />}
      </Reading>
      <div className="today even">
        <div>
          <Reading query={attention} what="Returns to file">
            {null}
          </Reading>
          {due.length > 0 && (
            <section className="card list" aria-labelledby="due">
              <h2 id="due">
                {due.length} return{due.length === 1 ? "" : "s"} to file
              </h2>
              <ul>
                {due.map((quarter) => (
                  <Owed key={quarter} quarter={quarter} shown={quarter === last ? before.data : undefined} />
                ))}
              </ul>
            </section>
          )}
          {changed && (
            <section className="card list" aria-labelledby="changed">
              <h2 id="changed">1 filed return has changed</h2>
              <ul>
                <Owed quarter={last} shown={changed} />
              </ul>
            </section>
          )}
          <Reading query={before} what="Last quarter's return">
            {null}
          </Reading>
          <section className="card list" aria-labelledby="check">
            <h2 id="check">
              {!current.data
                ? "Issues this quarter"
                : warnings.length
                  ? `${warnings.length} issue${warnings.length === 1 ? "" : "s"} this quarter`
                  : "No issues this quarter"}
            </h2>
            <Reading query={current} what="This quarter">
              <Worries warnings={warnings} quarter={now} />
            </Reading>
          </section>
        </div>
        <div>
          <Reading query={current} what="This quarter">
            {current.data && <SoFar shown={current.data} today={today} />}
          </Reading>
          {profile.data && (
            <section className="card">
              <h2>Setup</h2>
              <dl className="facts">
                <div>
                  <dt>Base state</dt>
                  <dd>{placeName(profile.data.baseJurisdiction)}</dd>
                </div>
                <div>
                  <dt>License</dt>
                  <dd>
                    {profile.data.licenseNumber ?? "Not recorded"}
                    {profile.data.licenseExpiresOn &&
                      `, ${profile.data.licenseExpiresOn < today ? "expired" : "expires"} ${dayFull(profile.data.licenseExpiresOn, today)}`}
                  </dd>
                </div>
              </dl>
              {renewed && (
                <p className="old">
                  License renewed until {renewed.expiresOn && dayFull(renewed.expiresOn, today)}. Select the
                  new one in setup.
                </p>
              )}
              {profile.data.notes && <p>{profile.data.notes}</p>}
              {may("ifta.profile.put") && (
                <div className="actions">
                  <Opens sheet={(close) => <SetUp close={close} />}>Edit setup</Opens>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function NotSetUp() {
  const may = useCan();
  return (
    <section className="card">
      <h2>Fuel tax isn't set up</h2>
      <p>Quarterly IFTA returns, from truck positions and fuel expenses.</p>
      {may("ifta.profile.put") ? (
        <Opens main sheet={(close) => <SetUp close={close} />}>
          Set up
        </Opens>
      ) : (
        <p className="muted">A user with fuel tax access must set it up.</p>
      )}
    </section>
  );
}

function Owed({ quarter, shown }: { quarter: string; shown: Return | undefined }) {
  const { today } = useFleetClock();
  const since = useSince();
  const amend = shown?.status === "changed_since_filed";
  const { title, tone } = shown ? returnSays(shown, today, since) : lateness(quarter, today);
  const check = shown?.draft.warnings.length ?? 0;
  return (
    <NeedRow
      to={`/fuel-tax/returns/${quarter}`}
      title={`${quarterName(quarter)}: ${title.charAt(0).toLowerCase()}${title.slice(1)}`}
      tone={tone}
      facts={[
        !amend && `For ${quarterMonths(quarter)}, due ${dayFull(dueDay(quarter), today)}.`,
        shown && !amend && `${dueSays(shown.draft.totalDue)} so far.`,
        check > 0 && `${check} issue${check === 1 ? "" : "s"} to check.`,
      ]}
    />
  );
}

function SoFar({ shown, today }: { shown: Return; today: string }) {
  const { quarter, draft, recomputing } = shown;
  const rates = draft.warnings.filter(({ code }) => code === "missing_rate").length;
  const states = [...draft.lines].sort((a, b) => Math.abs(b.due) - Math.abs(a.due)).slice(0, 6);
  return (
    <section className="card">
      <h2>
        <Link to={`/fuel-tax/returns/${quarter}`}>{quarterName(quarter)} so far</Link>
      </h2>
      {recomputing && <p className="old">Recalculating miles.</p>}
      <dl className="facts">
        <div>
          <dt>Miles</dt>
          <dd>{whole(draft.totalMiles)}</dd>
        </div>
        <div>
          <dt>Gallons</dt>
          <dd>{whole(draft.gallons)}</dd>
        </div>
        {draft.fuel.map(({ fuelType, mpg }) => (
          <div key={fuelType}>
            <dt>MPG{draft.fuel.length > 1 && `, ${fuelType}`}</dt>
            <dd>{mpg?.toFixed(2) ?? "Unknown"}</dd>
          </div>
        ))}
        <div className="total">
          <dt>Tax to date</dt>
          <dd>{dueSays(draft.totalDue)}</dd>
        </div>
        <div>
          <dt>Return due</dt>
          <dd>{dayFull(dueDay(quarter), today)}</dd>
        </div>
      </dl>
      {rates > 0 && (
        <p className="old">
          {rates === 1 ? "A tax rate is" : `${rates} tax rates are`} missing: total is incomplete.
        </p>
      )}
      {states.length > 0 && (
        <>
          <h3>By state</h3>
          <dl className="facts sums">
            {states.map((line) => (
              <div key={`${line.jurisdiction}-${line.fuelType}`}>
                <dt>
                  {placeName(line.jurisdiction)}
                  {draft.fuel.length > 1 && `, ${line.fuelType}`}
                </dt>
                <dd>
                  {!line.member
                    ? "Non-IFTA"
                    : line.rate === null
                      ? "Rate missing"
                      : line.due < 0
                        ? dueSays(line.due)
                        : money(line.due)}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}

const YEAR = 4;
function Returns() {
  const { today } = useFleetClock();
  const [shown, setShown] = useState(YEAR + 1);
  const all = quartersKept(today);
  const quarters = all.slice(0, shown);
  const returns = useReturns(quarters);
  return (
    <section className="card list" aria-labelledby="returns">
      <h2 id="returns">Returns by quarter</h2>
      <ul>
        {quarters.map((quarter, i) => {
          const query = returns[i];
          if (!query) return null;
          return (
            <li key={quarter}>
              <div className="split">
                <h3>
                  <Link to={`/fuel-tax/returns/${quarter}`}>{quarterName(quarter)}</Link>
                </h3>
                {query.data && (
                  <span className="amount">
                    {query.data.draft.lines.length ? dueSays(query.data.draft.totalDue) : "No miles or fuel"}
                  </span>
                )}
              </div>
              <p className="muted">{quarterMonths(quarter)}</p>
              <Reading query={query} what={`The return for ${quarterName(quarter)}`}>
                {query.data && <Standing shown={query.data} today={today} />}
              </Reading>
            </li>
          );
        })}
      </ul>
      {shown < all.length && (
        <button type="button" className="button quiet" onClick={() => setShown(shown + YEAR)}>
          <Glyph>Show earlier year</Glyph>
        </button>
      )}
    </section>
  );
}
function Standing({ shown, today }: { shown: Return; today: string }) {
  const { title, tone } = returnSays(shown, today, useSince());
  return <p className={`say tone-${tone}`}>{title}</p>;
}

function ByTruck() {
  const { quarter, box } = useQuarter();
  const { from, to } = quarterDays(quarter);
  const query = useMiles(from, to);
  const trucks = byTruck(query.data ?? []);
  return (
    <>
      <search className="filters">{box}</search>
      <Reading query={query} what="Miles">
        <section className="card scroll">
          <h2>Miles by truck, {quarterName(quarter)}</h2>
          {trucks.length ? (
            <table className="sums">
              <thead>
                <tr>
                  <th scope="col">Truck</th>
                  <th scope="col">Miles</th>
                  <th scope="col">From trip sheets</th>
                  <th scope="col">Top state</th>
                </tr>
              </thead>
              <tbody>
                {trucks.map((truck) => (
                  <tr key={truck.truckId}>
                    <th scope="row">
                      <Link to={`/fuel-tax/trucks/${truck.truckId}?quarter=${quarter}`}>
                        Truck {truck.unitNumber}
                      </Link>
                      {truck.coverage !== "own" && <p className="muted">{TAXED[truck.coverage]}</p>}
                    </th>
                    <td>
                      {whole(truck.miles)}
                      {truck.estimated >= 1 && (
                        <span className="suggested">{whole(truck.estimated)} estimated</span>
                      )}
                    </td>
                    <td>{whole(truck.bySheet)}</td>
                    <td>
                      {truck.states
                        .slice(0, 3)
                        .map((state) => placeName(state.jurisdiction))
                        .join(", ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">No miles this quarter.</p>
          )}
        </section>
      </Reading>
    </>
  );
}

export function FuelTaxSection() {
  return (
    <Routes>
      <Route index element={<Views view="today" />} />
      <Route path="returns" element={<Views view="returns" />} />
      <Route path="miles" element={<Views view="miles" />} />
      <Route path="returns/:quarter" element={<ReturnPage />} />
      <Route path="trucks/:id" element={<TruckPage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
