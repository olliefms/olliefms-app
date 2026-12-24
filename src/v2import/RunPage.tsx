import { type ReactNode, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { NotFound, useInstall, useOnline, useTitle } from "../app.js";
import { money } from "../loads/model.js";
import { roleName } from "../settings/model.js";
import { usePrograms } from "../settings/queries.js";
import { dayFull, dayOf } from "../time.js";
import { useCan } from "../trips/queries.js";
import { saveBlob } from "../ui/download.js";
import { Reading } from "../ui/Reading.js";
import { Recorded } from "../ui/Recorded.js";
import { useSheets } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import {
  blockedBy,
  codeSays,
  failureSays,
  going,
  importWarning,
  owed,
  paySays,
  type Report,
  type Run,
  remarks,
  runName,
  type State,
  unknownTables,
} from "./model.js";
import { KEY, useImport, useReport, useRun } from "./queries.js";
import { TrialForm } from "./TrialForm.js";

/** One trial run or import: how it goes, and what it has to say. */
export function RunPage() {
  const query = useRun(useParams().id ?? "");
  if (query.data === null) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/settings/import">Import from OllieFMS v2</Link>
      </p>
      <Reading query={query} what="This run">
        {query.data && <Shown run={query.data} />}
      </Reading>
    </>
  );
}

function Shown({ run }: { run: Run }) {
  const { client } = useInstall().session;
  const online = useOnline();
  const show = useSheets();
  const go = useNavigate();
  const state = useImport().data;
  const worked = run.status === "succeeded";
  const report = useReport(worked ? run.id : undefined);
  const name = runName(run);
  useTitle(name);
  const trial = run.kind === "trial";
  const blocked = state && worked && trial ? blockedBy(run, state) : undefined;
  const again = state?.upload?.complete && !state.runs.some(going);
  return (
    <>
      <header className="top">
        <h1>
          {name}, <Recorded at={run.createdAt} />
        </h1>
        <div className="actions">
          {worked && trial && (
            <button
              type="button"
              className="button"
              disabled={!online || !state || !!blocked || !report.data}
              onClick={() =>
                show((close) => (
                  <Sure
                    title="Import these records?"
                    submit="Import"
                    dismiss="Cancel"
                    words={importWarning(run)}
                    done="Import started."
                    change={(idempotencyKey) => client.v2Import.import(run.id, { idempotencyKey })}
                    after={({ id }) => go(`/settings/import/${id}`)}
                    reads={[KEY]}
                    close={close}
                  />
                ))
              }
            >
              Import
            </button>
          )}
          {!going(run) && again && (
            <button
              type="button"
              className="button quiet"
              disabled={!online}
              onClick={() => show((close) => <TrialForm state={state} last={run} close={close} />)}
            >
              New trial run
            </button>
          )}
          {report.data && (
            <button
              type="button"
              className="button quiet"
              onClick={() =>
                report.data &&
                saveBlob(
                  new Blob([report.data.text], { type: "text/plain" }),
                  `v2-${run.kind}-${dayOf(run.createdAt)}.txt`,
                )
              }
            >
              Download report
            </button>
          )}
        </div>
      </header>
      <div role="status">
        {going(run) && (
          <p className="card">
            {run.status === "queued" ? "Waiting to start…" : "Running…"} It takes a minute or two. You can
            leave this page.
          </p>
        )}
        {run.status === "failed" && <p className="problem">Nothing was changed. {failureSays(run)}</p>}
        {worked && (
          <p className="muted">
            {trial ? "Nothing was saved. This is what an import would do." : "The records were imported."}{" "}
            {blocked}
          </p>
        )}
      </div>
      {worked && !trial && state && <Left run={run} state={state} />}
      <Choices run={run} />
      {worked && <Sums run={run} />}
      {worked && (
        <Reading query={report} what="The report">
          {report.data && <Told run={run} report={report.data} />}
        </Reading>
      )}
    </>
  );
}

