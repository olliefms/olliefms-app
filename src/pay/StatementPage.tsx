import { OllieApiError, reach } from "@olliefms/sdk";
import { Link, useParams } from "react-router";
import { NotFound, useMe, useTitle } from "../app.js";
import { money } from "../loads/model.js";
import { dayFull, dayOf, when } from "../time.js";
import { useCan, useNow } from "../trips/queries.js";
import { Reading } from "../ui/Reading.js";
import { FillIn, Hold, StatementActions, Totals, useFills } from "./Actions.js";
import { Workings } from "./Bonuses.js";
import { isBonus } from "./bonuses.js";
import { MinimumWorkings } from "./MinimumPay.js";
import {
  grouped,
  isTripPay,
  type Line,
  nameSays,
  PAID_BY,
  parts,
  periodSays,
  type Statement,
  sharedLoads,
  statementSays,
} from "./model.js";
import { AlreadyPaid } from "./PaidOutside.js";
import { DaysToReview } from "./PerDiem.js";
import {
  cappedBy,
  countSays,
  isFromPay,
  isPerDiem,
  lackMiles,
  type PerDiemDetail,
  partner,
  wagesLeft,
  waits,
} from "./perDiem.js";
import { useOwnOnly, useStatement } from "./queries.js";

export function StatementPage() {
  const { id = "" } = useParams();
  const own = useOwnOnly();
  const query = useStatement(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <p>
        <Link to={own ? "/driver-pay" : "/driver-pay/statements"}>Statements</Link>
      </p>
      <Reading query={query} what="Statement">
        {query.data && <Detail key={id} statement={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ statement }: { statement: Statement }) {
  const may = useCan();
  const own = useOwnOnly();
  const today = dayOf(useNow());
  const fills = useFills();
  const { status, lines, skipped, held = [], escrow, id } = statement;
  const says = statementSays(statement, today);
  const milesMissing = lackMiles(statement);
  const wages = wagesLeft(statement);
  // The server says it of drafts only, and one from before 3516255 not at all.
  const later = statement.perDiem?.daysWaiting?.length ?? 0;
  useTitle(nameSays(statement));
  return (
    <>
      <header className="top">
        <div>
          <p className="muted">
            {/* A bar shows a statement's number alone. */}
            <span className="record">{`${statement.number ?? nameSays(statement)}, `}</span>
            {statement.number && `${statement.driverName}, `}
            {periodSays(statement, today)}
          </p>
          <h1 className={`say tone-${says.tone}`}>{says.title}</h1>
        </div>
        <StatementActions statement={statement} />
      </header>
      {milesMissing.length > 0 && (
        <p className="old">
          Can't be approved: miles missing on{" "}
          {milesMissing.map((line, i) => (
            <span key={line.tripId}>
              {i > 0 && ", "}
              <Link to={`/trips/${line.tripId}`}>{line.description}</Link>
            </span>
          ))}
          . Enter them on the trip, or hold it.
        </p>
      )}
      {waits(statement).trips > milesMissing.length && (
        <p className="old">
          Can't be approved: trip pay incomplete.{" "}
          {fills
            ? "Complete it, or hold the trip."
            : "Someone with access to rates must complete it, or hold the trip."}
        </p>
      )}
      <PerDiemWaits statement={statement} />
      <div className="trip">
        <div>
          <DaysToReview
            driver={{ id: statement.driverId, name: statement.driverName }}
            waiting={waits(statement).days}
          />
          <MinimumWorkings statement={statement} />
          {!lines.length && (
            <section className="card">
              <p className="muted">No items.</p>
            </section>
          )}
          {grouped(lines).map((group) => (
            <section key={group.title} className="card list">
              <h2>{group.title}</h2>
              <ul>
                {group.lines.map((line, i) => (
                  <OneLine
                    key={line.itemKey ? keyOf(line, group.lines) : i}
                    id={id}
                    line={line}
                    among={group.lines}
                    today={today}
                    draft={status === "draft"}
                  />
                ))}
                {wages !== undefined && group.lines.some(isFromPay) && (
                  <li className="split">
                    <strong>
                      Taxable trip pay
                      {group.lines.some(
                        (line) => line.kind === "trip_pay" && line.driverId !== statement.driverId,
                      ) && `, ${statement.driverName}`}
                    </strong>
                    <span className="amount">{money(wages)}</span>
                  </li>
                )}
              </ul>
              {status === "draft" && <AlreadyPaid statement={statement} lines={group.lines} />}
            </section>
          ))}
          {later > 0 && (
            <p className="muted">
              {later === 1 ? "1 day" : `${later} days`} away not paid on this statement.
            </p>
          )}
          {skipped.length > 0 && (
            <section className="card list">
              <h2>Not deducted (insufficient pay)</h2>
              <ul>
                {skipped.map((line, i) => (
                  <li key={line.itemKey ?? i} className="split">
                    <span>{line.description}</span>
                    <span className="amount">{line.due !== null && money(line.due)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {held.length > 0 && (
            <section className="card list">
              <h2>Held for next statement</h2>
              <ul>
                {held.map((line, i) => (
                  <OneLine
                    key={line.itemKey ? keyOf(line, held) : i}
                    id={id}
                    line={line}
                    among={held}
                    today={today}
                    draft={status === "draft"}
                    held
                  />
                ))}
              </ul>
            </section>
          )}
        </div>
        <div>
          <section className="card">
            <h2>Total</h2>
            <Totals statement={statement} />
          </section>
          <section className="card">
            <h2>Details</h2>
            <dl className="facts">
              <div>
                <dt>Driver</dt>
                <dd>
                  {may("payAdjustments.list") ? (
                    <Link to={`/driver-pay/drivers/${statement.driverId}`}>{statement.driverName}</Link>
                  ) : (
                    statement.driverName
                  )}
                </dd>
              </div>
              <div>
                <dt>Pay date</dt>
                <dd>{dayFull(statement.payDate, today)}</dd>
              </div>
              {statement.approved && (
                <div>
                  <dt>Approved</dt>
                  <dd>{when(statement.approved.at)}</dd>
                </div>
              )}
              {statement.payment && (
                <div>
                  <dt>Paid</dt>
                  <dd>
                    {dayFull(statement.payment.paidOn, today)}, {PAID_BY[statement.payment.method]}
                    {statement.payment.reference && ` ${statement.payment.reference}`}
                  </dd>
                </div>
              )}
              {escrow.map((account) => (
                <div key={account.id}>
                  <dt>{account.name} now holds</dt>
                  <dd>{money(account.balance)}</dd>
                </div>
              ))}
            </dl>
            {statement.driverNotes && (
              <>
                <h3>{own ? "Notes" : "Driver notes"}</h3>
                <p className="notes">{statement.driverNotes}</p>
              </>
            )}
            {statement.internalNotes && (
              <>
                <h3>Internal notes</h3>
                <p className="notes">{statement.internalNotes}</p>
              </>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

/** What else approval waits for where per diem is paid. The days have a card of their own. */
function PerDiemWaits({ statement }: { statement: Statement }) {
  const may = useCan();
  const { days, home, amount, notOver } = waits(statement);
  const pay = may("payAdjustments.list") && (
    <Link to={`/driver-pay/drivers/${statement.driverId}`}>Per diem of {statement.driverName}</Link>
  );
  const names = statement.lines.filter(({ tripId }) => tripId && notOver.includes(tripId));
  return (
    <>
      {days.length > 0 && (
        <p className="old">
          Can't be approved: {days.length === 1 ? "a day" : `${days.length} days`} away uncertain. Confirm or
          correct {days.length === 1 ? "it" : "them"}.
        </p>
      )}
      {home && (
        <p className="old">
          Can't be approved: no home location on the map. Check the terminal's location and its address, or
          set where the driver keeps the truck. {pay}
        </p>
      )}
      {amount && <p className="old">Can't be approved: per diem has no amount or first day. {pay}</p>}
      {notOver.length > 0 && (
        <p className="old">
          Can't be approved until tomorrow, when today's days away are known
          {names.length > 0 && `: ${names.map(({ description }) => description).join(", ")}`}. Or hold{" "}
          {notOver.length === 1 ? "the trip" : "them"}.
        </p>
      )}
    </>
  );
}

/** The days or trips per diem was paid for. */
function PerDiemParts(props: {
  detail: PerDiemDetail;
  taxed: boolean;
  /** Why it is less than its days or miles come to. */
  capped?: string | undefined;
  today: string;
}) {
  const { detail, taxed, capped, today } = props;
  const { days = [], trips = [] } = detail;
  return (
    <>
      {!taxed && <p className="muted">Tax-free. {capped}</p>}
      {days.length + trips.length > 0 && (
        <details>
          <summary>{trips.length ? "Trips and days" : "Days"}</summary>
          <ul className="parts">
            {days.map(({ day, counts, share, amount, place }) => (
              <li key={day} className="split">
                <span>
                  {dayFull(day, today)}
                  {counts && `, ${countSays({ counts }).toLowerCase()}`}
                  {typeof share === "number" && share !== 100 && ` at ${share}%`}
                  {place && `, ${place}`}
                </span>
                <span>{typeof amount === "number" && money(amount)}</span>
              </li>
            ))}
            {trips.map(({ tripId, tripNumber, miles, paidMiles }) => (
              <li key={tripId} className="split">
                <span>{tripNumber}</span>
                <span>
                  {paidMiles === miles
                    ? `${miles.toLocaleString("en-US")} mi`
                    : `${paidMiles.toLocaleString("en-US")} of ${miles.toLocaleString("en-US")} mi`}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

const PER_DIEM = ["per_diem", "per_diem_excess"];
/** Trips sent two ways have two lines of per diem, under one key. */
const keyOf = (line: Line, among: Line[]): string =>
  `${line.itemKey} ${line.kind} ${among.filter((one) => one.itemKey === line.itemKey && one.kind === line.kind).indexOf(line)}`;

function OneLine(props: {
  id: string;
  line: Line;
  /** The lines it is among. */
  among: Line[];
  today: string;
  draft: boolean;
  held?: boolean;
}) {
  const { id, line, among, today, draft, held = false } = props;
  // Where none of it is tax-free, the taxable part is all there is to show the trips on.
  const alone = line.kind === "per_diem_excess" && !partner(line, among);
  // All of a driver's per diem is held at once, so one line has the button for the rest.
  const follows =
    isFromPay(line) ||
    (PER_DIEM.includes(line.kind) && among.find(({ kind }) => PER_DIEM.includes(kind)) !== line);
  const several = among.filter(({ kind }) => kind === "per_diem").length > 1;
  const may = useCan();
  const me = useMe();
  const { amount, due, description, tripId, detail, occurredOn } = line;
  // A hired driver's trip can be on somebody's statement without being theirs to open.
  const opens =
    may("trips.get") && (reach(me, "trips.get") !== "own" || line.driverId === me.driverProfileId);
  const pay = isTripPay(detail) ? detail : undefined;
  return (
    <li>
      <div className="split">
        <strong>{tripId && opens ? <Link to={`/trips/${tripId}`}>{description}</Link> : description}</strong>
        <span className="amount">
          {amount === null ? <span className="say tone-bad">Pending</span> : money(amount)}
        </span>
      </div>
      <p className="muted">
        {dayFull(occurredOn, today)}
        {due !== null && amount !== null && due > -amount && `. ${money(due)} was due`}
      </p>
      {(line.kind === "per_diem" || alone) && isPerDiem(detail) && (
        <PerDiemParts
          detail={detail}
          taxed={alone}
          capped={amount !== null && !partner(line, among) ? cappedBy(amount, detail) : undefined}
          today={today}
        />
      )}
      {isBonus(detail) && (
        <details>
          <summary>
            Details<span className="hidden"> {description}</span>
          </summary>
          {detail.bonus.reason && <p>{detail.bonus.reason}</p>}
          {/* As it was decided: what is excused now changes nothing here. */}
          <Workings result={detail.bonus.result} today={today} settled />
        </details>
      )}
      {pay && (
        <ul className="parts">
          {parts(pay).map((part) => (
            <li key={part.label} className="split">
              <span>{part.label}</span>
              <span>{part.amount === null ? "Unknown" : money(part.amount)}</span>
            </li>
          ))}
          {sharedLoads(pay).map(({ load, share, rows }) => (
            <li key={load}>
              {load}: {[...rows, share].filter(Boolean).join(". ") || "no revenue that counts"}.
            </li>
          ))}
        </ul>
      )}
      {draft && (
        <div className="actions">
          {amount === null && !held && <FillIn line={line} />}
          {!follows && (
            <Hold
              id={id}
              line={line}
              name={several && line.kind === "per_diem" ? "All per diem" : description}
              held={held}
            />
          )}
        </div>
      )}
    </li>
  );
}
