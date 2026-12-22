import type { Body } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useInstall } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { refused } from "../save.js";
import { dayFull } from "../time.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { type BankAccount, headings, moved, numberedAt } from "./model.js";
import { useBooksSave } from "./queries.js";

type Import = Body<"accounting.importBankLines">;
type Format = NonNullable<Import["format"]>;
type Column = keyof NonNullable<Format["columns"]>;

const MOST = 900_000;
const COLUMNS: Record<Column, string> = {
  date: "Date",
  description: "Description",
  amount: "Amount, if there is one column for it",
  moneyIn: "Money in, if it has its own column",
  moneyOut: "Money out, if it has its own column",
  direction: "Debit or credit, if a column says so",
  reference: "Check or reference number",
  id: "The bank's own number for each line, if it has one",
};
const DATES = { mdy: "Month first, 12/31/2026", dmy: "Day first, 31/12/2026", ymd: "Year first, 2026-12-31" };

/** A statement as the bank's site saves it, shown as it is read before it is kept. */
export function LoadStatement({ account, close }: { account: BankAccount; close: () => void }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const [file, setFile] = useState<{ name: string; csv: string }>();
  const [problem, setProblem] = useState("");
  // Left alone, a file is read as the account's last one was.
  const [told, setFormat] = useState<Format>();
  const format = told ?? account.csvFormat ?? {};
  // It opens by itself once a file can't be read, and stays as it is while that is put right.
  const [columnsOpen, setColumnsOpen] = useState(false);
  const columns: Partial<Record<Column, string | number>> = format.columns ?? {};
  const body: Import = {
    name: file?.name.slice(0, 200) ?? null,
    csv: file?.csv ?? "",
    ...(told ? { format: told } : {}),
  };
  const ready = !!file && (!format.columns || columns.date !== undefined);
  const preview = useQuery({
    // Kept only while the sheet is open: a statement is nobody's business after.
    queryKey: ["statement", account.id, body],
    enabled: ready,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      try {
        return await client.accounting.previewBankImport(account.id, body);
      } catch (e) {
        if (refused(e as Error)) setColumnsOpen(true);
        throw e;
      }
    },
  });
  const save = useBooksSave((asked: Import, idempotencyKey) =>
    client.accounting.importBankLines(account.id, asked, { idempotencyKey }),
  );
  const choose = async (chosen: File | undefined) => {
    setProblem("");
    setFile(undefined);
    if (!chosen) return;
    const csv = await chosen.text();
    if (/^%PDF|^PK/.test(csv))
      return setProblem("That isn't a CSV file. On your bank's site, look for Export or Download, then CSV.");
    if (csv.length > MOST)
      return setProblem("That file is too long. Export fewer months at a time, and load each file.");
    setFile({ name: chosen.name, csv });
  };
  const found = file ? headings(file.csv) : [];
  const column = (name: Column, value: string) => {
    // Chosen by hand, every column is told by its number: the server takes headings or numbers, not both.
    const next: Partial<Record<Column, number>> = {};
    for (const one of Object.keys(COLUMNS) as Column[]) if (Number(at(one))) next[one] = Number(at(one));
    // By the bank's own number a line is known again in a later file, so it isn't lost on the way.
    if (!format.columns && numberedAt(found) >= 0) next.id = numberedAt(found) + 1;
    if (value) next[name] = Number(value);
    else delete next[name];
    setProblem("");
    const { columns: _, ...rest } = format;
    setFormat(Object.keys(next).length ? { ...rest, columns: next as Format["columns"] } : rest);
  };
  // A column can be kept by its heading, which is shown as the column it is now.
  const at = (name: Column) => {
    const kept = columns[name];
    if (typeof kept !== "string") return String(kept ?? "");
    const i = found.findIndex((heading) => heading.toLowerCase() === kept.toLowerCase());
    return i < 0 ? "" : String(i + 1);
  };
  const shown = preview.data;
  return (
    <Sheet
      title={`Load a statement of ${account.name}`}
      submit={shown?.added ? `Load ${shown.added} line${shown.added === 1 ? "" : "s"}` : "Load it"}
      busy={save.isPending}
      problem={problem || save.error?.message}
      close={close}
      onSubmit={() => {
        if (!shown) return setProblem(file ? "The file can't be read yet." : "Choose a file first.");
        if (!shown.added) return setProblem("There is nothing new in this file.");
        setProblem("");
        save.mutate(body, {
          onSuccess: ({ added }) => {
            say(`${added} line${added === 1 ? " is" : "s are"} loaded. Match them next.`);
            close();
          },
        });
      }}
    >
      <p className="muted">
        Save the statement on your bank's site as a CSV file. Files may overlap: lines that are there already
        aren't added again.
      </p>
      <label className="field">
        The file
        <input
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
          required
          onChange={(e) => choose(e.target.files?.[0])}
        />
      </label>
      {file && preview.isFetching && !shown && <p role="status">Reading the file…</p>}
      {file && preview.error && (
        <p className="problem" role="alert">
          {preview.error.message}
          {refused(preview.error) && " Say below which column is which."}
        </p>
      )}
      {file && preview.error && !refused(preview.error) && (
        <button type="button" className="button quiet" onClick={() => preview.refetch()}>
          Try again
        </button>
      )}
      {file && shown && (
        <>
          <dl className="facts">
            <div>
              <dt>Days</dt>
              <dd>
                {dayFull(shown.from, today)} to {dayFull(shown.to, today)}
              </dd>
            </div>
            <div>
              <dt>New lines</dt>
              <dd>{shown.added}</dd>
            </div>
            {shown.known > 0 && (
              <div>
                <dt>There already</dt>
                <dd>{shown.known}</dd>
              </div>
            )}
            {shown.reconciled > 0 && (
              <div>
                <dt>Left out, their days are reconciled</dt>
                <dd>{shown.reconciled}</dd>
              </div>
            )}
            <div>
              <dt>Money in</dt>
              <dd>{money(shown.moneyIn)}</dd>
            </div>
            <div>
              <dt>Money out</dt>
              <dd>{money(Math.abs(shown.moneyOut))}</dd>
            </div>
          </dl>
          <h3>The first lines, as they are read</h3>
          <ul className="plain">
            {shown.lines.slice(0, 5).map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a file can hold the same line twice
              <li key={i}>
                {dayFull(line.postedOn, today)}, {line.description}: <strong>{moved(line.amount)}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
      {file && (
        <details open={columnsOpen} onToggle={(e) => setColumnsOpen(e.currentTarget.open)}>
          <summary>Something is read wrongly</summary>
          <label className="field">
            Dates
            <select
              value={format.dates ?? "mdy"}
              onChange={(e) => setFormat({ ...format, dates: e.target.value as "mdy" })}
            >
              {Object.entries(DATES).map(([key, words]) => (
                <option key={key} value={key}>
                  {words}
                </option>
              ))}
            </select>
          </label>
          <div className="ticks">
            <label>
              <input
                type="checkbox"
                checked={!!format.flip}
                onChange={(e) => setFormat({ ...format, flip: e.target.checked })}
              />
              Money in and money out are the wrong way round
            </label>
          </div>
          {Object.entries(COLUMNS).map(([name, words]) => (
            <label key={name} className="field">
              {words}
              <select value={at(name as Column)} onChange={(e) => column(name as Column, e.target.value)}>
                <option value="">{format.columns ? "Not in the file" : "Found by its heading"}</option>
                {found.map((heading, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: two columns can have one heading
                  <option key={i} value={i + 1}>
                    {i + 1}. {heading}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <p className="muted">Your choices are kept for this account's next file.</p>
        </details>
      )}
    </Sheet>
  );
}
