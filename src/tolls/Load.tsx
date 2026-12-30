import { OllieApiError } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { useHeld } from "../save.js";
import { clock, dayFull } from "../time.js";
import { useBoxes } from "../ui/boxes.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Opens } from "../ui/Sheets.js";
import { PlainTable } from "../ui/Table.js";
import { AccountSheet } from "./AccountPage.js";
import {
  type Chosen,
  COLUMNS,
  choose,
  columnsOf,
  type Format,
  firstRows,
  headingsOf,
  reads,
} from "./file.js";
import { type Account, charges, plazaSays, previewSays, readBy } from "./model.js";
import { useAccounts, useTollSave } from "./queries.js";

/** The server takes this much of a file's text at once. */
const LONGEST = 900_000;
/** And this much on its way there, where each quote and line end counts twice. */
const MOST = 1_000_000;

export function LoadStatement() {
  const accounts = useAccounts();
  useTitle("Load toll statement");
  return (
    <>
      <p>
        <Link to="/expenses/tolls">Tolls</Link>
      </p>
      <header className="top">
        <h1>Load toll statement</h1>
      </header>
      <Reading query={accounts} what="Accounts">
        {accounts.data && <Load accounts={accounts.data.filter(({ archived }) => !archived)} />}
      </Reading>
    </>
  );
}

interface Chosen1 {
  name: string;
  text: string;
  /** Tells one choice of a file from the next, the same file put right included. */
  at: number;
}

