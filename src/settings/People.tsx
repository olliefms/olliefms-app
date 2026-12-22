import { type Body, OllieApiError } from "@olliefms/sdk";
import { useState } from "react";
import { Link } from "react-router";
import { useInstall, useMe, useTitle } from "../app.js";
import { when } from "../time.js";
import { useCan, useHolds } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { useBoxes } from "../ui/boxes.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens, useSheets } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { type Account, type Principal, ROLES, type Role, roleName } from "./model.js";
import { LinkForm } from "./Person.js";
import { READS, useAccounts, usePeople, useSettingsSave } from "./queries.js";

export function People() {
  const accounts = useAccounts();
  const people = usePeople();
  const may = useCan();
  useTitle("People");
  return (
    <>
      <p>
        <Link to="/settings">Settings</Link>
      </p>
      <header className="top">
        <h1>People</h1>
        {accounts.data && may("idp.users.create") && (
          <Opens main sheet={(close) => <AddPerson close={close} />}>
            Add somebody
          </Opens>
        )}
      </header>
      <Reading query={accounts} what="People">
        {accounts.data ? (
          <Accounts accounts={accounts.data} seen={people.data} />
        ) : (
          <Reading query={people} what="People">
            <Outside people={(people.data ?? []).filter(({ orphaned }) => !orphaned)} />
          </Reading>
        )}
      </Reading>
    </>
  );
}

