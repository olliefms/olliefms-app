import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useInstall, useMe, useOnline, useTitle } from "../app.js";
import type { Session } from "../auth/session.js";
import { can } from "../features/model.js";
import { plain } from "../problem.js";
import { MINUTE } from "../time.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { Recorded } from "../ui/Recorded.js";
import { type Archive, downloads, type Progress } from "./downloads.js";
import { accountLink, closingSays, type Plan, rangeOf, size } from "./model.js";

/** The owner's page for taking everything out, under Settings. */
export function ExportPage() {
  const { company } = useMe();
  useTitle("Export data");
  const closing = company && closingSays(company);
  const link = company && accountLink(company);
  return (
    <>
      <h1>Export data</h1>
      {closing && (
        <p className="banner note">
          <span>{closing}</span>
          {link && <a href={link}>Manage account</a>}
        </p>
      )}
      <Export />
    </>
  );
}

/** Everything there is to download, for whoever may. */
export function Export() {
  return can(useMe(), "export.get") ? (
    <Archives />
  ) : (
    <SignInAgain label="Export data" words="Owners can export. If that's you, sign in again to get access." />
  );
}

/** The access came with a newer server, and a sign-in keeps what it began with. */
export function SignInAgain({ label, words }: { label: string; words: string }) {
  const { session } = useInstall();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const again = async () => {
    setBusy(true);
    setProblem("");
    try {
      await session.signIn(location.pathname + location.search + location.hash);
    } catch (e) {
      setProblem(`The sign-in page could not be opened. ${plain(e, "")}`);
      setBusy(false);
    }
  };
  return (
    <section className="card" aria-label={label}>
      <p>{words}</p>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <button type="button" className="button" disabled={busy} onClick={again}>
        {busy ? "Opening the sign-in page…" : "Sign in again"}
      </button>
    </section>
  );
}

const RECORDS = "records";
/** The books are brought up to date before the first byte. Asked again meanwhile, the server says it is busy. */
const SLOW = { timeoutMs: 10 * MINUTE, retry: false } as const;

interface Row extends Omit<Archive, "get"> {
  name: string;
  about: string;
  /** What its address was given for. Files are added to a range without changing it. */
  url: string;
  /** Known for the files, and not for the records. */
  bytes?: number;
}

function Archives() {
  const { client } = useInstall().session;
  const online = useOnline();
  const query = useQuery({
    queryKey: ["export"],
    queryFn: ({ signal }) => client.export.get({ signal }),
    staleTime: 0,
  });
  const states = useSyncExternalStore(downloads.subscribe, downloads.get);
  const busy = useSyncExternalStore(downloads.subscribe, downloads.busy);
  // Afterwards the server lists it, and knows of files added or gone meanwhile.
  const { refetch } = query;
  useEffect(() => {
    if (!busy) void refetch();
  }, [busy, refetch]);

  const rows = query.data ? rowsOf(query.data) : [];
  const start = (rows: Row[]) => {
    // Each is asked for when its turn comes, which can be an hour from now.
    downloads.start(
      rows.map(({ key, url, filename }) => ({
        key,
        filename,
        get: (signal) =>
          key === RECORDS
            ? client.export.records({ signal, ...SLOW })
            : client.export.files(rangeOf(url), { signal, ...SLOW }),
      })),
    );
  };
  const left = rows.filter(({ key }) => states.get(key)?.state !== "saved");
  // Only after a run that broke off: what was saved some time ago can be out of date.
  const rest = !busy && downloads.cut() && left.length > 0 && left.length < rows.length;
  return (
    <Reading query={query} what="The export">
      {query.data && (
        <>
          <section className="card export" aria-labelledby="export-files">
            <header className="top">
              <h2 id="export-files">Downloads</h2>
              <div className="actions">
                {busy && (
                  <button type="button" className="button quiet" onClick={() => downloads.stop()}>
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  className="button"
                  disabled={!online || busy}
                  onClick={() => start(rest ? left : rows)}
                >
                  {rest ? "Download the rest" : "Download all"}
                </button>
              </div>
            </header>
            <ul>
              {rows.map((row) => (
                <li key={row.key}>
                  <span>
                    <strong>{row.name}</strong> <span className="muted">{row.about}</span>
                  </span>
                  <Came progress={states.get(row.key)} bytes={row.bytes} name={row.name} />
                  <button
                    type="button"
                    className="button quiet"
                    disabled={!online || /^(waiting|loading)$/.test(states.get(row.key)?.state ?? "")}
                    onClick={() => start([row])}
                  >
                    <Glyph>Download</Glyph>
                    <span className="hidden"> {row.name}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="muted">Includes pay, license and medical card details.</p>
          </section>
          {query.data.downloads.length > 0 && (
            <section className="card" aria-labelledby="export-past">
              <h2 id="export-past">Recent downloads</h2>
              <table>
                <thead className="hidden">
                  <tr>
                    <th>When</th>
                    <th>What</th>
                    <th>Who</th>
                  </tr>
                </thead>
                <tbody>
                  {query.data.downloads.map(({ at, part, files, by }) => (
                    <tr key={`${at}${part}${files}${by.id}`}>
                      <td>
                        <Recorded at={at} />
                      </td>
                      <td>{part === "records" ? "Records" : filesSays(files ?? 0)}</td>
                      <td>{by.name ?? "Unknown"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}
    </Reading>
  );
}

const filesSays = (count: number) => `${count.toLocaleString("en-US")} ${count === 1 ? "file" : "files"}`;

function rowsOf(plan: Plan): Row[] {
  return [
    {
      key: RECORDS,
      url: plan.records.url,
      filename: plan.records.filename,
      name: "Records",
      about: "Spreadsheets and data files",
    },
    ...plan.files.map(({ url, filename, files, bytes }, i) => ({
      key: `${url} ${files} ${bytes}`,
      url,
      filename,
      bytes,
      name: plan.files.length > 1 ? `Files ${i + 1} of ${plan.files.length}` : "Files",
      about: `${filesSays(files)}, ${size(bytes)}`,
    })),
  ];
}

/** How far one has come. Only its end is read out: a count would be, several times a second. */
function Came({ progress, bytes, name }: { progress?: Progress; bytes?: number; name: string }) {
  return (
    <span className="came">
      {progress?.state === "loading" && (
        <>
          <progress
            aria-label={`Downloading ${name}`}
            max={bytes || 1}
            value={bytes ? Math.min(progress.bytes, bytes) : undefined}
          />
          {size(progress.bytes)}
        </>
      )}
      {progress?.state === "waiting" && <span className="muted">Waiting</span>}
      {/* Always there: a screen reader only reads out what changes in it. */}
      <span role="status">
        {progress?.state === "saved" && "Downloaded"}
        {progress?.state === "failed" && <span className="failed">{progress.why}</span>}
      </span>
    </span>
  );
}

/** Asks before the page is closed on a download, and ends them all with the sign-in. */
export function useDownloadsEnd(session: Session) {
  useEffect(() => session.onEnd(() => downloads.stop(true)), [session]);
  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => {
      if (downloads.busy()) e.preventDefault();
    };
    addEventListener("beforeunload", ask);
    return () => removeEventListener("beforeunload", ask);
  }, []);
}
