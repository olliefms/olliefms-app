import { discover, discoverServer } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { NotFound, useInstall, useMe, useTitle } from "../app.js";
import { refused } from "../save.js";
import { when } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { Once } from "../ui/Once.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens, useSheets } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import {
  areaSays,
  areasOf,
  capital,
  covers,
  kindSays,
  type Program,
  privileges,
  programIn,
  ticked,
} from "./model.js";
import {
  READS,
  useAllWebhooks,
  useCatalog,
  usePeople,
  useProgram,
  usePrograms,
  useSettingsSave,
} from "./queries.js";

const nameOf = (program: Program) => program.name || program.clientId;
function removalSays(kind: Program["kind"], off: boolean) {
  if (kind === "service") return "Permanent. Its records are kept.";
  if (kind !== "metadata")
    return "Permanent, and ends its sessions. Its records are kept. If it's in the server configuration, turn it off instead, or it returns at the next restart.";
  return off
    ? "This unblocks it. It returns, turned on, the next time someone signs in with it."
    : "Ends its sessions. It returns the next time someone signs in with it. To block it, turn it off instead.";
}
const usedSays = ({ lastUsedAt }: Program) => (lastUsedAt ? `Last used ${when(lastUsedAt)}` : "Never used");
const LOST = "Check the list first: if it was added, open it and create a new secret.";

export function Programs() {
  const may = useCan();
  const query = usePrograms();
  useTitle("Integrations");
  return (
    <>
      <header className="top">
        <h1>Integrations</h1>
        {query.data && may("idp.clients.create") && (
          <div className="actions">
            <Opens main sheet={(close) => <AddService close={close} />}>
              Add integration
            </Opens>
            <Opens sheet={(close) => <AddApp close={close} />}>Add sign-in app</Opens>
          </div>
        )}
      </header>
      <Reading query={query} what="Integrations">
        {query.data === null ? (
          <p className="card">Integrations are managed by your identity provider.</p>
        ) : (
          <section className="card list" aria-label="Integrations">
            <ul>
              {query.data?.map((program) => (
                <li key={program.clientId} className="load">
                  <span>
                    <Link to={`/settings/programs/${encodeURIComponent(program.clientId)}`}>
                      <strong>{nameOf(program)}</strong>
                    </Link>
                    <span className="muted">{program.description || kindSays(program)}</span>
                  </span>
                  <span className="muted">{usedSays(program)}</span>
                  <span className="late">{program.status === "disabled" && "Off"}</span>
                  <span />
                </li>
              ))}
            </ul>
          </section>
        )}
      </Reading>
      {may("webhooks.adminList") && <AllWebhooks />}
    </>
  );
}

