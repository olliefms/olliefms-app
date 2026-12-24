import { Link } from "react-router";
import { useInstall, useMe, useOnline, useTitle } from "../app.js";
import { SignInAgain } from "../export/Export.js";
import { size } from "../export/model.js";
import { refused } from "../save.js";
import type { Program } from "../settings/model.js";
import { READS, usePrograms, useSettingsSave } from "../settings/queries.js";
import { dayOf, when } from "../time.js";
import { useCan } from "../trips/queries.js";
import { Copy } from "../ui/Copy.js";
import { Once } from "../ui/Once.js";
import { Reading } from "../ui/Reading.js";
import { Recorded } from "../ui/Recorded.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens, useSheets } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { going, paySays, runName, STATUS, type State, seesImport, sendCommand } from "./model.js";
import { KEY, useImport } from "./queries.js";
import { TrialForm } from "./TrialForm.js";

const GUIDE = "https://github.com/olliefms/olliefms-server/blob/main/docs/operations/v2-migration.md";

/** The owner's page for bringing a company in from OllieFMS v2, under Settings. */
export function ImportPage() {
  useTitle("Import from v2");
  return (
    <>
      <h1>Import from OllieFMS v2</h1>
      {seesImport(useMe()) ? (
        <Steps />
      ) : (
        <SignInAgain
          label="Import from OllieFMS v2"
          words="Owners can import. If that's you, sign in again to get access."
        />
      )}
    </>
  );
}

function Steps() {
  const query = useImport();
  const state = query.data;
  return (
    <Reading query={query} what="The import">
      {state && (
        <>
          <div className="trip">
            <Sending />
            <Sent state={state} />
          </div>
          <Runs state={state} />
        </>
      )}
    </Reading>
  );
}

