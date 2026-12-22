import { discover, discoverServer } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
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
import { areaSays, areasOf, capital, covers, type Program, ticked } from "./model.js";
import {
  READS,
  useAllWebhooks,
  useCatalog,
  usePeople,
  useProgram,
  usePrograms,
  useSettingsSave,
} from "./queries.js";

const KINDS: Record<Program["kind"], string> = {
  service: "Works on its own",
  interactive: "People sign in to it",
  dynamic: "People sign in to it. It registered itself",
};
const nameOf = (program: Program) => program.name || program.clientId;
const usedSays = ({ lastUsedAt }: Program) => (lastUsedAt ? `Last used ${when(lastUsedAt)}` : "Never used");
const LOST =
  "Look at the list before you try again: if it is there, open it and make a new secret instead of adding it twice.";

export function Programs() {
  const may = useCan();
  const query = usePrograms();
  useTitle("Connected programs");
  return (
    <>
      <p>
        <Link to="/settings">Settings</Link>
      </p>
      <header className="top">
        <h1>Connected programs</h1>
        {query.data && may("idp.clients.create") && (
          <div className="actions">
            <Opens main sheet={(close) => <AddService close={close} />}>
              Add a program
            </Opens>
            <Opens sheet={(close) => <AddApp close={close} />}>Add an app people sign in to</Opens>
          </div>
        )}
      </header>
      <p className="lead">
        Other software that works with your company's records. Each gets its own access, which you can take
        away without touching anybody's account.
      </p>
      <Reading query={query} what="Programs">
        {query.data === null ? (
          <p className="card">
            Your server uses an outside identity provider, so programs are added there and not here.
          </p>
        ) : (
          <section className="card list" aria-label="Programs">
            <ul>
              {query.data?.map((program) => (
                <li key={program.clientId} className="load">
                  <span>
                    <Link to={`/settings/programs/${encodeURIComponent(program.clientId)}`}>
                      <strong>{nameOf(program)}</strong>
                    </Link>
                    <span className="muted">{program.description || KINDS[program.kind]}</span>
                  </span>
                  <span className="muted">{usedSays(program)}</span>
                  <span className="late">{program.status === "disabled" && "Turned off"}</span>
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
  const whose = (id: string) => people?.find((person) => person.id === id)?.displayName ?? "A program";
  return (
    <>
      <h2>Webhooks</h2>
      <p className="muted">
        Addresses that people have their own notifications sent to. Each person sets up theirs under{" "}
        <Link to="/notifications/webhooks">Notifications</Link>.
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
                <span className="late">{!hook.enabled && "Turned off"}</span>
                {hook.enabled && (
                  <span className="actions">
                    <Opens
                      about={hook.url}
                      sheet={(close) => (
                        <Sure
                          title="Turn this webhook off?"
                          submit="Turn it off"
                          dismiss="Leave it on"
                          words={`Nothing more is sent to ${hook.url}. ${whose(hook.principalId)} can turn it on again.`}
                          done="The webhook is turned off."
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
          {!query.data?.length && <p className="muted">Nobody has one.</p>}
        </section>
      </Reading>
    </>
  );
}

export function ProgramPage() {
  const { id = "" } = useParams();
  const query = useProgram(id);
  if (query.data === null) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/settings/programs">Connected programs</Link>
      </p>
      <Reading query={query} what="This program">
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
      {off && <p className="old">This program is turned off, so it can't do anything here.</p>}
      {self && (
        <p className="muted">This is the app you are using now, so it can't be turned off from here.</p>
      )}
      {!theirs && <p className="muted">It can do more here than you can, so you can't change it.</p>}
      <div className="trip">
        <div>
          <section className="card">
            <h2>What it can do</h2>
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
                  This is chosen once. For other access, add the program again and remove this one.
                </p>
              </>
            ) : (
              <p>
                {scopes
                  ? "Part of what the person signed in to it can do"
                  : "What the person signed in to it can do"}
                , and never more.{" "}
                {program.firstParty ? "People aren't asked first." : "It asks each person first."}
              </p>
            )}
          </section>
        </div>
        <div>
          <section className="card">
            <h2>How it connects</h2>
            <dl className="facts">
              <div>
                <dt>Client id</dt>
                <dd className="address">{clientId}</dd>
              </div>
              {doors && !service && (
                <div>
                  <dt>Sign-in address</dt>
                  <dd className="address">{doors.authorize}</dd>
                </div>
              )}
              {doors && (
                <div>
                  <dt>Token address</dt>
                  <dd className="address">{doors.token}</dd>
                </div>
              )}
              {doors?.resource && (
                <div>
                  <dt>Resource</dt>
                  <dd className="address">{doors.resource}</dd>
                </div>
              )}
              {program.redirectUris.map((uri) => (
                <div key={uri}>
                  <dt>Comes back to</dt>
                  <dd className="address">{uri}</dd>
                </div>
              ))}
              <div>
                <dt>Last used</dt>
                <dd>{program.lastUsedAt ? when(program.lastUsedAt) : "Never"}</dd>
              </div>
            </dl>
            {program.type === "confidential" && theirs && may("idp.clients.rotateSecret") && (
              <div className="actions">
                <Opens sheet={(close) => <NewSecret program={program} close={close} />}>
                  Make a new secret
                </Opens>
              </div>
            )}
          </section>
          {theirs && !self && may("idp.clients.disable") && (
            <section className="card">
              <h2>{off ? "Let it back in" : "Stop it"}</h2>
              <p>
                {off
                  ? service
                    ? "It can connect again with the secret and the access it had."
                    : "People can sign in to it again."
                  : service
                    ? "It is shut out at once. You can turn it on again."
                    : "Nobody can sign in to it. Who is signed in now is out within minutes. You can turn it on again."}
              </p>
              <div className="actions">
                <Opens
                  sheet={(close) => (
                    <Sure
                      title={off ? `Turn ${name} on again?` : `Turn ${name} off?`}
                      submit={off ? "Turn it on" : "Turn it off"}
                      dismiss="Cancel"
                      words={
                        off
                          ? service
                            ? "It works as before. If its secret may have got out, make a new one too."
                            : "Who was signed in to it before has to sign in again."
                          : "Whatever it does for you stops until it is turned on again."
                      }
                      done={off ? `${name} is on again.` : `${name} is turned off.`}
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
                      submit="Remove it"
                      dismiss="Keep it"
                      words={`${service ? "It is" : "It and everybody signed in to it are"} shut out for good. What it entered stays in your records. To use it again, add it anew.${service ? "" : " If whoever runs your server lists it there, it comes back when the server next starts. Turn it off instead to keep it out."}`}
                      done={`${name} is removed.`}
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

const SECRET =
  "Give these to whoever sets the program up, and to nobody else: with them, anybody can do what it can. The secret isn't shown again, but you can always make a new one.";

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
            ["Client id", clientId],
            ["Secret", secret],
            ["Token address", doors?.token],
            ["Resource", doors?.resource],
          ] as const
        ).flatMap(([label, value]): [string, string][] => (value ? [[label, value]] : []))}
        words={secret ? SECRET : "Type these into the app's own settings."}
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
      title={`A new secret for ${nameOf(program)}?`}
      submit="Make it"
      busy={save.isPending}
      problem={
        save.error && !refused(save.error)
          ? `${save.error.message} The old secret may have stopped working all the same. Make a new one again until you see it.`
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
        The old secret stops working at once, so the program can't connect until it has the new one. If the
        old one got out, turn the program off for an hour as well: what is connected with it now stays so for
        a while.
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
  const strong = [full("system:admin"), full("users:write")].filter((scope) => scopes.includes(scope));
  // The answer holds a secret, so the server keeps no copy to give again.
  const save = useSettingsSave((body: Parameters<typeof client.idp.clients.create>[0]) =>
    client.idp.clients.create(body),
  );
  return (
    <Sheet
      title="Add a program"
      submit="Add it"
      busy={save.isPending}
      problem={none ? "Tick at least one thing it can do." : addingSays(save.error)}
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
              say(`${nameOf(made)} is added.`);
              close();
              show(nameOf(made), made.clientId, clientSecret);
            },
          },
        );
      }}
    >
      <p className="muted">
        For software that works by itself, such as a tracking service or a report that runs at night. It gets
        an id and a secret, and only the access you tick.
      </p>
      {boxes.line("name", "What to call it", { required: true, most: 80 })}
      {boxes.line("description", "What it is for, if you like")}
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
          With this it can change who may do what in your company. Few programs need that.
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
      title="Add an app people sign in to"
      submit="Add it"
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
              say(`${nameOf(made)} is added.`);
              close();
              show(nameOf(made), made.clientId, clientSecret);
            },
          },
        )
      }
    >
      <p className="muted">
        People sign in to it with their account here. It asks them first, and can do no more than they can.
      </p>
      {boxes.line("name", "What people see it called", { required: true, most: 80 })}
      <label className="field">
        The address it comes back to after signing in
        <input
          type="url"
          required
          maxLength={2000}
          placeholder="https://"
          value={boxes.now.uri ?? ""}
          onChange={(e) => boxes.set("uri", e.target.value)}
        />
      </label>
      <p className="muted">The app's own instructions name it, often as the redirect or callback URL.</p>
      <fieldset>
        <legend>Where it runs</legend>
        <label>
          <input type="radio" name="where" checked={secret} onChange={() => setSecret(true)} />
          On a server, where it can keep a secret
        </label>
        <label>
          <input type="radio" name="where" checked={!secret} onChange={() => setSecret(false)} />
          In a browser, or on a phone or a computer
        </label>
      </fieldset>
    </Sheet>
  );
}
