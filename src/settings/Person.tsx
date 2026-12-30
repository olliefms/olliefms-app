import type { Body } from "@olliefms/sdk";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { NotFound, useInstall, useMe, useTitle } from "../app.js";
import { openedOn } from "../save.js";
import { when } from "../time.js";
import { useCan, useHolds } from "../trips/queries.js";
import { Fact, FactGroup, FactGroups } from "../ui/Facts.js";
import { Once } from "../ui/Once.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens, useSheets } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import {
  type Account,
  areaGroups,
  areaSays,
  areasOf,
  capital,
  covers,
  privileges,
  type Role,
  roleName,
  sameList,
  ticked,
} from "./model.js";
import { givingSays, RoleBoxes } from "./People.js";
import { READS, useAccount, useAccountNow, usePasskeys, useSettingsSave } from "./queries.js";

export function Person() {
  const { id = "" } = useParams();
  const query = useAccount(id);
  if (query.data === null) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/settings/people">Users</Link>
      </p>
      <Reading query={query} what="This user">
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
              Create sign-in link
            </Opens>
          </div>
        )}
      </header>
      {off && <p className="old">Deactivated: {name} can't sign in.</p>}
      {!theirs && may("idp.users.setRoles") && (
        <p className="muted">{name} has more access than you, so you can't edit this account.</p>
      )}
      <div className="trip">
        <div>
          <section className="card">
            <h2>Access</h2>
            <p>{account.roles.map(roleName).join(", ") || "No role"}</p>
            {extra.length > 0 && (
              <p className="muted">
                Extra access:{" "}
                {extra
                  .map((area) => `${area.label.toLowerCase()} (${areaSays(area).toLowerCase()})`)
                  .join("; ")}
              </p>
            )}
            {change && (
              <div className="actions">
                <Opens sheet={(close) => <RolesForm account={account} close={close} />}>Edit roles</Opens>
                <Opens sheet={(close) => <ExtraForm account={account} close={close} />}>
                  Edit extra access
                </Opens>
              </div>
            )}
            <FactGroups>
              {areaGroups(areas).map((group) => (
                <FactGroup key={group.title} title={group.title}>
                  {group.areas.map((area) => (
                    <Fact key={area.key} name={area.label}>
                      {areaSays(area)}
                    </Fact>
                  ))}
                </FactGroup>
              ))}
            </FactGroups>
            {!areas.length && <p className="muted">Own account only.</p>}
          </section>
        </div>
        <div>
          <section className="card">
            <h2>Sign-in</h2>
            <dl className="facts">
              <div>
                <dt>Username</dt>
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
                  <dt>Sessions</dt>
                  <dd>
                    {signIns
                      ? `In ${signIns} ${signIns === 1 ? "browser or app" : "browsers and apps"}`
                      : "None"}
                  </dd>
                </div>
              )}
              <div>
                <dt>Password</dt>
                <dd>{account.hasPassword ? "Set" : "Not set"}</dd>
              </div>
            </dl>
            <Passkeys account={account} change={change || mine} mine={mine} />
            <SignOnLink account={account} change={theirs} mine={mine} />
            {theirs && !mine && !off && may("idp.users.signOut") && (
              <div className="actions">
                <Opens
                  sheet={(close) => (
                    <Sure
                      title={`Sign ${name} out everywhere?`}
                      submit="Sign out"
                      dismiss="Cancel"
                      words="Takes up to 15 minutes and cancels sign-in links. If a password or passkey was stolen, deactivate the account instead."
                      done={`${name} will be signed out everywhere within 15 minutes.`}
                      change={(idempotencyKey) => client.idp.users.signOut(account.id, { idempotencyKey })}
                      reads={READS}
                      close={close}
                    />
                  )}
                >
                  Sign out everywhere
                </Opens>
              </div>
            )}
          </section>
          {change && !mine && (
            <section className="card">
              <h2>{off ? "Restore access" : "Account status"}</h2>
              <p>
                {off
                  ? "Restores sign-in with the same roles."
                  : "Active. Deactivating signs them out and blocks sign-in. You can reactivate later."}
              </p>
              <div className="actions">
                <Opens
                  sheet={(close) => (
                    <Sure
                      title={off ? `Reactivate ${name}?` : `Deactivate ${name}?`}
                      submit={off ? "Reactivate" : "Deactivate"}
                      dismiss="Cancel"
                      words={
                        off
                          ? "Restores sign-in with the same roles."
                          : "Signs them out and blocks sign-in immediately."
                      }
                      done={off ? `${name} reactivated.` : `${name} deactivated.`}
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
                  {off ? "Reactivate" : "Deactivate"}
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
                        title={`Remove passkey ${name}?`}
                        submit="Remove"
                        dismiss="Cancel"
                        words={`Existing sessions continue. For a lost device, ${mine ? "sign out everywhere on your own account's page" : "sign them out everywhere"} too.`}
                        done="Passkey removed."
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

/** Who the account is at the company's own sign-in server. */
function SignOnLink({ account, change, mine }: { account: Account; change: boolean; mine: boolean }) {
  const { client } = useInstall().session;
  const may = useCan();
  const link = account.companySignIn;
  if (!link) return null;
  const { displayName: name, hasPassword, passkeys } = account;
  const stranded = !hasPassword && !passkeys;
  return (
    <>
      <h3>Single sign-on</h3>
      <p>
        Linked {link.linkedBy === "email" ? "by email" : "by signing in"} {when(link.linkedAt)}
        <span className="muted">, last used {when(link.lastSignInAt)}</span>
      </p>
      {change && may("idp.users.disconnectCompanySignIn") && (
        <div className="actions">
          <Opens
            sheet={(close) => (
              <Sure
                title={mine ? "Unlink your account?" : `Unlink ${name}?`}
                submit="Unlink"
                dismiss="Cancel"
                words={`Signs ${mine ? "you" : "them"} out everywhere within 15 minutes.${link.linkedBy === "email" ? " If the email address is wrong, correct it first, or it links again." : ""}${stranded ? ` ${name} has no password or passkey and may need a sign-in link.` : ""}`}
                done={`${name} unlinked.`}
                change={(idempotencyKey) =>
                  client.idp.users.disconnectCompanySignIn(account.id, { idempotencyKey })
                }
                reads={READS}
                close={close}
              />
            )}
          >
            Unlink
          </Opens>
        </div>
      )}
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
  const keep = useAccountNow();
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
        none ? "Select at least one role. To block access, deactivate the account." : givingSays(save.error)
      }
      close={close}
      onSubmit={() => {
        setNone(!roles.length);
        if (!roles.length) return;
        if (sameList(roles, was)) return close();
        save.mutate(
          { roles: roles as Role[] },
          {
            onSuccess: (now) => {
              keep(now);
              say(`Roles saved for ${account.displayName}. New access applies at next sign-in.`);
              close();
            },
          },
        );
      }}
    >
      <RoleBoxes roles={roles} set={setRoles} />
      {mine && was.some((role) => !roles.includes(role)) && (
        <p className="old" role="status">
          This removes your own access. You may not be able to restore it.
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
  const keep = useAccountNow();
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
  const strong = privileges(
    extra.filter((scope) => !was.includes(scope)),
    me.scopePrefix,
  );
  const save = useSettingsSave(async (scopes: string[], idempotencyKey) => {
    await guard(
      idempotencyKey,
      async () => !sameList((await client.idp.users.get(account.id)).extraScopes, was),
    );
    return client.idp.users.setScopes(
      account.id,
      { scopes, ...(privileges(scopes, me.scopePrefix).length ? { allowPrivileged: true } : {}) },
      { idempotencyKey },
    );
  });
  return (
    <Sheet
      title={`Extra access for ${account.displayName}`}
      submit="Save"
      busy={save.isPending}
      problem={givingSays(save.error)}
      close={close}
      onSubmit={() => {
        if (sameList(extra, was)) return close();
        save.mutate(extra, {
          onSuccess: (now) => {
            keep(now);
            say(`Access saved for ${account.displayName}. New access applies at next sign-in.`);
            close();
          },
        });
      }}
    >
      <p className="muted">Locked items come from a role.</p>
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
                {own && " (own only)"}
              </label>
            );
          })}
          {area.can.some(({ scope }) => scope === people) && (
            <p className="muted">
              With sign-in links, they could sign in as anyone with no more access than theirs.
            </p>
          )}
        </fieldset>
      ))}
      {strong.length > 0 && (
        <p className="old" role="status">
          Warning: {account.displayName} will be able to {strong.join(", and ")}.
        </p>
      )}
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
      title={first ? `Sign-in for ${name}` : `Sign-in link for ${name}`}
      submit="Create link"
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
                words={`Give this only to ${name}: it opens their account. Works once, until ${when(expiresAt)}. Won't be shown again.`}
                close={shut}
              />
            ));
          },
        })
      }
    >
      <p className="muted">Replaces any earlier link of the same kind.</p>
      <fieldset>
        <legend>Method</legend>
        <label>
          <input
            type="radio"
            name="purpose"
            checked={purpose === "password-reset"}
            onChange={() => setPurpose("password-reset")}
          />
          Set a password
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
            <span className="muted">Fingerprint, face or device PIN</span>
          </span>
        </label>
      </fieldset>
      <label className="field">
        Valid for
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