function Load({ accounts }: { accounts: Account[] }) {
  const [params] = useSearchParams();
  const [id, setId] = useState(
    params.get("account") ?? (accounts.length === 1 ? (accounts[0]?.id ?? "") : ""),
  );
  const [file, setFile] = useState<Chosen1>();
  const [problem, setProblem] = useState("");
  const account = accounts.find((one) => one.id === id);
  const open = async (chosen: File | undefined) => {
    setFile(undefined);
    setProblem("");
    if (!chosen) return;
    if (/\.(xlsx?|pdf|ods)$/i.test(chosen.name))
      return setProblem("Choose a CSV file. Toll company sites offer one, or save the spreadsheet as CSV.");
    const text = await chosen.text();
    if (!text.trim()) return setProblem("The file is empty.");
    if (text.length > LONGEST || new Blob([JSON.stringify(text)]).size > MOST)
      return setProblem("The file is too large. Load it in parts, such as by month.");
    setFile({ name: chosen.name, text, at: Date.now() });
  };
  return (
    <div className="form wide">
      <div className="card">
        <div className="pair">
          <label className="field">
            Account
            <select required value={account ? id : ""} onChange={(e) => setId(e.target.value)}>
              <option value="">Choose one</option>
              {accounts.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            File (CSV)
            <input
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              onChange={(e) => open(e.target.files?.[0])}
            />
          </label>
        </div>
        <div className="actions">
          <Opens sheet={(close) => <AccountSheet close={close} after={(made) => setId(made.id)} />}>
            Add account
          </Opens>
        </div>
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
      </div>
      {account && file && <Read key={`${account.id} ${file.at}`} account={account} file={file} />}
    </div>
  );
}

/** What the server says of a file, as a person is told it. */
function fileSays(e: Error): { words: string; columns: boolean } {
  const said = e instanceof OllieApiError && e.fields.find(({ path }) => /^(csv|format)/.test(path))?.message;
  if (!said) return { words: e.message, columns: false };
  if (/headings are not ones known|headings named/.test(said))
    return {
      words: "Choose the columns that hold the date, amount and transponder, plate or truck number.",
      columns: true,
    };
  if (/only numbers the rows/.test(said))
    return {
      words: 'The transaction ID column only numbers the rows. Set it to "Not in file".',
      columns: true,
    };
  if (/format\.negative/.test(said))
    return {
      words: "Some amounts are below zero. Choose whether those are tolls or money back.",
      columns: true,
    };
  return { words: `${said.replace(/\.$/, "")}.`, columns: /column|date|amount|ahead/i.test(said) };
}

function Read({ account, file }: { account: Account; file: Chosen1 }) {
  const { client } = useInstall().session;
  const go = useNavigate();
  const online = useOnline();
  const { zone: fleet, today } = useFleetClock();
  const zone = account.timezone ?? fleet;
  const [headings] = useState(() => headingsOf(firstRows(file.text)));
  const last = account.csvFormat;
  const [first] = useState(() => choose(headings, last?.columns));
  const [chosen, setChosen] = useState<Chosen>(first.chosen);
  const [picked, setPicked] = useState(first.tell);
  const [opened, setOpened] = useState(first.tell);
  const ways = useBoxes({
    dates: last?.dates ?? "mdy",
    negative: last?.negative === undefined ? "" : String(last.negative),
  });
  const own = picked || ways.changed("dates") || ways.changed("negative");
  const lacks = picked && !reads(chosen);
  const format: Format | undefined = own
    ? {
        ...(picked
          ? { columns: columnsOf(chosen, headings.headings) }
          : last?.columns
            ? { columns: last.columns }
            : {}),
        dates: ways.now.dates as "mdy" | "dmy" | "ymd",
        ...(ways.now.negative ? { negative: ways.now.negative === "true" } : {}),
      }
    : undefined;
  const preview = useQuery({
    queryKey: ["tolls", "preview", account.id, file.at, format ?? null],
    enabled: !lacks,
    staleTime: 0,
    retry: (count, e) => count < 2 && !(e instanceof OllieApiError && e.status < 500),
    queryFn: ({ signal }) =>
      client.tolls.previewImport(account.id, { csv: file.text, ...(format ? { format } : {}) }, { signal }),
  });
  const { data } = preview;
  const wrong = !data && preview.error ? fileSays(preview.error) : undefined;
  const boxes = useBoxes({});
  const save = useTollSave((body: Parameters<typeof client.tolls.import>[1], idempotencyKey) =>
    client.tolls.import(account.id, body, { idempotencyKey }),
  );
  const { held, problem, send } = useHeld(save);
  // After a lost answer it may all be there because of this very form, which asks again to be told.
  const nothing = !held && !!data && !data.added && !data.changed && !data.payments;
  if ((wrong?.columns || lacks) && !opened) setOpened(true);
  const due = boxes.typed("amountDue");
  const off = data && due ? Math.round(Number(due) * 100) - Math.round(data.total * 100) : 0;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    const { typed } = boxes;
    send(
      {
        csv: file.text,
        ...(format ? { format } : {}),
        name: file.name.slice(0, 200),
        ...(typed("statementNumber") ? { statementNumber: typed("statementNumber") } : {}),
        ...(typed("statementOn") ? { statementOn: typed("statementOn") } : {}),
        ...(typed("dueOn") ? { dueOn: typed("dueOn") } : {}),
        ...(due ? { amountDue: Number(due) } : {}),
      },
      (loaded) => {
        say(`Statement loaded. ${previewSays(loaded).join(" ")}`);
        go("/expenses/tolls");
      },
    );
  };
  const column = (name: (typeof COLUMNS)[number]["name"], label: string) => (
    <label className="field" key={name}>
      {label}
      <select
        value={chosen[name] ?? ""}
        onChange={(e) => {
          setChosen((all) => ({ ...all, [name]: e.target.value }));
          setPicked(true);
        }}
      >
        <option value="">Not in file</option>
        {headings.headings.map(({ label }, i) => (
          <option key={label + String(i)} value={i}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <form onSubmit={submit}>
      <fieldset className="card" disabled={held}>
        <legend>File</legend>
        {lacks ? (
          <p className="old">
            Choose the columns that hold the date, amount and transponder, plate or truck number.
          </p>
        ) : wrong ? (
          <p className="problem" role="alert">
            {wrong.words}
          </p>
        ) : data ? (
          <>
            <p role="status">
              <strong>
                {charges(data.added + data.known)}, {money(data.total)}
              </strong>
              {data.from && data.to && `, ${dayFull(data.from, today)} to ${dayFull(data.to, today)}`}.{" "}
              {previewSays(data).join(" ")}
            </p>
            {nothing && <p className="old">Everything in this file is already loaded.</p>}
          </>
        ) : (
          <p className="muted" role="status">
            Reading the file…
          </p>
        )}
        <details open={opened} onToggle={(e) => setOpened(e.currentTarget.open)}>
          <summary>Columns</summary>
          {first.tell && <p className="muted">Matched by similar headings. Check them.</p>}
          <div className="pair">
            {COLUMNS.map(({ name, label }) => column(name, label))}
            {ways.choice("dates", "Dates are", {
              mdy: "Month/day/year",
              dmy: "Day/month/year",
              ymd: "Year-month-day",
            })}
            {ways.choice("negative", "Below zero is", {
              ...(last?.negative === undefined ? { "": "Not known" } : {}),
              true: "A toll",
              false: "Money back",
            })}
          </div>
        </details>
      </fieldset>
      {data && (
        <>
          <fieldset className="card" disabled={held}>
            <legend>Statement (optional)</legend>
            <div className="pair">
              {boxes.line("statementNumber", "Statement number", { most: 100 })}
              {boxes.dollars("amountDue", "Amount due, $", { signed: true })}
              {boxes.day("statementOn", "Statement date")}
              {boxes.day("dueOn", "Due date")}
            </div>
            {off !== 0 && (
              <p className="old">
                The file comes to {money(data.total)}, {money(Math.abs(off) / 100)}{" "}
                {off > 0 ? "less" : "more"} than the amount due.
              </p>
            )}
          </fieldset>
          <section className="card scroll">
            <h2>{data.added + data.known > data.lines.length ? `First ${data.lines.length}` : "As read"}</h2>
            <PlainTable
              title="Tolls in the file"
              rows={data.lines.map((line, i) => ({ ...line, plateState: null, id: String(i) }))}
              columns={[
                {
                  name: "Date",
                  cell: ({ occurredOn, occurredAt }) =>
                    `${dayFull(occurredOn, today)}${occurredAt ? `, ${clock(occurredAt, zone)}` : ""}`,
                },
                { name: "Plaza", head: true, cell: plazaSays },
                { name: "Agency", cell: ({ agency }) => agency },
                { name: "Billed to", cell: readBy },
                { name: "Amount", amount: true, cell: ({ amount }) => money(amount) },
              ]}
            />
          </section>
        </>
      )}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="button" disabled={!online || !data || nothing || save.isPending}>
          {save.isPending ? "Saving…" : "Load statement"}
        </button>
        <Link className="button quiet" to="/expenses/tolls">
          Cancel
        </Link>
      </div>
    </form>
  );
}