function Accounts({ accounts, seen }: { accounts: Account[]; seen: Principal[] | undefined }) {
  const { params, q, set, box } = useAsked();
  const role = params.get("role") ?? "";
  const status = params.get("status") ?? "active";
  const last = new Map(seen?.map(({ id, lastSeenAt }) => [id, lastSeenAt]));
  const words = q.toLowerCase();
  const rows = accounts.filter(
    (account) =>
      (status === "all" || account.status === status) &&
      (!role || account.roles.includes(role)) &&
      `${account.displayName} ${account.username} ${account.email ?? ""}`.toLowerCase().includes(words),
  );
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={200} placeholder="Name or email" {...box} />
        </label>
        <label className="field">
          Role
          <select value={role} onChange={(e) => set("role", e.target.value)}>
            <option value="">Any</option>
            {Object.entries(ROLES).map(([key, { label }]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Show
          <select
            value={status}
            onChange={(e) => set("status", e.target.value === "active" ? "" : e.target.value)}
          >
            <option value="active">Who can sign in</option>
            <option value="disabled">Turned off</option>
            <option value="all">Everybody</option>
          </select>
        </label>
      </search>
      <section className="card list" aria-label="People">
        <ul>
          {rows.map((account) => {
            const at = account.principalId ? last.get(account.principalId) : undefined;
            return (
              <li key={account.id} className="load">
                <span>
                  <Link to={`/settings/people/${account.id}`}>
                    <strong>{account.displayName}</strong>
                  </Link>
                  <span className="muted">{account.username}</span>
                </span>
                <span>{account.roles.map(roleName).join(", ") || "No role"}</span>
                <span className="late">{account.status === "disabled" ? "Turned off" : ""}</span>
                <span className="muted">{at && `Seen ${when(at)}`}</span>
              </li>
            );
          })}
        </ul>
        {!rows.length && (
          <p className="muted" role="status">
            There is nobody like that.
          </p>
        )}
      </section>
    </>
  );
}

/** Where another service keeps the accounts, all that can be done here is to keep somebody out. */
function Outside({ people }: { people: Principal[] }) {
  const { client } = useInstall().session;
  const may = useCan();
  const me = useMe();
  return (
    <>
      <p className="lead">
        Your identity provider keeps your people's accounts and what they can do. Here you can only stop
        somebody from using OllieFMS.
      </p>
      <section className="card list" aria-label="People">
        <ul>
          {people.map(({ id, displayName, email, status, lastSeenAt }) => {
            const off = status === "disabled";
            return (
              <li key={id} className="load acts">
                <span>
                  <strong>{displayName}</strong>
                  <span className="muted">{email}</span>
                </span>
                <span className="muted">{lastSeenAt && `Seen ${when(lastSeenAt)}`}</span>
                <span className="late">{off ? "Turned off" : ""}</span>
                {id !== me.id && may(off ? "principals.enable" : "principals.disable") && (
                  <Opens
                    about={displayName}
                    sheet={(close) => (
                      <Sure
                        title={off ? `Let ${displayName} back in?` : `Turn off ${displayName}'s access?`}
                        submit={off ? "Let them in" : "Turn it off"}
                        dismiss="Cancel"
                        words={
                          off
                            ? "They can use OllieFMS again, as far as your identity provider allows."
                            : "They are kept out from their next step on. Nothing they did is lost, and you can let them back in."
                        }
                        done={off ? `${displayName} is let back in.` : `${displayName} is kept out.`}
                        change={(idempotencyKey) =>
                          off
                            ? client.principals.enable(id, { idempotencyKey })
                            : client.principals.disable(id, { idempotencyKey })
                        }
                        reads={READS}
                        close={close}
                      />
                    )}
                  >
                    {off ? "Let back in" : "Turn off"}
                  </Opens>
                )}
              </li>
            );
          })}
        </ul>
        {!people.length && <p className="muted">Nobody has signed in yet.</p>}
      </section>
    </>
  );
}

/** Why somebody couldn't be given access, when that is because the giver lacks it. */
export const givingSays = (e: Error | null): string | undefined =>
  e instanceof OllieApiError && e.code === "insufficient_scope"
    ? "This gives access that you don't have yourself, so somebody who has it needs to do this, such as an owner."
    : e?.message;

/** The roles to tick, with what each gives. Only an owner makes another one. */
export function RoleBoxes({ roles, set }: { roles: string[]; set: (roles: string[]) => void }) {
  const owner = useHolds()("system:admin");
  return (
    <fieldset>
      <legend>What they do here</legend>
      {(Object.keys(ROLES) as Role[])
        .filter((role) => role !== "owner" || owner || roles.includes("owner"))
        .map((role) => (
          <label key={role}>
            <input
              type="checkbox"
              checked={roles.includes(role)}
              onChange={(e) =>
                set(e.target.checked ? [...roles, role] : roles.filter((other) => other !== role))
              }
            />
            <span>
              {ROLES[role].label}
              <span className="muted">{ROLES[role].gives}</span>
            </span>
          </label>
        ))}
      <p className="muted">You can only give what you can do yourself.</p>
    </fieldset>
  );
}

function AddPerson({ close }: { close: () => void }) {
  const { client } = useInstall().session;
  const show = useSheets();
  const boxes = useBoxes({ displayName: "", username: "", email: "" });
  const { typed } = boxes;
  const [roles, setRoles] = useState<string[]>([]);
  const [none, setNone] = useState(false);
  const save = useSettingsSave((body: Body<"idp.users.create">, idempotencyKey) =>
    client.idp.users.create(body, { idempotencyKey }),
  );
  return (
    <Sheet
      title="Add somebody"
      submit="Add them"
      busy={save.isPending}
      problem={none ? "Tick at least one thing they do here." : givingSays(save.error)}
      close={close}
      onSubmit={() => {
        setNone(!roles.length);
        if (!roles.length) return;
        save.mutate(
          {
            username: typed("username").toLowerCase(),
            displayName: typed("displayName"),
            roles: roles as Role[],
            ...(typed("email") ? { email: typed("email") } : {}),
          },
          {
            onSuccess: (account) => {
              say(`${account.displayName} is added.`);
              close();
              show((shut) => <LinkForm account={account} first close={shut} />);
            },
          },
        );
      }}
    >
      {boxes.line("displayName", "Name", { required: true })}
      <label className="field">
        User name, to sign in with
        <input
          required
          minLength={3}
          maxLength={64}
          pattern="[A-Za-z0-9._\-]+"
          title="Letters, digits, dots, dashes and underscores"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          value={boxes.now.username ?? ""}
          onChange={(e) => boxes.set("username", e.target.value)}
        />
      </label>
      <label className="field">
        Email, if they have one
        <input
          type="email"
          maxLength={254}
          autoComplete="off"
          value={boxes.now.email ?? ""}
          onChange={(e) => boxes.set("email", e.target.value)}
        />
      </label>
      <RoleBoxes roles={roles} set={setRoles} />
      <p className="muted">Next you get a link to give them, with which they choose how to sign in.</p>
    </Sheet>
  );
}
