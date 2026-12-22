import { OllieApiError } from "@olliefms/sdk";
import { Link, useParams, useSearchParams } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { dayFull } from "../time.js";
import { useCan } from "../trips/queries.js";
import { Reading } from "../ui/Reading.js";
import { Opens } from "../ui/Sheets.js";
import { Again, CorrectFiling, Downloads, RecordFiling } from "./Actions.js";
import {
  cannotFile,
  dueDay,
  dueSays,
  type Figures,
  type Filing,
  isQuarter,
  newSince,
  quarterDays,
  quarterMonths,
  quarterName,
  type Return,
  returnSays,
  whole,
} from "./model.js";
import { placeName } from "./places.js";
import { useCarrierCheck, useFiling, useReturn, useSince } from "./queries.js";
import { Worries } from "./Worries.js";

const FUEL = { diesel: "Diesel", gasoline: "Gasoline" };

export function ReturnPage() {
  const { quarter = "" } = useParams();
  const [params] = useSearchParams();
  const version = Number(params.get("version") ?? 0);
  if (!isQuarter(quarter) || !Number.isInteger(version) || version < 0) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/fuel-tax/returns">Returns</Link>
      </p>
      {version ? (
        <Filed key={`${quarter}-${version}`} quarter={quarter} version={version} />
      ) : (
        <Live key={quarter} quarter={quarter} />
      )}
    </>
  );
}

function Live({ quarter }: { quarter: string }) {
  const query = useReturn(quarter, true);
  useTitle(`Fuel tax ${quarterName(quarter)}`);
  return (
    <Reading query={query} what="Return">
      {query.data && <Now shown={query.data} />}
    </Reading>
  );
}

function Now({ shown }: { shown: Return }) {
  const { quarter, status, draft, filed, versions, recomputing, changedSinceFiled } = shown;
  const { today } = useFleetClock();
  const may = useCan();
  const { title, tone } = returnSays(shown, today, useSince());
  const why = cannotFile(shown, today);
  const files = may("ifta.returns.file");
  const { from, to } = quarterDays(quarter);
  const fresh = status === "filed" && filed ? newSince(draft.warnings, filed.figures.warnings) : [];
  const check =
    status === "filed" ? draft.warnings.filter((warning) => !fresh.includes(warning)) : draft.warnings;
  return (
    <>
      <header className="top">
        <div>
          <p className="muted">
            Fuel tax, {quarterName(quarter)}, {quarterMonths(quarter)}
          </p>
          <h1 className={`say tone-${tone}`}>{title}</h1>
        </div>
        <div className="actions">
          {files && !why && status !== "filed" && (
            <Opens main sheet={(close) => <RecordFiling given={shown} close={close} />}>
              {status === "draft" ? "Record its filing" : "Record an amended filing"}
            </Opens>
          )}
          <Again from={from} to={to} />
        </div>
      </header>
      {recomputing && (
        <p className="old" role="status">
          Its miles are being worked out again, so these figures may still move.
        </p>
      )}
      {status !== "filed" && files && why && !recomputing && (
        <p className="muted">
          {why} {!draft.baseJurisdiction && <Link to="/fuel-tax">See the set-up</Link>}
        </p>
      )}
      <div className="trip">
        <div>
          {status === "changed_since_filed" && changedSinceFiled && <Changed changes={changedSinceFiled} />}
          <States figures={draft} />
          {fresh.length > 0 && (
            <section className="card list" aria-labelledby="fresh">
              <h2 id="fresh">New since it was filed</h2>
              <p className="muted">
                None of this changed the figures. It may be missing from the return you filed.
              </p>
              <Worries warnings={fresh} quarter={quarter} />
            </section>
          )}
          {check.length > 0 && (
            <section className="card list" aria-labelledby="check">
              <h2 id="check">
                {status === "filed" ? "Left as it was when filed" : "To check before filing"}
              </h2>
              <Worries warnings={check} quarter={quarter} />
            </section>
          )}
          <CarrierCheck quarter={quarter} />
        </div>
        <div>
          <Sums figures={draft} due={dueDay(quarter)} today={today} />
          {filed && <Filings latest={filed} versions={versions} quarter={quarter} />}
          <Downloads quarter={quarter} version={undefined} />
        </div>
      </div>
    </>
  );
}

/** A return as it was filed, which nothing changes. */
function Filed({ quarter, version }: { quarter: string; version: number }) {
  const query = useFiling(quarter, version);
  const { today } = useFleetClock();
  useTitle(`Fuel tax ${quarterName(quarter)}, as filed`);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  const { data } = query;
  return (
    <Reading query={query} what="Filing">
      {data && (
        <>
          <header className="top">
            <div>
              <p className="muted">
                Fuel tax, {quarterName(quarter)},{" "}
                {version > 1 ? `amendment ${version - 1}` : "the first filing"}
              </p>
              <h1>As filed {dayFull(data.filedOn, today)}</h1>
            </div>
          </header>
          <p>
            <Link to={`/fuel-tax/returns/${quarter}`}>See the return as it is now</Link>
          </p>
          <div className="trip">
            <div>
              <States figures={data.figures} />
            </div>
            <div>
              <Sums figures={data.figures} due={dueDay(quarter)} today={today} />
              <section className="card">
                <h2>The filing</h2>
                <FilingFacts filing={data} />
              </section>
              <Downloads quarter={quarter} version={version} />
            </div>
          </div>
        </>
      )}
    </Reading>
  );
}

