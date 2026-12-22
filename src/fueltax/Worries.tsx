import { type ReactNode, useState } from "react";
import { Link } from "react-router";
import { ChangeById } from "../expenses/Actions.js";
import { nameSays } from "../expenses/model.js";
import { useExpense, useFleetClock, useWrites } from "../expenses/queries.js";
import { dayFull } from "../time.js";
import { useCan } from "../trips/queries.js";
import { Glyph } from "../ui/Glyph.js";
import { Icon } from "../ui/Icon.js";
import { Opens } from "../ui/Sheets.js";
import { told, type Warning, worries, worrySays } from "./model.js";

/** More of one kind than this are folded away. */
const SHOWN = 4;

/** What to put right on a return, each with the way to it. */
export function Worries({ warnings, quarter }: { warnings: Warning[]; quarter: string }) {
  return (
    <ul>
      {worries(warnings).map(({ code, title, help, tone, warnings: of }) => {
        const rows = told(of).map(({ warning, times }) => (
          <One
            key={`${warning.expenseId ?? ""}${warning.truckId ?? ""}${warning.message}`}
            warning={warning}
            times={times}
            quarter={quarter}
          />
        ));
        // The server keeps from somebody who can't read expenses which ones they are.
        const elsewhere = code.startsWith("fuel_") && code !== "fuel_without_miles" && !of[0]?.expenseId;
        return (
          <li key={code} className={`need tone-${tone}`}>
            <span className="mark">
              <Icon name={tone === "bad" ? "warn" : "clock"} />
            </span>
            <div>
              <h3>{title(of.length)}</h3>
              {help && <p className="muted">{typeof help === "string" ? help : help(of.length)}</p>}
              {elsewhere && <p className="muted">Somebody who can see your expenses can put this right.</p>}
              <ul className="plain">{rows.slice(0, SHOWN)}</ul>
              {rows.length > SHOWN && <More rows={rows.slice(SHOWN)} />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** The rest of a long list. Its rows may each read a record, so they wait until it is opened. */
function More({ rows }: { rows: ReactNode[] }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{rows.length} more</summary>
      {open && <ul className="plain">{rows}</ul>}
    </details>
  );
}

function One({ warning, times, quarter }: { warning: Warning; times: number; quarter: string }) {
  const may = useCan();
  const { today } = useFleetClock();
  // The server's words for this one don't say which purchase it is.
  return warning.code === "fuel_without_truck" && warning.expenseId && may("expenses.get") ? (
    <Purchase id={warning.expenseId} warning={warning} quarter={quarter} />
  ) : (
    <Row
      message={`${worrySays(warning, today)}${times > 1 ? ` (${times} times)` : ""}`}
      warning={warning}
      quarter={quarter}
    />
  );
}
function Purchase({ id, warning, quarter }: { id: string; warning: Warning; quarter: string }) {
  const { today } = useFleetClock();
  const { data } = useExpense(id);
  const which =
    data && [nameSays(data), data.vendor, dayFull(data.incurredOn, today)].filter(Boolean).join(", ");
  return <Row message={which ?? warning.message} warning={warning} quarter={quarter} />;
}

function Row({ message, warning, quarter }: { message: string; warning: Warning; quarter: string }) {
  const may = useCan();
  const writes = useWrites();
  const { code, expenseId, truckId } = warning;
  return (
    <li className="worry">
      <p>{message}</p>
      <div className="actions">
        {expenseId && writes && may("expenses.review") && (
          <Opens about={`, ${message}`} sheet={(close) => <ChangeById id={expenseId} close={close} />}>
            Change the expense
          </Opens>
        )}
        {expenseId && may("expenses.get") && (
          <Link className="button quiet" to={`/expenses/${expenseId}`}>
            <Glyph>See the expense</Glyph>
            <span className="hidden">, {message}</span>
          </Link>
        )}
        {truckId && !expenseId && code !== "not_qualified" && (
          <Link className="button quiet" to={`/fuel-tax/trucks/${truckId}?quarter=${quarter}`}>
            <Glyph>See its miles</Glyph>
            <span className="hidden">, {message}</span>
          </Link>
        )}
        {truckId && code === "not_qualified" && may("trucks.get") && (
          <Link className="button quiet" to={`/fleet/trucks/${truckId}`}>
            <Glyph>See the truck</Glyph>
            <span className="hidden">, {message}</span>
          </Link>
        )}
      </div>
    </li>
  );
}