/** What the run went by. A program or somebody else can have started it. */
function Choices({ run: { options } }: { run: Run }) {
  const { payFrom, termsDays, customerMap, replace, discardChanges } = options;
  const joins = customerMap ?? [];
  return (
    <section className="card" aria-labelledby="v2-choices">
      <h2 id="v2-choices">Choices</h2>
      <dl className="facts">
        <div>
          <dt>Unpaid driver pay in v2</dt>
          <dd>{paySays(payFrom, dayOf(Date.now()))}</dd>
        </div>
        <div>
          <dt>Payment terms</dt>
          <dd>{termsDays ? `${termsDays} ${termsDays === 1 ? "day" : "days"}` : "None"}</dd>
        </div>
        {replace && (
          <div>
            <dt>Earlier import</dt>
            <dd className={discardChanges ? "late" : undefined}>
              {discardChanges ? "Replaced, with every change made since" : "Replaced"}
            </dd>
          </div>
        )}
      </dl>
      {joins.length > 0 && (
        <>
          <h3>Customers joined or renamed: {counted(joins.length)}</h3>
          <Few items={joins} what="joined customers">
            {(few) => (
              <ul className="plain">
                {few.map(({ from, to }) => (
                  <li key={from}>
                    {from}: now {to}
                  </li>
                ))}
              </ul>
            )}
          </Few>
        </>
      )}
    </section>
  );
}

/** What is still to do once the records are in. */
function Left({ run, state }: { run: Run; state: State }) {
  const may = useCan();
  const people = run.summary?.peopleWithoutAccount ?? 0;
  const elsewhere = usePrograms().data === null;
  return (
    <section className="card" aria-labelledby="v2-left">
      <h2 id="v2-left">Next steps</h2>
      <ul className="plain">
        {people > 0 && may("idp.users.create") && (
          <li>
            {elsewhere ? "Add users at your identity provider" : <Link to="/settings/people">Add users</Link>}{" "}
            for {people} {people === 1 ? "person" : "people"} without an account, then link drivers to theirs.
          </li>
        )}
        <li>
          <Link to="/settings/terminals">Check terminals</Link>: pay rules were set so that old trips pay as
          in v2, and apply to new ones too.
        </li>
        <li>
          <Link to="/customers">Set billing terms</Link> for each customer.
        </li>
        <li>
          {state.upload ? (
            <Link to="/settings/import">Delete the export and its key.</Link>
          ) : (
            "Remove the key."
          )}
        </li>
      </ul>
    </section>
  );
}

/** The counts worth comparing with v2, in the order they are looked for. */
const KINDS: [kind: string, label: string][] = [
  ["load", "Loads"],
  ["trip", "Trips"],
  ["customer", "Customers"],
  ["facility", "Facilities"],
  ["driver", "Drivers"],
  ["truck", "Trucks"],
  ["trailer", "Trailers"],
  ["terminal", "Terminals"],
  ["invoice", "Invoices"],
  ["payment", "Payments"],
  ["settlement", "Driver statements"],
  ["expense", "Expenses"],
  ["maintenance_record", "Maintenance records"],
  ["document", "Documents"],
];