function Sums({ figures, due, today }: { figures: Figures; due: string; today: string }) {
  const { fuel, totalMiles, gallons, tax, surcharge, totalDue, baseJurisdiction, trucks } = figures;
  return (
    <section className="card">
      <h2>In all</h2>
      <dl className="facts">
        <div>
          <dt>Trucks</dt>
          <dd>
            {trucks.length}
            {trucks.length > 0 && `: ${trucks.map(({ unitNumber }) => unitNumber).join(", ")}`}
          </dd>
        </div>
        <div>
          <dt>Miles</dt>
          <dd>{whole(totalMiles)}</dd>
        </div>
        <div>
          <dt>Gallons</dt>
          <dd>{whole(gallons)}</dd>
        </div>
        {fuel.map(({ fuelType, mpg }) => (
          <div key={fuelType}>
            <dt>Miles to the gallon{fuel.length > 1 && `, ${FUEL[fuelType].toLowerCase()}`}</dt>
            <dd>{mpg?.toFixed(2) ?? "Not known"}</dd>
          </div>
        ))}
        <div>
          <dt>Tax</dt>
          <dd>{money(tax)}</dd>
        </div>
        {surcharge !== 0 && (
          <div>
            <dt>Surcharges</dt>
            <dd>{money(surcharge)}</dd>
          </div>
        )}
        <div className="total">
          <dt>The return</dt>
          <dd>{dueSays(totalDue)}</dd>
        </div>
      </dl>
      <p className="muted">
        Due {dayFull(due, today)}
        {baseJurisdiction && ` in ${placeName(baseJurisdiction)}`}. Interest and penalties for filing late
        aren't counted.
      </p>
    </section>
  );
}