/** Everybody's webhooks, for whoever answers for where the company's news goes. */
function AllWebhooks() {
  const { client } = useInstall().session;
  const query = useAllWebhooks();
  const people = usePeople().data;
  const whose = (id: string) => people?.find((person) => person.id === id)?.displayName ?? "An integration";
  return (
    <>
      <h2>Webhooks</h2>
      <p className="muted">
        Users' personal webhooks. Set up under <Link to="/notifications/webhooks">Notifications</Link>.
      </p>
      <Reading query={query} what="Webhooks">
        <section className="card list" aria-label="Webhooks">
          <ul>
            {query.data?.map((hook) => (
              <li key={hook.id} className="load acts">
                <span>
                  <strong className="address">{hook.url}</strong>
                  <span className="muted">
                    {whose(hook.principalId)}
                    {hook.description && `: ${hook.description}`}
                  </span>
                </span>
                <span className="muted">
                  {hook.lastSuccessAt ? `Last reached ${when(hook.lastSuccessAt)}` : "Never reached"}
                </span>
                <span className="late">{!hook.enabled && "Off"}</span>
                {hook.enabled && (
                  <span className="actions">
                    <Opens
                      about={hook.url}
                      sheet={(close) => (
                        <Sure
                          title="Turn off this webhook?"
                          submit="Turn off"
                          dismiss="Cancel"
                          words={`Stops sending to ${hook.url}. ${whose(hook.principalId)} can turn it on again.`}
                          done="Webhook turned off."
                          change={(idempotencyKey) =>
                            client.webhooks.adminDisable(hook.id, { idempotencyKey })
                          }
                          reads={[...READS, "notices"]}
                          close={close}
                        />
                      )}
                    >
                      Turn off
                    </Opens>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {!query.data?.length && <p className="muted">None.</p>}
        </section>
      </Reading>
    </>
  );
}

export function ProgramPage() {
  const query = useProgram(programIn(useLocation().pathname));
  if (query.data === null) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/settings/programs">Integrations</Link>
      </p>
      <Reading query={query} what="This integration">
        {query.data && <Detail program={query.data} />}
      </Reading>
    </>
  );
}

/** Where a program asks for its token, as the server says it. */
function useDoors() {
  const { config } = useInstall();
  return useQuery({
    queryKey: ["settings", "doors"],
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      const { issuer, resource } = await discoverServer(config.server);
      const { token_endpoint, authorization_endpoint } = await discover(issuer);
      return { token: token_endpoint, authorize: authorization_endpoint, resource };
    },
  });
}

function Detail({ program }: { program: Program }) {
  const { session, config } = useInstall();
  const { client } = session;
  const me = useMe();
  const may = useCan();
  const go = useNavigate();
  const doors = useDoors().data;
  const catalog = useCatalog().data;
  const name = nameOf(program);
  useTitle(name);
  const { clientId, kind, scopes } = program;
  const off = program.status === "disabled" || program.principalStatus === "disabled";
  const service = kind === "service";
  // The server learns of these by the address they sign in with, so there is nothing to set up.
  const agent = kind === "metadata";
  // Turning off or removing this very app would shut everybody out of the page that turns it on.
  const self = clientId === config.clientId;
  // The server lets nobody change a program that can do more than they can. Positions are the
  // exception: only programs report them. A scope of a module that is gone counts for nothing.
  const theirs =
    !service ||
    covers(
      me.scopes,
      (scopes ?? []).filter(
        (scope) => scope !== `${me.scopePrefix}${POSITIONS}` && (!catalog || catalog.includes(scope)),
      ),
    );
  const areas = areasOf(scopes ?? [], me.scopePrefix, true);
  return (
    <>
      <h1>{name}</h1>
      {agent && <p className="muted">{kindSays(program)}</p>}
      {off && <p className="old">Off: no access.</p>}
      {self && <p className="muted">This is the app you're using. It can't be turned off here.</p>}
      {!theirs && <p className="muted">It has more access than you, so you can't edit it.</p>}
      <div className="trip">
        <div>
          <section className="card">
            <h2>Access</h2>
            {service ? (
              <>
                <dl className="facts">
                  {areas.map((area) => (
                    <div key={area.key}>
                      <dt>{area.label}</dt>
                      <dd>{areaSays(area)}</dd>
                    </div>
                  ))}
                </dl>
                <p className="muted">
                  Access can't be changed. To change it, add a new integration and remove this one.
                </p>
              </>
            ) : (
              <p>
                {scopes ? "Limited to part of the user's access." : "Same access as the signed-in user."}{" "}
                {program.firstParty ? "No consent required." : "Requires user consent."}
              </p>
            )}
          </section>
        </div>
        <div>
          <section className="card">
            <h2>Connection</h2>
            <dl className="facts">
              <div>
                <dt>Client ID</dt>
                <dd className="address">{clientId}</dd>
              </div>
              {doors && !service && !agent && (
                <div>
                  <dt>Authorization URL</dt>
                  <dd className="address">{doors.authorize}</dd>
                </div>
              )}
              {doors && !agent && (
                <div>
                  <dt>Token URL</dt>
                  <dd className="address">{doors.token}</dd>
                </div>
              )}
              {doors?.resource && !agent && (
                <div>
                  <dt>Resource</dt>
                  <dd className="address">{doors.resource}</dd>
                </div>
              )}
              {program.redirectUris.length > 0 && (
                <div>
                  <dt>{program.redirectUris.length === 1 ? "Redirect URI" : "Redirect URIs"}</dt>
                  <dd className="address">
                    {program.redirectUris.map((uri) => (
                      <div key={uri}>{uri}</div>
                    ))}
                  </dd>
                </div>
              )}
              <div>
                <dt>Last used</dt>
                <dd>{program.lastUsedAt ? when(program.lastUsedAt) : "Never"}</dd>
              </div>
            </dl>
            {program.type === "confidential" && theirs && may("idp.clients.rotateSecret") && (
              <div className="actions">
                <Opens sheet={(close) => <NewSecret program={program} close={close} />}>New secret</Opens>
              </div>
            )}
          </section>
          {theirs && !self && may("idp.clients.disable") && (
            <section className="card">
              <h2>{off ? "Turn on" : "Turn off"}</h2>
              <p>
                {off
                  ? service
                    ? "It can connect again with the same secret and access."
                    : "Users can sign in again."
                  : service
                    ? "Access is blocked immediately. You can turn it on again."
                    : "Blocks sign-in and ends sessions within minutes. You can turn it on again."}
              </p>
              <div className="actions">
                <Opens
                  sheet={(close) => (
                    <Sure
                      title={off ? `Turn ${name} on again?` : `Turn ${name} off?`}
                      submit={off ? "Turn on" : "Turn off"}
                      dismiss="Cancel"
                      words={
                        off
                          ? service
                            ? "Restores access. If the secret was exposed, create a new one."
                            : "Users must sign in again."
                          : "It stops working until turned on again."
                      }
                      done={off ? `${name} is on.` : `${name} is off.`}
                      change={(idempotencyKey) =>
                        off
                          ? client.idp.clients.enable(clientId, { idempotencyKey })
                          : client.idp.clients.disable(clientId, { idempotencyKey })
                      }
                      reads={READS}
                      close={close}
                    />
                  )}
                >
                  {off ? "Turn on" : "Turn off"}
                </Opens>
                <Opens
                  sheet={(close) => (
                    <Sure
                      title={`Remove ${name}?`}
                      submit="Remove"
                      dismiss="Cancel"
                      words={removalSays(kind, off)}
                      done={`${name} removed.`}
                      change={(idempotencyKey) => client.idp.clients.remove(clientId, { idempotencyKey })}
                      after={() => go("/settings/programs")}
                      reads={READS}
                      close={close}
                    />
                  )}
                >
                  Remove
                </Opens>
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

const SECRET = "Keep these private. The secret won't be shown again.";

/** Shows a new secret with what else the program's settings ask for. */
function useShowSecret() {
  const show = useSheets();
  const doors = useDoors().data;
  return (name: string, clientId: string, secret: string | null) =>
    show((shut) => (
      <Once
        title={`Set up ${name}`}
        items={(
          [
            ["Client ID", clientId],
            ["Secret", secret],
            ["Token URL", doors?.token],
            ["Resource", doors?.resource],
          ] as const
        ).flatMap(([label, value]): [string, string][] => (value ? [[label, value]] : []))}
        words={secret ? SECRET : "Enter these in the app's settings."}
        close={shut}
      />
    ));
}

function NewSecret({ program, close }: { program: Program; close: () => void }) {
  const { client } = useInstall().session;
  const show = useShowSecret();
  const save = useSettingsSave((_: null) => client.idp.clients.rotateSecret(program.clientId));
  return (
    <Sheet
      title={`New secret for ${nameOf(program)}?`}
      submit="Create"
      busy={save.isPending}
      problem={
        save.error && !refused(save.error)
          ? `${save.error.message} The old secret may no longer work. Create another.`
          : save.error?.message
      }
      close={close}
      onSubmit={() =>
        save.mutate(null, {
          onSuccess: ({ clientSecret }) => {
            close();
            show(nameOf(program), program.clientId, clientSecret);
          },
        })
      }
    >
      <p>
        The old secret stops working immediately. If it was exposed, also turn the integration off for an hour
        to end open connections.
      </p>
    </Sheet>
  );
}

const POSITIONS = "positions:write";
const addingSays = (error: Error | null) =>
  !error ? undefined : refused(error) ? error.message : `${error.message} ${LOST}`;

function AddService({ close }: { close: () => void }) {
  const { client } = useInstall().session;
  const me = useMe();
  const show = useShowSecret();
  const boxes = useBoxes({ name: "", description: "" });
  const [scopes, setScopes] = useState<string[]>([]);
  const [none, setNone] = useState(false);
  const full = (scope: string) => `${me.scopePrefix}${scope}`;
  // A program has no trips, truck or pay of its own. Reporting where trucks are is for programs alone.
  const areas = areasOf(
    [...new Set([...me.scopes.filter((scope) => !scope.endsWith(":self")), full(POSITIONS)])],
    me.scopePrefix,
  );
  const strong = privileges(scopes, me.scopePrefix);
  // The answer holds a secret, so the server keeps no copy to give again.
  const save = useSettingsSave((body: Parameters<typeof client.idp.clients.create>[0]) =>
    client.idp.clients.create(body),
  );
  return (
    <Sheet
      title="Add integration"
      submit="Add"
      busy={save.isPending}
      problem={none ? "Select at least one permission." : addingSays(save.error)}
      close={close}
      onSubmit={() => {
        setNone(!scopes.length);
        if (!scopes.length) return;
        const description = boxes.typed("description");
        save.mutate(
          {
            kind: "service",
            name: boxes.typed("name"),
            scopes,
            ...(description ? { description } : {}),
            ...(strong.length ? { allowPrivileged: true } : {}),
          },
          {
            onSuccess: ({ client: made, clientSecret }) => {
              say(`${nameOf(made)} added.`);
              close();
              show(nameOf(made), made.clientId, clientSecret);
            },
          },
        );
      }}
    >
      <p className="muted">For software that runs on its own. You'll get an ID and a secret.</p>
      {boxes.line("name", "Name", { required: true, most: 80 })}
      {boxes.line("description", "Description")}
      {areas.map((area) => (
        <fieldset key={area.key} className="access">
          <legend>{area.label}</legend>
          {area.can.map((access) => (
            <label key={access.scope}>
              <input
                type="checkbox"
                checked={scopes.includes(access.scope)}
                onChange={(e) =>
                  setScopes(
                    // One that only reports positions has no need to see them.
                    access.scope === full(POSITIONS) && e.target.checked
                      ? [...scopes, access.scope]
                      : ticked(scopes, area, access, e.target.checked),
                  )
                }
              />
              {capital(access.verb)}
            </label>
          ))}
        </fieldset>
      ))}
      {strong.length > 0 && (
        <p className="old" role="status">
          Warning: it can {strong.join(", and ")}.
        </p>
      )}
    </Sheet>
  );
}

function AddApp({ close }: { close: () => void }) {
  const { client } = useInstall().session;
  const show = useShowSecret();
  const boxes = useBoxes({ name: "", uri: "" });
  const [secret, setSecret] = useState(true);
  const save = useSettingsSave((body: Parameters<typeof client.idp.clients.create>[0]) =>
    client.idp.clients.create(body),
  );
  return (
    <Sheet
      title="Add sign-in app"
      submit="Add"
      busy={save.isPending}
      problem={addingSays(save.error)}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            kind: "interactive",
            name: boxes.typed("name"),
            redirectUris: [boxes.typed("uri")],
            ...(secret ? {} : { authMethod: "none" }),
          },
          {
            onSuccess: ({ client: made, clientSecret }) => {
              say(`${nameOf(made)} added.`);
              close();
              show(nameOf(made), made.clientId, clientSecret);
            },
          },
        )
      }
    >
      <p className="muted">Users sign in with their own account. It can't exceed their access.</p>
      {boxes.line("name", "Display name", { required: true, most: 80 })}
      <label className="field">
        Redirect URI
        <input
          type="url"
          required
          maxLength={2000}
          placeholder="https://"
          value={boxes.now.uri ?? ""}
          onChange={(e) => boxes.set("uri", e.target.value)}
        />
      </label>
      <p className="muted">Also called the callback URL.</p>
      <fieldset>
        <legend>Client type</legend>
        <label>
          <input type="radio" name="where" checked={secret} onChange={() => setSecret(true)} />
          Server (confidential)
        </label>
        <label>
          <input type="radio" name="where" checked={!secret} onChange={() => setSecret(false)} />
          Browser, mobile or desktop (public)
        </label>
      </fieldset>
    </Sheet>
  );
}
