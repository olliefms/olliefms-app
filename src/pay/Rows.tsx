import { Link } from "react-router";
import { money } from "../loads/model.js";
import { dayFull } from "../time.js";
import { useCan } from "../trips/queries.js";
import { Opens } from "../ui/Sheets.js";
import { EditAdjustment, VoidAdjustment } from "./Forms.js";
import { ADJUSTS, type Adjustment, effect, periodSays, type Statement, statementSays } from "./model.js";
import { stuck } from "./perDiem.js";

/** Statements under one heading, with what they come to. */
export function StatementRows(props: {
  title: string;
  statements: Statement[];
  today: string;
  empty?: string;
  /** The driver's own page needn't name them on every row. */
  named?: boolean;
  /** Whether these are all there are under this heading, so that they can be counted and added up. */
  whole?: boolean;
  /** The pay date the heading has just said. */
  day?: string;
  children?: React.ReactNode;
}) {
  const { title, statements, today, empty, named = true, whole = true, day, children } = props;
  if (!statements.length && !empty) return null;
  return (
    <section className="card list loads">
      <div className="split">
        <h2>
          {title}
          {whole && statements.length > 0 && ` (${statements.length})`}
        </h2>
        {whole && named && statements.length > 1 && !statements.some(stuck) && (
          <span className="muted">{money(statements.reduce((sum, { netPay }) => sum + netPay, 0))}</span>
        )}
      </div>
      {!statements.length && <p className="muted">{empty}</p>}
      <ul>
        {statements.map((statement) => {
          const said = statementSays(statement, today);
          const { tone } = said;
          const says =
            tone === "quiet" && statement.netPay && statement.payDate === day ? "Approved" : said.title;
          return (
            <li key={statement.id} className="load">
              <span>
                <Link to={`/driver-pay/statements/${statement.id}`}>
                  <strong>
                    {named ? statement.driverName : (statement.number ?? "Draft")}
                    {!named && <span className="hidden">, {periodSays(statement, today)}</span>}
                  </strong>
                </Link>
                {named && <span className="muted">{statement.number ?? "Draft"}</span>}
              </span>
              <span className={`say tone-${tone}`}>{says}</span>
              <span className="muted">to {dayFull(statement.periodEnd, today)}</span>
              <span className="amount">{stuck(statement) ? "Pending" : money(statement.netPay)}</span>
            </li>
          );
        })}
      </ul>
      {children}
    </section>
  );
}

/** One-off amounts that wait for a statement. */
export function AdjustmentRows(props: {
  adjustments: Adjustment[];
  today: string;
  /** Names by driver, where it isn't one driver's page. */
  names?: Map<string, string>;
  empty?: string;
  more?: boolean;
  children?: React.ReactNode;
}) {
  const { adjustments, today, names, empty, more, children } = props;
  const may = useCan();
  if (!adjustments.length && !empty && !children) return null;
  return (
    <section className="card list">
      <h2>
        Pending adjustments
        {adjustments.length > 0 && ` (${adjustments.length})`}
      </h2>
      {more && <p className="old">Not all are shown.</p>}
      {!adjustments.length && <p className="muted">{empty}</p>}
      <ul>
        {adjustments.map((adjustment) => {
          const about = `, ${ADJUSTS[adjustment.kind]}, ${adjustment.note}`;
          return (
            <li key={adjustment.id}>
              <div className="split">
                <strong>{ADJUSTS[adjustment.kind]}</strong>
                <span className="amount">{money(effect(adjustment))}</span>
              </div>
              <p className="muted">
                {names && (
                  <>
                    <Link to={`/driver-pay/drivers/${adjustment.driverId}`}>
                      {names.get(adjustment.driverId) ?? "Driver"}
                    </Link>
                    .{" "}
                  </>
                )}
                {dayFull(adjustment.occurredOn, today)}. {adjustment.note}
              </p>
              <div className="actions">
                {may("payAdjustments.update") && (
                  <Opens
                    about={about}
                    sheet={(close) => <EditAdjustment adjustment={adjustment} close={close} />}
                  >
                    Edit
                  </Opens>
                )}
                {may("payAdjustments.void") && (
                  <Opens
                    about={about}
                    sheet={(close) => <VoidAdjustment adjustment={adjustment} close={close} />}
                  >
                    Void
                  </Opens>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {children}
    </section>
  );
}