function States({ figures }: { figures: Figures }) {
  const { lines, fuel } = figures;
  if (!lines.length)
    return (
      <section className="card">
        <h2>By state</h2>
        <p className="muted">No truck on this return has miles or fuel in the quarter.</p>
      </section>
    );
  return fuel.map(({ fuelType, totalMiles, taxableMiles }) => {
    const rows = lines.filter((line) => line.fuelType === fuelType);
    const surcharged = rows.some(({ surcharge }) => surcharge !== 0);
    return (
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard can scroll it only when it is on it
      <section key={fuelType} className="card scroll" tabIndex={0} aria-labelledby={`by-${fuelType}`}>
        <h2 id={`by-${fuelType}`}>By state{fuel.length > 1 && `, ${FUEL[fuelType].toLowerCase()}`}</h2>
        <table className="sums">
          <thead>
            <tr>
              <th scope="col">State</th>
              <th scope="col">Miles</th>
              <th scope="col">Taxed miles</th>
              <th scope="col">Gallons burned</th>
              <th scope="col">Gallons bought</th>
              <th scope="col">Rate</th>
              {surcharged && <th scope="col">Surcharge</th>}
              <th scope="col">Due</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((line) => (
              <tr key={line.jurisdiction}>
                <th scope="row">{placeName(line.jurisdiction)}</th>
                <td>
                  {whole(line.totalMiles)}
                  {line.estimatedMiles > 0 && (
                    <span className="suggested">{whole(line.estimatedMiles)} estimated</span>
                  )}
                </td>
                {line.member ? (
                  <>
                    <td>{whole(line.taxableMiles)}</td>
                    <td>{whole(line.taxableGallons)}</td>
                    <td>{whole(line.taxPaidGallons)}</td>
                    <td>{line.rate === null ? "Missing" : `$${line.rate.toFixed(4)}`}</td>
                    {surcharged && <td>{money(line.surcharge)}</td>}
                    <td>{line.rate === null ? "Not known" : money(line.due)}</td>
                  </>
                ) : (
                  <td colSpan={surcharged ? 6 : 5}>Not in IFTA, so not taxed here</td>
                )}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">In all</th>
              <td>{whole(totalMiles)}</td>
              <td>{whole(taxableMiles)}</td>
              <td>{whole(rows.reduce((n, line) => n + line.taxableGallons, 0))}</td>
              <td>{whole(rows.reduce((n, line) => n + line.taxPaidGallons, 0))}</td>
              <td />
              {surcharged && <td>{money(sum(rows.map((line) => line.surcharge)))}</td>}
              <td>{money(sum(rows.map((line) => line.due)))}</td>
            </tr>
          </tfoot>
        </table>
      </section>
    );
  });
}
const sum = (amounts: number[]) =>
  amounts.reduce((total, amount) => total + Math.round(amount * 100), 0) / 100;

const signed = (n: number, said: (n: number) => string) =>
  n > 0 ? `+${said(n)}` : n < 0 ? `-${said(-n)}` : "0";

function Changed({ changes }: { changes: NonNullable<Return["changedSinceFiled"]> }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard can scroll it only when it is on it
    <section className="card scroll" tabIndex={0} aria-labelledby="changed">
      <h2 id="changed">What changed since it was filed</h2>
      <table className="sums">
        <thead>
          <tr>
            <th scope="col">State</th>
            <th scope="col">Miles</th>
            <th scope="col">Taxed miles</th>
            <th scope="col">Gallons bought</th>
            <th scope="col">Due</th>
          </tr>
        </thead>
        <tbody>
          {changes.lines.map((line) => (
            <tr key={`${line.jurisdiction}-${line.fuelType}`}>
              <th scope="row">
                {placeName(line.jurisdiction)}
                {line.fuelType === "gasoline" && ", gasoline"}
              </th>
              <td>{signed(line.totalMiles, whole)}</td>
              <td>{signed(line.taxableMiles, whole)}</td>
              <td>{signed(line.taxPaidGallons, whole)}</td>
              <td>{signed(line.due, money)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">In all</th>
            <td colSpan={3} />
            <td>{signed(changes.totalDue, money)}</td>
          </tr>
        </tfoot>
      </table>
      <p className="muted">
        Whether to amend the return is between you and your base state. If you do, record the amended filing
        here.
      </p>
    </section>
  );
}

function FilingFacts({ filing }: { filing: Filing }) {
  const { today } = useFleetClock();
  const may = useCan();
  const { filedOn, confirmation, amountPaid, notes, keepUntil } = filing;
  return (
    <>
      <dl className="facts">
        <div>
          <dt>Filed</dt>
          <dd>{dayFull(filedOn, today)}</dd>
        </div>
        <div>
          <dt>Confirmation</dt>
          <dd>{confirmation ?? "Not on record"}</dd>
        </div>
        <div>
          <dt>Paid with it</dt>
          <dd>{amountPaid === null ? "Not on record" : money(amountPaid)}</dd>
        </div>
        <div>
          <dt>Keep its records until</dt>
          <dd>{dayFull(keepUntil, today)}</dd>
        </div>
      </dl>
      {notes && <p>{notes}</p>}
      {may("ifta.returns.updateFiling") && (
        <Opens sheet={(close) => <CorrectFiling given={filing} close={close} />}>Correct the record</Opens>
      )}
    </>
  );
}

function Filings(props: { latest: Filing; versions: Return["versions"]; quarter: string }) {
  const { latest, versions, quarter } = props;
  const { today } = useFleetClock();
  return (
    <section className="card">
      <h2>{versions.length > 1 ? "The latest filing" : "The filing"}</h2>
      <FilingFacts filing={latest} />
      <ul className="plain">
        {[...versions]
          .sort((a, b) => b.version - a.version)
          .map(({ version, filedOn }) => (
            <li key={version}>
              <Link to={`/fuel-tax/returns/${quarter}?version=${version}`}>
                {version > 1 ? `Amendment ${version - 1}` : "The first filing"}, as filed{" "}
                {dayFull(filedOn, today)}
              </Link>
            </li>
          ))}
      </ul>
    </section>
  );
}

/** Trucks leased to a carrier that files for them: what it charged, against what their miles come to. */
function CarrierCheck({ quarter }: { quarter: string }) {
  const query = useCarrierCheck(quarter);
  const may = useCan();
  if (!query.data?.length) return null;
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard can scroll it only when it is on it
    <section className="card scroll" tabIndex={0} aria-labelledby="carriers">
      <h2 id="carriers">Trucks another carrier files for</h2>
      <p className="muted">
        They aren't on this return. This compares what their carrier charged for fuel tax with what their own
        miles and fuel come to.
      </p>
      <table className="sums">
        <thead>
          <tr>
            <th scope="col">Truck</th>
            <th scope="col">Comes to</th>
            <th scope="col">Charged</th>
            <th scope="col">Difference</th>
          </tr>
        </thead>
        <tbody>
          {query.data.map(({ truckId, unitNumber, expected, charged, difference, charges, figures }) => (
            <tr key={truckId}>
              <th scope="row">
                <Link to={`/fuel-tax/trucks/${truckId}?quarter=${quarter}`}>Truck {unitNumber}</Link>
                {figures.warnings.length > 0 && (
                  <p className="muted">{figures.warnings.map(({ message }) => `${message}.`).join(" ")}</p>
                )}
              </th>
              <td>{money(expected)}</td>
              <td>
                {money(charged)}
                {may("expenses.get") &&
                  charges.map(({ id, amount, incurredOn }) => (
                    <p key={id}>
                      <Link to={`/expenses/${id}`}>
                        {money(amount)}, {dayFull(incurredOn, quarterDays(quarter).to)}
                      </Link>
                    </p>
                  ))}
              </td>
              <td>
                {difference > 0
                  ? `${money(difference)} too much`
                  : difference < 0
                    ? `${money(-difference)} too little`
                    : "None"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