/** The account the export tool signs in with, and how it is told to send. */
function Sending() {
  const { config } = useInstall();
  const may = useCan();
  const programs = usePrograms().data;
  const only = `${useMe().scopePrefix}company:import`;
  const keys = programs?.filter(({ kind, scopes }) => kind === "service" && scopes?.join() === only);
  return (
    <section className="card" aria-labelledby="v2-send">
      <h2 id="v2-send">1. Send the export</h2>
      <p>
        Export v2 with <a href={`${GUIDE}#1-export`}>olliefms-v2-export</a>, then send it with a key:
      </p>
      <p className="command">
        <Copy value={sendCommand(config.server)} what="command" />
      </p>
      {programs === null ? (
        <p className="muted">
          Create the key at your identity provider, with access to <code>{only}</code>.
        </p>
      ) : !may("idp.clients.list") ? (
        <p className="muted">
          Ask an administrator for a key with access to <code>{only}</code>.
        </p>
      ) : (
        <>
          {!!keys?.length && (
            <ul className="plain keys">
              {keys.map((key) => (
                <Key key={key.clientId} program={key} />
              ))}
            </ul>
          )}
          {may("idp.clients.create") && (
            <div className="actions">
              <Opens main={!keys?.length} sheet={(close) => <NewKey scope={only} close={close} />}>
                Create key
              </Opens>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Key({ program }: { program: Program }) {
  const { client } = useInstall().session;
  const may = useCan();
  const { clientId, lastUsedAt, status } = program;
  const name = program.name || clientId;
  return (
    <li>
      <span>
        <Link to={`/settings/programs/${encodeURIComponent(clientId)}`}>{name}</Link>{" "}
        <span className="muted">
          {status === "disabled" ? "Off" : lastUsedAt ? `Last used ${when(lastUsedAt)}` : "Never used"}
        </span>
      </span>
      {may("idp.clients.remove") && (
        <Opens
          about={name}
          sheet={(close) => (
            <Sure
              title={`Remove ${name}?`}
              submit="Remove"
              dismiss="Cancel"
              words="The export tool can no longer connect with it."
              done={`${name} removed.`}
              change={(idempotencyKey) => client.idp.clients.remove(clientId, { idempotencyKey })}
              reads={READS}
              close={close}
            />
          )}
        >
          Remove
        </Opens>
      )}
    </li>
  );
}

function NewKey({ scope, close }: { scope: string; close: () => void }) {
  const { client } = useInstall().session;
  const show = useSheets();
  // The answer holds a secret, so the server keeps no copy to give again.
  const save = useSettingsSave((_: null) =>
    client.idp.clients.create({
      kind: "service",
      name: "Move from v2",
      description: "Import from OllieFMS v2",
      scopes: [scope],
      allowPrivileged: true,
    }),
  );
  return (
    <Sheet
      title="Create a key?"
      submit="Create"
      busy={save.isPending}
      problem={
        save.error && !refused(save.error)
          ? `${save.error.message} If a key was added to the list, remove it and create another.`
          : save.error?.message
      }
      close={close}
      onSubmit={() =>
        save.mutate(null, {
          onSuccess: ({ client: made, clientSecret }) => {
            close();
            show((shut) => (
              <Once
                title="Key for the export tool"
                items={[
                  ["OLLIEFMS_CLIENT_ID", made.clientId],
                  ["OLLIEFMS_CLIENT_SECRET", clientSecret ?? ""],
                ]}
                words="Set these as environment variables where the export tool runs. The secret won't be shown again."
                close={shut}
              />
            ));
          },
        })
      }
    >
      <p>
        Whoever has it can import and replace this company's records. Keep it private, and remove it after the
        move.
      </p>
    </Sheet>
  );
}

/** What arrived of the export. */
function Sent({ state: { upload, runs } }: { state: State }) {
  const { client } = useInstall().session;
  return (
    <section className="card" aria-labelledby="v2-sent">
      <h2 id="v2-sent">2. Export received</h2>
      {!upload ? (
        <p className="muted">Nothing yet.</p>
      ) : (
        <>
          <dl className="facts">
            {upload.exportedAt && (
              <div>
                <dt>Exported</dt>
                <dd>{Number.isNaN(Date.parse(upload.exportedAt)) ? "Unknown" : when(upload.exportedAt)}</dd>
              </div>
            )}
            <div>
              <dt>Received</dt>
              <dd>
                {upload.complete
                  ? `All, ${size(upload.bytes.total)}`
                  : `${size(upload.bytes.received)} of ${size(upload.bytes.total)}`}
              </dd>
            </div>
          </dl>
          {!upload.complete && (
            <>
              <progress
                className="wide"
                aria-label="Export received"
                max={upload.bytes.total || 1}
                value={upload.bytes.received}
              />
              <p className="muted">If sending stopped, run the command again to send the rest.</p>
            </>
          )}
          <div className="actions">
            {!runs.some(going) && (
              <Opens
                sheet={(close) => (
                  <Sure
                    title="Delete the export?"
                    submit="Delete"
                    dismiss="Cancel"
                    words="It is deleted from this server. What was imported stays."
                    done="Export deleted."
                    change={() => client.v2Import.discard()}
                    reads={[KEY]}
                    close={close}
                  />
                )}
              >
                Delete export
              </Opens>
            )}
            <span className="muted">
              Deleted automatically {when(upload.deletedAfter)} unless it's used before.
            </span>
          </div>
        </>
      )}
    </section>
  );
}

function Runs({ state }: { state: State }) {
  const online = useOnline();
  const show = useSheets();
  const today = dayOf(Date.now());
  const ready = !!state.upload?.complete && !state.runs.some(going);
  const { runs } = state;
  return (
    <section className="card scroll" aria-labelledby="v2-runs">
      <header className="top">
        <h2 id="v2-runs">3. Try, then import</h2>
        <div className="actions">
          <button
            type="button"
            className="button"
            disabled={!online || !ready}
            onClick={() => show((close) => <TrialForm state={state} last={runs[0]} close={close} />)}
          >
            Start trial run
          </button>
        </div>
      </header>
      <p className="muted">A trial run saves nothing. Read its report, then import it.</p>
      {runs.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Run</th>
              <th>Status</th>
              <th>Driver pay</th>
              <th>By</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.id}>
                <td>
                  <Link to={`/settings/import/${run.id}`}>
                    {runName(run)}, <Recorded at={run.createdAt} />
                  </Link>
                </td>
                <td className={run.status === "failed" ? "late" : undefined}>{STATUS[run.status]}</td>
                <td>{paySays(run.options.payFrom, today)}</td>
                <td>{run.by.name ?? "Unknown"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
