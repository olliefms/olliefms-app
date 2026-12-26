import { type Body, OllieApiError } from "@olliefms/sdk";
import { useState } from "react";
import { Link } from "react-router";
import { useInstall, useMe, useTitle } from "../app.js";
import { when } from "../time.js";
import { useCan, useHolds } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { useBoxes } from "../ui/boxes.js";
import { Pager, usePiece } from "../ui/Pages.js";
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
  useTitle("Users");
  return (
    <>
      <header className="top">
        <h1>Users</h1>
        {accounts.data && may("idp.users.create") && (
          <Opens main sheet={(close) => <AddPerson close={close} />}>
            Add user
          </Opens>
        )}
      </header>
      <Reading query={accounts} what="Users">
        {accounts.data ? (
          <Accounts accounts={accounts.data} />
        ) : (
          <Reading query={people} what="Users">
            <Outside people={(people.data ?? []).filter(({ orphaned }) => !orphaned)} />
          </Reading>
        )}
      </Reading>
    </>
  );
}

function Accounts({ accounts }: { accounts: Account[] }) {
  const { params, q, set, box } = useAsked();
  const role = params.get("role") ?? "";
  const status = params.get("status") ?? "active";
  const words = q.toLowerCase();
  const rows = accounts.filter(
    (account) =>
      (status === "all" || account.status === status) &&
      (!role || account.roles.includes(role)) &&
      `${account.displayName} ${account.username} ${account.email ?? ""}`.toLowerCase().includes(words),
  );
  const list = usePiece(rows);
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
            <option value="active">Active</option>
            <option value="disabled">Deactivated</option>
            <option value="all">All</option>
          </select>
        </label>
      </search>
      <section className="card list" aria-label="Users">
        <ul>
          {list.rows.map((account) => {
            const at = account.lastSeenAt;
            return (
              <li key={account.id} className="load">
                <span>
                  <Link to={`/settings/people/${account.id}`}>
                    <strong>{account.displayName}</strong>
                  </Link>
                  {account.username !== account.displayName && (
                    <span className="muted">{account.username}</span>
                  )}
                </span>
                <span>{account.roles.map(roleName).join(", ") || "No role"}</span>
                <span className="late">{account.status === "disabled" ? "Deactivated" : ""}</span>
                <span className="muted">{at && `Seen ${when(at)}`}</span>
              </li>
            );
          })}
        </ul>
        {!rows.length && (
          <p className="muted" role="status">
            No users found.
          </p>
        )}
      </section>
      <Pager list={list} what="users" />
    </>
  );
}

/** Where another service keeps the accounts, all that can be done here is to keep somebody out. */
function Outside({ people }: { people: Principal[] }) {
  const { client } = useInstall().session;
  const may = useCan();
  const me = useMe();
  const list = usePiece(people);
  return (
    <>
      <p className="lead">Managed by your identity provider. You can block access here.</p>
      <section className="card list" aria-label="Users">
        <ul>
          {list.rows.map(({ id, displayName, email, status, lastSeenAt }) => {
            const off = status === "disabled";
            return (
              <li key={id} className="load acts">
                <span>
                  <strong>{displayName}</strong>
                  <span className="muted">{email}</span>
                </span>
                <span className="muted">{lastSeenAt && `Seen ${when(lastSeenAt)}`}</span>
                <span className="late">{off ? "Blocked" : ""}</span>
                {id !== me.id && may(off ? "principals.enable" : "principals.disable") && (
                  <Opens
                    about={displayName}
                    sheet={(close) => (
                      <Sure
                        title={off ? `Restore ${displayName}'s access?` : `Block ${displayName}'s access?`}
                        submit={off ? "Restore access" : "Block access"}
                        dismiss="Cancel"
                        words={
                          off
                            ? "Restores access allowed by your identity provider."
                            : "Access is blocked immediately. You can restore it later."
                        }
                        done={
                          off ? `Access restored for ${displayName}.` : `Access blocked for ${displayName}.`
                        }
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
                    {off ? "Restore access" : "Block access"}
                  </Opens>
                )}
              </li>
            );
          })}
        </ul>
        {!people.length && <p className="muted">No users yet.</p>}
      </section>
      <Pager list={list} what="users" />
    </>
  );
}

/** Why somebody couldn't be given access, when that is because the giver lacks it. */
export const givingSays = (e: Error | null): string | undefined =>
  e instanceof OllieApiError && e.code === "insufficient_scope"
    ? "You can't grant access you don't have. Ask an owner."
    : e?.message;

/** The roles to tick, with what each gives. Only an owner makes another one. */
export function RoleBoxes({ roles, set }: { roles: string[]; set: (roles: string[]) => void }) {
  const owner = useHolds()("system:admin");
  return (
    <fieldset>
      <legend>Roles</legend>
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
      <p className="muted">You can only grant access you have.</p>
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
      title="Add user"
      submit="Add user"
      busy={save.isPending}
      problem={none ? "Select at least one role." : givingSays(save.error)}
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
              say(`${account.displayName} added.`);
              close();
              show((shut) => <LinkForm account={account} first close={shut} />);
            },
          },
        );
      }}
    >
      {boxes.line("displayName", "Name", { required: true })}
      <label className="field">
        Username
        <input
          required
          minLength={3}
          maxLength={64}
          pattern="[A-Za-z0-9._\-]+"
          title="Letters, digits, dots, dashes, underscores"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          value={boxes.now.username ?? ""}
          onChange={(e) => boxes.set("username", e.target.value)}
        />
      </label>
      <label className="field">
        Email
        <input
          type="email"
          maxLength={254}
          autoComplete="off"
          value={boxes.now.email ?? ""}
          onChange={(e) => boxes.set("email", e.target.value)}
        />
      </label>
      <RoleBoxes roles={roles} set={setRoles} />
      <p className="muted">You'll get a sign-in link to give them.</p>
    </Sheet>
  );
}
