import type { Result } from "@olliefms/sdk";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { NotFound, useInstall, useTitle } from "../app.js";
import { openedOn } from "../save.js";
import { when } from "../time.js";
import { useCan } from "../trips/queries.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { type Field, fieldsOf, type Module, settingsBody } from "./model.js";
import { READS, useModule, useModuleSettings, useModules, useSettingsSave } from "./queries.js";

const wrongWith = ({ enabled, events, connection }: Module) =>
  connection?.status === "error"
    ? "Connection lost"
    : enabled && events?.error
      ? "Stopped"
      : enabled && connection?.status === "not_connected"
        ? "Not connected"
        : undefined;

export function Modules() {
  const query = useModules();
  useTitle("Modules");
  return (
    <>
      <h1>Modules</h1>
      <Reading query={query} what="Modules">
        {query.data?.length ? (
          <section className="card list" aria-label="Modules">
            <ul>
              {query.data.map((module) => (
                <li key={module.name} className="load">
                  <span>
                    <Link to={`/settings/modules/${encodeURIComponent(module.name)}`}>
                      <strong>{module.title}</strong>
                    </Link>
                    <span className="muted">{module.description ?? `By ${module.publisher}`}</span>
                  </span>
                  <span className="muted">{module.enabled ? "On" : "Off"}</span>
                  <span className="late">{wrongWith(module)}</span>
                  <span />
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <p className="card">No modules installed.</p>
        )}
      </Reading>
    </>
  );
}

export function ModulePage() {
  const { name = "" } = useParams();
  const query = useModule(name);
  if (query.data === null) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/settings/modules">Modules</Link>
      </p>
      <Reading query={query} what="This module">
        {query.data && <Detail module={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ module }: { module: Module }) {
  const { client } = useInstall().session;
  const may = useCan();
  const { name, title, enabled, events, connection } = module;
  useTitle(title);
  const stopped = enabled && events?.error;
  return (
    <>
      <header className="top">
        <h1>{title}</h1>
        {may("modules.update") && (
          <div className="actions">
            <Opens
              main={!enabled}
              sheet={(close) => (
                <Sure
                  title={enabled ? `Turn ${title} off?` : `Turn ${title} on?`}
                  submit={enabled ? "Turn off" : "Turn on"}
                  dismiss="Cancel"
                  words={
                    enabled
                      ? "It misses events while off. Settings and data are kept."
                      : "It processes new events only."
                  }
                  done={enabled ? `${title} is off.` : `${title} is on.`}
                  change={(idempotencyKey) =>
                    client.modules.update(name, { enabled: !enabled }, { idempotencyKey })
                  }
                  reads={READS}
                  close={close}
                />
              )}
            >
              {enabled ? "Turn off" : "Turn on"}
            </Opens>
          </div>
        )}
      </header>
      {module.description && <p className="lead">{module.description}</p>}
      {stopped && (
        <div className="problem">
          <p>Stopped with an error: {events.error}</p>
          {may("modules.update") && (
            <Opens
              sheet={(close) => (
                <Sure
                  title={`Resume ${title}?`}
                  submit="Resume"
                  dismiss="Cancel"
                  words="Resumes where it stopped."
                  done={`${title} resumed.`}
                  change={(idempotencyKey) =>
                    client.modules.update(name, { enabled: true }, { idempotencyKey })
                  }
                  reads={READS}
                  close={close}
                />
              )}
            >
              Resume
            </Opens>
          )}
        </div>
      )}
      <div className="trip">
        <div>
          {module.hasSettings && may("modules.settings.get") && <Settings module={module} />}
          {connection && <Connection module={module} connection={connection} />}
        </div>
        <div>
          <section className="card">
            <h2>Details</h2>
            <dl className="facts">
              <div>
                <dt>Status</dt>
                <dd>{enabled ? "On" : "Off"}</dd>
              </div>
              <div>
                <dt>From</dt>
                <dd>{module.publisher}</dd>
              </div>
              <div>
                <dt>Version</dt>
                <dd>{module.version}</dd>
              </div>
              <div>
                <dt>License</dt>
                <dd>{module.license}</dd>
              </div>
            </dl>
            {module.scopes.length > 0 && (
              <>
                <h3>Scopes added</h3>
                <p className="muted">Assign these in Users.</p>
                <dl className="facts">
                  {module.scopes.map((scope) => (
                    <div key={scope.name}>
                      <dt className="address">{scope.name}</dt>
                      <dd>{scope.description}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function Connection({
  module: { name, title },
  connection,
}: {
  module: Module;
  connection: NonNullable<Module["connection"]>;
}) {
  const { client } = useInstall().session;
  const may = useCan();
  const [asked] = useSearchParams();
  const { status, account, error, connectedAt } = connection;
  const save = useSettingsSave((_: null) =>
    client.modules.connect(name, {
      returnTo: `${location.origin}/settings/modules/${encodeURIComponent(name)}`,
    }),
  );
  return (
    <section className="card">
      <h2>Connection</h2>
      {asked.get("connect") === "error" && status !== "connected" && (
        <p className="problem" role="alert">
          Connection failed. Try again and approve access when asked.
        </p>
      )}
      <p>
        {status === "connected"
          ? `Connected${account ? ` to ${account}` : ""}${connectedAt ? ` since ${when(connectedAt)}` : ""}.`
          : status === "error"
            ? `Connection${account ? ` to ${account}` : ""} lost. Reconnect.`
            : "Not connected."}
      </p>
      {status === "error" && error && <p className="muted">Message: {error}</p>}
      {save.error && (
        <p className="problem" role="alert">
          {save.error.message}
        </p>
      )}
      <div className="actions">
        {status !== "connected" && may("modules.connect") && (
          <button
            type="button"
            className="button"
            disabled={save.isPending}
            onClick={() =>
              save.mutate(null, {
                onSuccess: ({ url }) => {
                  // A module makes this address. Only a web page may open in place of the app.
                  if (/^https?:$/.test(new URL(url).protocol)) location.assign(url);
                },
              })
            }
          >
            <Glyph>Connect</Glyph>
          </button>
        )}
        {status !== "not_connected" && may("modules.disconnect") && (
          <Opens
            sheet={(close) => (
              <Sure
                title={`Disconnect ${title}?`}
                submit="Disconnect"
                dismiss="Cancel"
                words="Access is revoked. Data already sent isn't removed."
                done={`${title} is disconnected.`}
                change={() => client.modules.disconnect(name)}
                reads={READS}
                close={close}
              />
            )}
          >
            Disconnect
          </Opens>
        )}
      </div>
    </section>
  );
}

type Values = Result<"modules.settings.get">;
const valueSays = (field: Field, { values, secrets }: Values): string => {
  if (field.secret) return (secrets as Record<string, boolean>)[field.name] ? "Set (hidden)" : "Not set";
  const value = (values as Record<string, unknown>)[field.name];
  if (value === undefined || value === null || value === "") return "Not set";
  return typeof value === "boolean" ? (value ? "Yes" : "No") : String(value);
};

function Settings({ module }: { module: Module }) {
  const may = useCan();
  const query = useModuleSettings(module.name);
  // The form writes all of them, so it starts from what the server says now.
  const now = query.isFetchedAfterMount ? query.data : undefined;
  const fields = now && fieldsOf(now.schema);
  return (
    <section className="card">
      <h2>Settings</h2>
      <Reading query={{ ...query, data: now }} what="Settings">
        {now && fields && (
          <>
            <dl className="facts rules">
              {fields.map((field) => (
                <div key={field.name}>
                  <dt>
                    {field.label}
                    {field.about && <span className="muted about">{field.about}</span>}
                  </dt>
                  <dd className="address">{valueSays(field, now)}</dd>
                </div>
              ))}
            </dl>
            {may("modules.settings.put") && (
              <Opens sheet={(close) => <SettingsForm module={module} was={now} close={close} />}>Edit</Opens>
            )}
          </>
        )}
      </Reading>
    </section>
  );
}

/** One the module no longer offers stays in the list while it is chosen, so that another can be. */
const optionsOf = ({ options }: Field, chosen: string): Record<string, string> => ({
  ...(chosen && !options.includes(chosen) ? { [chosen]: `${chosen}, no longer offered` } : {}),
  ...Object.fromEntries(options.map((option) => [option, option])),
});

function SettingsForm({ module, was: first, close }: { module: Module; was: Values; close: () => void }) {
  const { client } = useInstall().session;
  const [was] = useState(first);
  const [fields] = useState(() => fieldsOf(was.schema));
  const [now, setNow] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      fields.flatMap(({ name, secret }) => {
        const value = (was.values as Record<string, unknown>)[name];
        if (secret) return [[name, ""]];
        return [[name, String(value ?? "")]];
      }),
    ),
  );
  const [forget, setForget] = useState<string[]>([]);
  const [guard] = useState(() => openedOn("module"));
  const save = useSettingsSave(async (body: ReturnType<typeof settingsBody>, idempotencyKey) => {
    await guard(idempotencyKey, async () => {
      const { values, secrets } = await client.modules.settings.get(module.name);
      return JSON.stringify([values, secrets]) !== JSON.stringify([was.values, was.secrets]);
    });
    return client.modules.settings.put(module.name, body, { idempotencyKey });
  });
  const set = (name: string, value: string) => setNow((all) => ({ ...all, [name]: value }));
  return (
    <Sheet
      title={`${module.title}'s settings`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(settingsBody(fields, now, forget), {
          onSuccess: () => {
            say(`${module.title} settings saved.`);
            close();
          },
        })
      }
    >
      {fields.map((field) => {
        const { name, label, about, type, secret, required, standard } = field;
        const held = secret && (was.secrets as Record<string, boolean>)[name];
        const words = (
          <span>
            {label}
            {about && <span className="muted about">{about}</span>}
          </span>
        );
        if (type === "boolean" && standard !== undefined)
          return (
            <label key={name} className="tick">
              <input
                type="checkbox"
                checked={now[name] === "true"}
                onChange={(e) => set(name, String(e.target.checked))}
              />
              {words}
            </label>
          );
        const value = now[name] ?? "";
        if (type === "enum" || type === "boolean") {
          const options = type === "boolean" ? { true: "Yes", false: "No" } : optionsOf(field, value);
          return (
            <label key={name} className="field">
              {words}
              <select
                required={required && standard === undefined}
                value={value}
                onChange={(e) => set(name, e.target.value)}
              >
                {standard === undefined && <option value="">Not set</option>}
                {Object.entries(options).map(([option, says]) => (
                  <option key={option} value={option}>
                    {says}
                  </option>
                ))}
              </select>
            </label>
          );
        }
        return (
          <div key={name}>
            <label className="field">
              {words}
              <input
                {...(type === "integer"
                  ? { type: "number", inputMode: "numeric", step: 1, min: field.min, max: field.max }
                  : {
                      type: secret ? "password" : "text",
                      minLength: field.min,
                      maxLength: field.max ?? 10_000,
                      autoComplete: secret ? "new-password" : "off",
                    })}
                required={required && standard === undefined && !(held && !forget.includes(name))}
                placeholder={
                  held
                    ? "Set. Enter a new value to replace it"
                    : standard === undefined || secret
                      ? undefined
                      : `When empty: ${standard}`
                }
                value={value}
                onChange={(e) => set(name, e.target.value)}
              />
            </label>
            {held && !required && !now[name] && (
              <label className="tick">
                <input
                  type="checkbox"
                  checked={forget.includes(name)}
                  onChange={(e) =>
                    setForget(e.target.checked ? [...forget, name] : forget.filter((other) => other !== name))
                  }
                />
                Clear
                <span className="hidden">, {label}</span>
              </label>
            )}
          </div>
        );
      })}
    </Sheet>
  );
}