/** The figures that come with the run itself. */
function Sums({ run: { summary } }: { run: Run }) {
  if (!summary) return null;
  return (
    <>
      <section className="card scroll" aria-labelledby="v2-money">
        <h2 id="v2-money">Money</h2>
        <table className="sums">
          <thead>
            <tr>
              <th>Total</th>
              <th>v2</th>
              <th>Here</th>
            </tr>
          </thead>
          <tbody>
            {summary.totals.map(({ label, v2, v3 }) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{money(v2)}</td>
                <td>{money(v3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="card" aria-labelledby="v2-records">
        <h2 id="v2-records">Records</h2>
        <dl className="facts">
          {KINDS.flatMap(([kind, label]) =>
            summary.counts[kind] ? (
              <div key={kind}>
                <dt>{label}</dt>
                <dd>{summary.counts[kind].toLocaleString("en-US")}</dd>
              </div>
            ) : (
              []
            ),
          )}
          {summary.replaced > 0 && (
            <div>
              <dt>Taken out first</dt>
              <dd>{counted(summary.replaced)}</dd>
            </div>
          )}
        </dl>
      </section>
    </>
  );
}

function Told({ run, report }: { run: Run; report: Report }) {
  const { summary, options } = run;
  const today = dayOf(Date.now());
  const [check, changed, aside] = useMemo(
    () => (["check", "changed", "kept_aside"] as const).map((severity) => remarks(report.issues, severity)),
    [report],
  );
  if (!summary) return null;
  const { unsettled, unbilled } = summary;
  const without = report.people.filter(({ matched }) => !matched);
  const { payFrom } = options;
  const due = payFrom ? report.unsettled.filter((pay) => owed(pay, payFrom)) : [];
  const unknown = unknownTables(report);
  return (
    <>
      {unknown && <p className="problem">Parts of v2 weren't exported: {unknown}.</p>}
      <Part
        title="Driver pay never marked as paid"
        count={unsettled.count}
        sum={unsettled.amount}
        about={
          payFrom
            ? `Still owed here: ${counted(due.length)}, ${money(due.reduce((sum, { amount }) => sum + amount, 0))}. The rest counts as paid.`
            : "Not chosen yet which of it is still owed."
        }
        head={["Date", "Driver", "For", "Amount", ...(payFrom ? ["Here"] : [])]}
        rows={[...report.unsettled]
          .sort((a, b) => b.on.localeCompare(a.on))
          .map((pay) => [
            dayFull(pay.on, today),
            pay.driver,
            pay.label,
            money(pay.amount),
            ...(payFrom ? [owed(pay, payFrom) ? "Owed" : "Paid"] : []),
          ])}
      />
      <Part
        title="Never marked as billed"
        count={unbilled.count}
        sum={unbilled.amount}
        about="These will ask to be invoiced. Mark the billed ones in v2 and export again."
        head={["Load", "Customer", "Amount"]}
        rows={report.unbilled.map(({ label, customer, amount }) => [label, customer, money(amount)])}
      />
      <Part
        title="Trips paid differently"
        count={report.payDifferences.length}
        about="Check these before approving a statement."
        head={["Trip", "v2", "Here", "Why"]}
        rows={report.payDifferences.map(({ tripNumber, v2, v3, why }) => [
          tripNumber,
          money(v2),
          v3 === null ? "Not known yet" : money(v3),
          why,
        ])}
      />
      <Remarks title="Check these" of={check ?? []} />
      <Remarks title="Imported with changes" of={changed ?? []} />
      <Remarks title="Not imported (kept with the original record)" of={aside ?? []} />
      <Part
        title="People without an account"
        count={without.length}
        head={["Name", "Email", "Role in v2", "Extra permissions in v2"]}
        rows={without.map(({ name, email, role, extraScopes }) => [
          name,
          email ?? "",
          roleName(role),
          extraScopes.join(", "),
        ])}
      />
      <Part
        title="Customers"
        count={report.customers.length}
        about="Join the ones that are the same in a new trial run."
        head={["Name", "Loads"]}
        rows={report.customers.map(({ name, loads }) => [name, loads.toLocaleString("en-US")])}
      />
      <p className="muted">
        The downloaded report also counts v2's records beside the ones here, and lists what is never moved.
      </p>
    </>
  );
}

const FEW = 5;
const MORE = 500;

/** A long list, of which only the first few show until more are asked for. */
function Few<T>({ items, what, children }: { items: T[]; what: string; children: (few: T[]) => ReactNode }) {
  const [shown, setShown] = useState(FEW);
  const rest = items.length - shown;
  return (
    <>
      {children(items.slice(0, shown))}
      {rest > 0 && (
        <button type="button" className="button quiet" onClick={() => setShown(shown + MORE)}>
          {rest > MORE ? `Show ${MORE} more` : `Show all ${counted(items.length)}`}
          <span className="hidden"> of {what}</span>
        </button>
      )}
    </>
  );
}

const counted = (count: number) => count.toLocaleString("en-US");

function Part(props: {
  title: string;
  count: number;
  sum?: number;
  about?: string;
  head: string[];
  rows: string[][];
}) {
  const { title, count, sum, about, head, rows } = props;
  if (!count) return null;
  return (
    <section className="card scroll" aria-label={title}>
      <h2>
        {title}: {counted(count)}
        {sum !== undefined && `, ${money(sum)}`}
      </h2>
      {about && <p className="muted">{about}</p>}
      <Few items={rows} what={title}>
        {(few) => (
          <table>
            <thead>
              <tr>
                {head.map((name) => (
                  <th key={name}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {few.map((row, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a finished report's rows never move, and can be alike
                <tr key={i}>
                  {row.map((cell, at) => (
                    <td key={head[at]}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Few>
    </section>
  );
}

function Remarks({ title, of }: { title: string; of: ReturnType<typeof remarks> }) {
  if (!of.length) return null;
  return (
    <section className="card" aria-label={title}>
      <h2>{title}</h2>
      {of.map(([code, items]) => (
        <div key={code} className="remark">
          <h3>
            {codeSays(code)}: {counted(items.length)}
          </h3>
          <Few items={items} what={codeSays(code)}>
            {(few) => (
              <ul className="plain">
                {few.map(({ record, what }, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a finished report's lines never move, and can be alike
                  <li key={i}>
                    <strong>{record}</strong>: {what}
                  </li>
                ))}
              </ul>
            )}
          </Few>
        </div>
      ))}
    </section>
  );
}
