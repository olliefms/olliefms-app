import { useState } from "react";
import { Link } from "react-router";
import { useInstall } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import { useCan, useNow } from "../trips/queries.js";
import { Paged, usePages } from "../ui/Pages.js";
import { Recorded } from "../ui/Recorded.js";
import { type Entry, historyOf, type Line } from "./model.js";

interface Of {
  kind: "trip" | "load" | "document";
  id: string;
  /** The clock of each of a trip's stops. */
  zones?: ReadonlyMap<string, string>;
}

/** Who changed a trip or load, and what is filed under it. Read when somebody opens it, as few visits need it. */
export function History(of: Of) {
  const [open, setOpen] = useState(false);
  if (!useCan()("events.list")) return null;
  return (
    <details className="card list" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <h2>History</h2>
      </summary>
      {open && <Entries {...of} />}
    </details>
  );
}

function Entries({ kind, id, zones }: Of) {
  const { session, config } = useInstall();
  const now = useNow();
  const may = useCan();
  const { zone } = useFleetClock();
  const query = usePages({
    queryKey: ["history", id],
    local: true,
    read: (paging, options) =>
      session.client.events.list(
        {
          entityKind: kind,
          entityId: id,
          // Only these have others filed under them.
          ...(kind === "document" ? {} : { related: "true" as const }),
          order: "newest",
          ...paging,
        },
        options,
      ),
  });
  const entries = historyOf(query.rows, {
    kind,
    clientId: config.clientId,
    invoices: may("invoices.get"),
    billing: may("invoices.create") || may("payments.list"),
    fleet: zone,
    ...(zones ? { zones } : {}),
    now,
  });
  return (
    <Paged list={query} what="History">
      <ol>
        {entries.map((entry) => (
          <Row key={entry.id} entry={entry} now={now} />
        ))}
      </ol>
      {!entries.length && query.page === 1 && !query.next && <p className="muted">None yet.</p>}
    </Paged>
  );
}

function Row({ entry, now }: { entry: Entry; now: number }) {
  const { title, to, lines, who, through, at } = entry;
  return (
    <li className="split">
      <div>
        {title && <strong>{to ? <Link to={to}>{title}</Link> : title}</strong>}
        {lines.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: an event never changes, and neither do its lines
          <Changed key={i} line={line} />
        ))}
      </div>
      <span className="muted">
        {who}
        {through && ` through ${through}`}, <Recorded at={at} now={now} />
      </span>
    </li>
  );
}

export function Changed({ line: { label, from, to } }: { line: Line }) {
  return (
    <div className="changed">
      {to === undefined ? label : <span className="muted">{label}:</span>} {from && `${from} → `}
      {to}
    </div>
  );
}
