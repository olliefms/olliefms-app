import { useState } from "react";
import { Link, NavLink, Route, Routes } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { useAttention } from "../attention/attention.js";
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
          <nav className="views" aria-label="What to look at">
            <NavLink to="/fuel-tax" end>
              {VIEWS.today}
            </NavLink>
            <NavLink to="/fuel-tax/returns">{VIEWS.returns}</NavLink>
            <NavLink to="/fuel-tax/miles">{VIEWS.miles}</NavLink>
          </nav>
          {may("ifta.tripSheets.create") && may("trucks.list") && view !== "returns" && (
            <Opens main={view === "miles"} sheet={(close) => <TripSheetForm close={close} />}>
              Enter a trip sheet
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
  const attention = useAttention("compliance");
  const records = useRecords();
  const may = useCan();
  // Older ones nobody filed are known only to the server, which tells whoever can file them.
  const owed = new Set(
    (attention.data ?? []).filter(({ kind }) => kind === "ifta_return_due").map(({ subject }) => subject.id),
  );
  if (profile.data && before.data?.status === "draft" && before.data.draft.trucks.length) owed.add(last);
  if (before.data && before.data.status !== "draft") owed.delete(last);
  const changed = before.data?.status === "changed_since_filed" ? before.data : undefined;
  const licence = records.data?.records.find(({ id }) => id === profile.data?.licenseRecordId);
  const renewed = licence?.renewedById && records.data?.records.find(({ id }) => id === licence.renewedById);
  const due = [...owed].filter(isQuarter).sort();
  const warnings = current.data?.draft.warnings ?? [];
  return (
    <>
      <Reading query={profile} what="Fuel tax set-up">
        {profile.data === null && <NotSetUp />}
      </Reading>
      <div className="today even">
        <div>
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
                ? "To put right this quarter"
                : warnings.length
                  ? `${warnings.length} thing${warnings.length === 1 ? "" : "s"} to put right this quarter`
                  : "Nothing to put right this quarter"}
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
              <h2>Your set-up</h2>
              <dl className="facts">
                <div>
                  <dt>Base state</dt>
                  <dd>{placeName(profile.data.baseJurisdiction)}</dd>
                </div>
                <div>
                  <dt>Licence</dt>
                  <dd>
                    {profile.data.licenseNumber ?? "Not on record"}
                    {profile.data.licenseExpiresOn &&
                      `, ${profile.data.licenseExpiresOn < today ? "ran" : "runs"} out ${dayFull(profile.data.licenseExpiresOn, today)}`}
                  </dd>
                </div>
              </dl>
              {renewed && (
                <p className="old">
                  This licence is renewed until {renewed.expiresOn && dayFull(renewed.expiresOn, today)}.
                  Choose the new one in the set-up.
                </p>
              )}
              {profile.data.notes && <p>{profile.data.notes}</p>}
              {may("ifta.profile.put") && (
                <div className="actions">
                  <Opens sheet={(close) => <SetUp close={close} />}>Change the set-up</Opens>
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
      <h2>Fuel tax isn't set up yet</h2>
      <p>
        Trucks over 26,000 lb, or with three axles or more, that cross state lines need an IFTA return each
        quarter. Once it is set up, each truck's miles by state are worked out from its positions, and fuel
        comes from your expenses.
      </p>
      {may("ifta.profile.put") ? (
        <Opens main sheet={(close) => <SetUp close={close} />}>
          Set it up
        </Opens>
      ) : (
        <p className="muted">Ask whoever keeps your permits to set it up.</p>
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
        check > 0 && `${check} thing${check === 1 ? "" : "s"} to check first.`,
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
      {recomputing && <p className="old">Its miles are being worked out again.</p>}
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
            <dt>Miles to the gallon{draft.fuel.length > 1 && `, ${fuelType}`}</dt>
            <dd>{mpg?.toFixed(2) ?? "Not known"}</dd>
          </div>
        ))}
        <div className="total">
          <dt>The tax so far</dt>
          <dd>{dueSays(draft.totalDue)}</dd>
        </div>
      </dl>
      {rates > 0 && (
        <p className="old">
          {rates === 1 ? "A tax rate is" : `${rates} tax rates are`} missing, so this isn't the whole sum.
        </p>
      )}
      {states.length > 0 && (
        <>
          <h3>Where it comes from</h3>
          <dl className="facts">
            {states.map((line) => (
              <div key={`${line.jurisdiction}-${line.fuelType}`}>
                <dt>
                  {placeName(line.jurisdiction)}
                  {draft.fuel.length > 1 && `, ${line.fuelType}`}
                </dt>
                <dd>{!line.member ? "Not taxed" : line.rate === null ? "No rate yet" : money(line.due)}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <p className="muted">
        Due {dayFull(dueDay(quarter), today)}. A minus means more tax was paid at the pump there than the
        miles call for.
      </p>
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
      <h2 id="returns">Returns, by quarter</h2>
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
          <Glyph>Show an earlier year</Glyph>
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
                  <th scope="col">By trip sheet</th>
                  <th scope="col">Most of them in</th>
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
            <p className="muted">No truck has miles in this quarter.</p>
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
