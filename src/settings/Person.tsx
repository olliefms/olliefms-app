import type { Body } from "@olliefms/sdk";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { NotFound, useInstall, useMe, useTitle } from "../app.js";
import { openedOn } from "../save.js";
import { when } from "../time.js";
import { useCan, useHolds } from "../trips/queries.js";
import { Once } from "../ui/Once.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens, useSheets } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import {
  type Account,
  areaSays,
  areasOf,
  capital,
  covers,
  type Role,
  roleName,
  sameList,
  ticked,
} from "./model.js";
import { givingSays, RoleBoxes } from "./People.js";
import { READS, useAccount, usePasskeys, useSettingsSave } from "./queries.js";

export function Person() {
  const { id = "" } = useParams();
  const query = useAccount(id);
  if (query.data === null) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/settings/people">People</Link>
      </p>
      <Reading query={query} what="This person">
        {query.data && <Detail account={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ account }: { account: Account }) {
  const { client } = useInstall().session;
  const may = useCan();
  const me = useMe();
  const admin = useHolds()("system:admin");
  useTitle(account.displayName);
  const { displayName: name, scopes, extraScopes } = account;
  const off = account.status === "disabled";
  const mine = account.principalId === me.id;
  // The server lets nobody change an account that can do more than they can.
  const theirs = covers(me.scopes, scopes) && (admin || !account.roles.includes("owner"));
  const change = theirs && may("idp.users.setRoles");
  const { lastSeenAt: seen, signIns } = account;
  const areas = areasOf(scopes, me.scopePrefix);
  const extra = areasOf(extraScopes, me.scopePrefix);
  return (
    <>
      <header className="top">
        <h1>{name}</h1>
        {change && !off && (
          <div className="actions">
            <Opens main sheet={(close) => <LinkForm account={account} close={close} />}>
              Make a sign-in link
            </Opens>
          </div>
        )}
      </header>
      {off && <p className="old">This account is turned off, so {name} can't sign in.</p>}
      {!theirs && may("idp.users.setRoles") && (
        <p className="muted">
          {name} can do more here than you can, so only somebody who can as well may change this.
        </p>
      )}
      <div className="trip">
        <div>
          <section className="card">
            <h2>What {mine ? "you" : "they"} can do</h2>
            <p>{account.roles.map(roleName).join(", ") || "No role"}</p>
            {extra.length > 0 && (
              <p className="muted">
                And besides:{" "}
                {extra
                  .map((area) => `${area.label.toLowerCase()} (${areaSays(area).toLowerCase()})`)
                  .join("; ")}
              </p>
            )}
            {change && (
              <div className="actions">
                <Opens sheet={(close) => <RolesForm account={account} close={close} />}>Change roles</Opens>
                <Opens sheet={(close) => <ExtraForm account={account} close={close} />}>
                  Give more access
                </Opens>
              </div>
            )}
            <h3>All of it</h3>
            <dl className="facts">
              {areas.map((area) => (
                <div key={area.key}>
                  <dt>{area.label}</dt>
                  <dd>{areaSays(area)}</dd>
                </div>
              ))}
            </dl>
            {!areas.length && <p className="muted">Nothing but their own account.</p>}
          </section>
        </div>
        <div>
          <section className="card">
            <h2>Signing in</h2>
            <dl className="facts">
              <div>
                <dt>User name</dt>
                <dd>{account.username ?? "None"}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{account.email ?? "None"}</dd>
              </div>
              {seen && (
                <div>
                  <dt>Last seen</dt>
                  <dd>{when(seen)}</dd>
                </div>
              )}
              {signIns !== undefined && (
                <div>
                  <dt>Signed in</dt>
                  <dd>
                    {signIns
                      ? `In ${signIns} ${signIns === 1 ? "browser or app" : "browsers and apps"}`
                      : "Nowhere"}
                  </dd>
                </div>
              )}
              <div>
                <dt>Password</dt>
                <dd>{account.hasPassword ? "Chosen" : "None yet"}</dd>
              </div>
            </dl>
            <Passkeys account={account} change={change || mine} mine={mine} />
            {theirs && !mine && !off && may("idp.users.signOut") && (
              <div className="actions">
                <Opens
                  sheet={(close) => (
                    <Sure
                      title={`Sign ${name} out everywhere?`}
                      submit="Sign them out"
                      dismiss="Cancel"
                      words="For a lost phone or computer. Every browser and app is signed out, which can take up to a quarter of an hour, and links you made for them stop working. They can sign in again. If somebody else may know the password or hold a passkey, change those first, or turn the account off, which works at once."
                      done={`${name} is being signed out everywhere. It can take a quarter of an hour.`}
                      change={(idempotencyKey) => client.idp.users.signOut(account.id, { idempotencyKey })}
                      reads={READS}
                      close={close}
                    />
                  )}
                >
                  Sign them out everywhere
                </Opens>
              </div>
            )}
          </section>
          {change && !mine && (
            <section className="card">
              <h2>{off ? "Let them back in" : "When they leave"}</h2>
              <p>
                {off
                  ? "They can sign in again, with the roles and the access they had."
                  : "They are signed out everywhere and can't sign in. What they did stays, and you can turn it on again."}
              </p>
              <div className="actions">
                <Opens
                  sheet={(close) => (
                    <Sure
                      title={off ? `Turn ${name}'s account on again?` : `Turn off ${name}'s account?`}
                      submit={off ? "Turn it on" : "Turn it off"}
                      dismiss="Cancel"
                      words={
                        off
                          ? "They sign in as before."
                          : "They are signed out of everything at once, in the app and wherever else they use it."
                      }
                      done={off ? `${name} can sign in again.` : `${name}'s account is turned off.`}
                      change={(idempotencyKey) =>
                        off
                          ? client.idp.users.enable(account.id, { idempotencyKey })
                          : client.idp.users.disable(account.id, {}, { idempotencyKey })
                      }
                      reads={READS}
                      close={close}
                    />
                  )}
                >
                  {off ? "Turn the account on" : "Turn the account off"}
                </Opens>
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function Passkeys({ account, change, mine }: { account: Account; change: boolean; mine: boolean }) {
  const { client } = useInstall().session;
  const may = useCan();
  const query = usePasskeys(account.id);
  return (
    <>
      <h3>Passkeys</h3>
      <Reading query={query} what="Passkeys">
        {query.data?.length ? (
          <ul className="plain">
            {query.data.map(({ id, name, lastUsedAt, createdAt }) => (
              <li key={id}>
                {name}
                <span className="muted">
                  {lastUsedAt ? ` used ${when(lastUsedAt)}` : createdAt ? ` made ${when(createdAt)}` : ""}
                </span>{" "}
                {change && may("users.deleteCredential") && (
                  <Opens
                    about={name}
                    sheet={(close) => (
                      <Sure
                        title={`Remove the passkey ${name}?`}
                        submit="Remove it"
                        dismiss="Keep it"
                        words={`Nobody can sign in with it any more. A device that is signed in now stays signed in. If it is lost, ${mine ? "sign out everywhere on your own account's page" : "sign them out everywhere"} too.`}
                        done="The passkey is removed."
                        change={() => client.users.deleteCredential(account.id, id)}
                        reads={READS}
                        close={close}
                      />
                    )}
                  >
                    Remove
                  </Opens>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">None.</p>
        )}
      </Reading>
    </>
  );
}

function RolesForm({ account, close }: { account: Account; close: () => void }) {
  const { client } = useInstall().session;
  const mine = useMe().id === account.principalId;
  const [was] = useState(account.roles);
  const [roles, setRoles] = useState(was);
  const [none, setNone] = useState(false);
  const [guard] = useState(() => openedOn("account"));
  const save = useSettingsSave(async (body: Body<"idp.users.setRoles">, idempotencyKey) => {
    await guard(idempotencyKey, async () => !sameList((await client.idp.users.get(account.id)).roles, was));
    return client.idp.users.setRoles(account.id, body, { idempotencyKey });
  });
  return (
    <Sheet
      title={`${account.displayName}'s roles`}
      submit="Save"
      busy={save.isPending}
      problem={
        none ? "Tick at least one. To keep somebody out, turn their account off." : givingSays(save.error)
      }
      close={close}
      onSubmit={() => {
        setNone(!roles.length);
        if (!roles.length) return;
        if (sameList(roles, was)) return close();
        save.mutate(
          { roles: roles as Role[] },
          {
            onSuccess: () => {
              say(`${account.displayName}'s roles are saved. New access shows once they sign in again.`);
              close();
            },
          },
        );
      }}
    >
      <RoleBoxes roles={roles} set={setRoles} />
      {mine && was.some((role) => !roles.includes(role)) && (
        <p className="old" role="status">
          You are taking this away from yourself, and may not be able to give it back.
        </p>
      )}
    </Sheet>
  );
}

/** Access beyond the roles, one kind of record at a time. Nobody can give what they don't have. */
function ExtraForm({ account, close }: { account: Account; close: () => void }) {
  const { client } = useInstall().session;
  const me = useMe();
  const [was] = useState(account.extraScopes);
  const [extra, setExtra] = useState(was);
  const [guard] = useState(() => openedOn("account"));
  const byRole = account.scopes.filter((scope) => !was.includes(scope));
  const people = `${me.scopePrefix}users:write`;
  const owners = `${me.scopePrefix}system:admin`;
  // Being the company's administrator comes with the role of owner alone.
  const areas = areasOf(
    [...new Set([...me.scopes.filter((scope) => !scope.endsWith(":self")), ...was])].filter(
      (scope) => scope !== owners,
    ),
    me.scopePrefix,
  );
  const save = useSettingsSave(async (scopes: string[], idempotencyKey) => {
    await guard(
      idempotencyKey,
      async () => !sameList((await client.idp.users.get(account.id)).extraScopes, was),
    );
    return client.idp.users.setScopes(
      account.id,
      { scopes, ...(scopes.includes(people) ? { allowPrivileged: true } : {}) },
      { idempotencyKey },
    );
  });
  return (
    <Sheet
      title={`More access for ${account.displayName}`}
      submit="Save"
      busy={save.isPending}
      problem={givingSays(save.error)}
      close={close}
      onSubmit={() => {
        if (sameList(extra, was)) return close();
        save.mutate(extra, {
          onSuccess: () => {
            say(`${account.displayName}'s access is saved. New access shows once they sign in again.`);
            close();
          },
        });
      }}
    >
      <p className="muted">What is ticked and can't be changed comes with a role.</p>
      {areas.map((area) => (
        <fieldset key={area.key} className="access">
          <legend>{area.label}</legend>
          {area.can.map((access) => {
            const { scope, verb, own } = access;
            return (
              <label key={scope}>
                <input
                  type="checkbox"
                  disabled={byRole.includes(scope)}
                  checked={byRole.includes(scope) || extra.includes(scope)}
                  onChange={(e) =>
                    setExtra(
                      ticked(extra, area, access, e.target.checked).filter(
                        (given) => !byRole.includes(given),
                      ),
                    )
                  }
                />
                {capital(verb)}
                {own && " their own"}
              </label>
            );
          })}
          {area.can.some(({ scope }) => scope === people) && (
            <p className="muted">
              With change they can make a sign-in link for anybody who can do no more than they can, and so
              get into that account.
            </p>
          )}
        </fieldset>
      ))}
    </Sheet>
  );
}

const LASTING = { "3600": "An hour", "86400": "A day", "259200": "Three days" };

/** Makes a link with which somebody chooses a password or sets up a passkey. The server mails nobody. */
export function LinkForm(props: { account: Account; first?: boolean; close: () => void }) {
  const { account, first, close } = props;
  const { client } = useInstall().session;
  const show = useSheets();
  const [purpose, setPurpose] = useState<"password-reset" | "passkey-enrol">("password-reset");
  const [ttl, setTtl] = useState(first ? "259200" : "86400");
  const save = useSettingsSave((_: null) =>
    client.idp.users.issueLink(account.id, { purpose, ttlSeconds: Number(ttl) }),
  );
  const { displayName: name } = account;
  return (
    <Sheet
      title={first ? `How will ${name} sign in?` : `A sign-in link for ${name}`}
      submit="Make the link"
      dismiss={first ? "Later" : "Cancel"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(null, {
          onSuccess: ({ url, expiresAt }) => {
            close();
            show((shut) => (
              <Once
                title={`${name}'s link`}
                items={[["Link", url]]}
                words={`Give this to ${name} yourself, and to nobody else: whoever opens it gets into the account. It works once, until ${when(expiresAt)}, and isn't shown again.`}
                close={shut}
              />
            ));
          },
        })
      }
    >
      <p className="muted">
        You get a link to pass on. Nothing changes on the account until it is used, and it takes the place of
        an earlier one of its kind.
      </p>
      <fieldset>
        <legend>With it they</legend>
        <label>
          <input
            type="radio"
            name="purpose"
            checked={purpose === "password-reset"}
            onChange={() => setPurpose("password-reset")}
          />
          Choose a password
        </label>
        <label>
          <input
            type="radio"
            name="purpose"
            checked={purpose === "passkey-enrol"}
            onChange={() => setPurpose("passkey-enrol")}
          />
          <span>
            Set up a passkey
            <span className="muted">Signs in with a fingerprint, a face or the device's own code</span>
          </span>
        </label>
      </fieldset>
      <label className="field">
        It works for
        <select value={ttl} onChange={(e) => setTtl(e.target.value)}>
          {Object.entries(LASTING).map(([seconds, words]) => (
            <option key={seconds} value={seconds}>
              {words}
            </option>
          ))}
        </select>
      </label>
    </Sheet>
  );
}
