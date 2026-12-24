import { type Body, OllieApiError, type Result } from "@olliefms/sdk";
import { useState } from "react";
import { NotFound, useInstall, useTitle } from "../app.js";
import { openedOn } from "../save.js";
import { useBoxes } from "../ui/boxes.js";
import { Copy } from "../ui/Copy.js";
import { Reading } from "../ui/Reading.js";
import { Recorded } from "../ui/Recorded.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { READS, useCompanySignIn, useSettingsSave } from "./queries.js";

type State = Result<"idp.companySignIn.get">;
type Given = Body<"idp.companySignIn.set">;

const GUIDE = "https://github.com/olliefms/olliefms-server/blob/main/docs/operations/company-sign-in.md";

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
const users = (n: number) => `${n} ${n === 1 ? "user" : "users"}`;

/** Who is left without a way in when the company's server isn't one any more. */
const strands = ({ withoutOwnSignIn: n }: State) =>
  n
    ? ` ${users(n)} without a password or passkey can't sign in until you create a sign-in link for them.`
    : "";
/** An issuer as the server reads it: also its discovery address will do, and a last slash means nothing. */
const sameIssuer = (a: string, b: string) => {
  const [one, two] = [a, b].map((typed) =>
    typed
      .trim()
      .replace(/\/\.well-known\/openid-configuration$/, "")
      .replace(/\/$/, ""),
  );
  return one === two;
};
/** Loosening the rule brings old passwords back, also those of people who have left. */
const LOOSER = "Passwords work again for everyone, so deactivate users who have left first.";

/** The company's own sign-in server, which its people can use instead of a password here. */
export function SignOn() {
  const query = useCompanySignIn();
  useTitle("Single sign-on");
  if (query.data === null) return <NotFound />;
  return (
    <>
      <h1>Single sign-on</h1>
      <Reading query={query} what="Single sign-on">
        {query.data && <Detail state={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ state }: { state: State }) {
  const { client } = useInstall().session;
  const { settings: own, redirectUri, connected } = state;
  return (
    <section className="card">
      <h2>{own ? own.name : "Not set up"}</h2>
      {!own && (
        <p>
          Let users sign in with your company's own accounts: Authentik, Google Workspace, Microsoft Entra,
          Okta or any OpenID Connect provider.
        </p>
      )}
      {own?.enabled && !own.provenAt && (
        <p className="old">
          Not used yet. To test it, open a private window and press "Sign in with {own.name}".
        </p>
      )}
      {own && (
        <dl className="facts">
          <div>
            <dt>Status</dt>
            <dd>{own.enabled ? "On" : "Off"}</dd>
          </div>
          <div>
            <dt>Required</dt>
            <dd>
              {own.required
                ? `For everyone but administrators, every ${days(own.recheckDays)}`
                : "No, passwords and passkeys work too"}
            </dd>
          </div>
          <div>
            <dt>Match by email</dt>
            <dd>{own.matchEmail ? "Yes" : "No"}</dd>
          </div>
          <div>
            <dt>Linked users</dt>
            <dd>{connected}</dd>
          </div>
          {own.provenAt && (
            <div>
              <dt>First used</dt>
              <dd>
                <Recorded at={own.provenAt} />
              </dd>
            </div>
          )}
          <div>
            <dt>Issuer</dt>
            <dd>{own.issuer}</dd>
          </div>
          <div>
            <dt>Client ID</dt>
            <dd>{own.clientId}</dd>
          </div>
          <div>
            <dt>Client secret</dt>
            <dd>{own.hasSecret ? "Set" : "None"}</dd>
          </div>
          {own.appsScope && (
            <div>
              <dt>App list scope</dt>
              <dd>{own.appsScope}</dd>
            </div>
          )}
        </dl>
      )}
      <p>
        Register this redirect address at your provider. <a href={GUIDE}>Setup guide</a>
      </p>
      <p className="command">
        <Copy value={redirectUri} what="redirect address" />
      </p>
      <div className="actions">
        <Opens main={!own} sheet={(close) => <Edit close={close} />}>
          {own ? "Edit single sign-on" : "Set up"}
        </Opens>
        {own && (
          <Opens
            sheet={(close) => (
              <Sure
                title={`Remove ${own.name}?`}
                submit="Remove"
                dismiss="Cancel"
                words={`Unlinks ${users(connected)}. Accounts and roles stay.${own.required ? ` ${LOOSER}` : ""}${strands(state)}`}
                done="Single sign-on removed."
                change={(idempotencyKey) => client.idp.companySignIn.remove({ idempotencyKey })}
                reads={READS}
                close={close}
              />
            )}
          >
            Remove single sign-on
          </Opens>
        )}
      </div>
    </section>
  );
}

function Edit({ close }: { close: () => void }) {
  const query = useCompanySignIn();
  const fresh = query.isFetchedAfterMount ? query : { ...query, data: undefined };
  return (
    <ReadingSheet query={fresh} what="Single sign-on" close={close}>
      {fresh.data && <Form state={fresh.data} close={close} />}
    </ReadingSheet>
  );
}

function Form({ state, close }: { state: State; close: () => void }) {
  const { client } = useInstall().session;
  const [{ settings: was, canStoreSecret, connected }] = useState(state);
  const [guard] = useState(() => openedOn("single sign-on settings"));
  const [secret, setSecret] = useState("");
  const [without, setWithout] = useState(false);
  const [enabled, setEnabled] = useState(was?.enabled ?? true);
  const [wanted, setRequired] = useState(was?.required ?? false);
  const [scope, setScope] = useState<string>();
  const [matchEmail, setMatchEmail] = useState(was?.matchEmail ?? true);
  const boxes = useBoxes({
    name: was?.name ?? "",
    issuer: was?.issuer ?? "",
    clientId: was?.clientId ?? "",
    recheckDays: String(was?.recheckDays ?? 7),
  });
  const { typed, changed } = boxes;
  // The links and the secret are one provider's and one client's, and mean nothing to another.
  const other = !!was && (!sameIssuer(typed("issuer"), was.issuer) || changed("clientId"));
  const keeps = !!was?.hasSecret && !other && !without;
  const proven = !!was?.provenAt && !other;
  // A server from before app lists refuses the setting, and leaves it out of its answer.
  const lists = !was || was.appsScope !== undefined;
  // One provider's scope may be a mistake at another, and stop people there, so it is typed anew.
  const listed = scope ?? (other ? "" : (was?.appsScope ?? ""));
  const appsScope = listed.trim() || null;
  const required = wanted && enabled && (proven || !!was?.required) && !other;
  const save = useSettingsSave(async (body: Given, idempotencyKey) => {
    await guard(
      idempotencyKey,
      async () => (await client.idp.companySignIn.get()).settings?.updatedAt !== was?.updatedAt,
    );
    return client.idp.companySignIn.set(body, { idempotencyKey });
  });
  // Whoever picks the provider can come in as others, so the server wants all the access there is. A sign-in from
  // before an update has less.
  const problem =
    save.error instanceof OllieApiError && save.error.code === "insufficient_scope"
      ? "This needs full access. Sign out, sign in again and retry. If that doesn't help, ask your server operator."
      : save.error?.message;
  return (
    <Sheet
      title="Single sign-on"
      submit="Save"
      busy={save.isPending}
      problem={problem}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            name: typed("name"),
            issuer: typed("issuer"),
            clientId: typed("clientId"),
            ...(secret && !without ? { clientSecret: secret } : keeps ? {} : { clientSecret: null }),
            enabled,
            required,
            matchEmail,
            // While it isn't required the box isn't there to be put right.
            recheckDays: required ? Number(typed("recheckDays")) : (was?.recheckDays ?? 7),
            ...(lists && (was || appsScope) ? { appsScope } : {}),
          },
          {
            onSuccess: ({ settings }) => {
              say(
                settings?.enabled && !settings.provenAt
                  ? `Single sign-on saved. Test it in a private window: press "Sign in with ${settings.name}".`
                  : "Single sign-on saved.",
              );
              close();
            },
          },
        )
      }
    >
      {boxes.line("name", 'Name, shown as "Sign in with …"', { required: true, most: 40 })}
      <label className="field">
        Issuer address
        <input
          type="url"
          required
          pattern="https://.*"
          title="An address that starts with https://"
          maxLength={500}
          placeholder="https://"
          value={boxes.now.issuer ?? ""}
          onChange={(e) => boxes.set("issuer", e.target.value)}
        />
      </label>
      <div className="pair">
        <label className="field">
          Client ID
          <input
            required
            autoComplete="off"
            maxLength={255}
            value={boxes.now.clientId ?? ""}
            onChange={(e) => boxes.set("clientId", e.target.value)}
          />
        </label>
        <label className="field">
          Client secret
          <input
            type="password"
            autoComplete="new-password"
            maxLength={1000}
            disabled={!canStoreSecret || without}
            required={!!was?.hasSecret && other && canStoreSecret && !without}
            placeholder={keeps ? "Unchanged if blank" : ""}
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
          />
        </label>
      </div>
      {was?.hasSecret && (
        <label>
          <input type="checkbox" checked={without} onChange={(e) => setWithout(e.target.checked)} />
          No client secret (public client)
        </label>
      )}
      {!canStoreSecret && (
        <p className="muted">
          This server can't store a secret, so use a public client, or ask your server operator to set{" "}
          <code>MODULES_SECRET_KEY</code>.
        </p>
      )}
      {other && (
        <p className="old" role="status">
          A different issuer or client ID unlinks {users(connected)}. They link again by verified email, or by
          signing in here once.{strands(state)}
        </p>
      )}
      <fieldset>
        <legend>Options</legend>
        <label>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          On
        </label>
        <label>
          <input type="checkbox" checked={matchEmail} onChange={(e) => setMatchEmail(e.target.checked)} />
          <span>
            Match users by verified email
            <span className="muted">
              Otherwise, and always for administrators, they sign in here once to link.
            </span>
          </span>
        </label>
        <label>
          <input
            type="checkbox"
            disabled={!enabled || other || !(proven || was?.required)}
            checked={required}
            onChange={(e) => setRequired(e.target.checked)}
          />
          <span>
            Require for everyone but administrators
            {!proven && !required && (
              <span className="muted">Available once someone has signed in with it.</span>
            )}
          </span>
        </label>
      </fieldset>
      {required && (
        <label className="field">
          Sign in again after, in days
          <input
            type="number"
            inputMode="numeric"
            required
            min={1}
            max={90}
            value={boxes.now.recheckDays ?? ""}
            onChange={(e) => boxes.set("recheckDays", e.target.value)}
          />
        </label>
      )}
      {lists && (
        <label className="field">
          App list scope, optional
          <input
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            pattern="[\x21\x23-\x5B\x5D-\x7E]*"
            title="One scope, without spaces"
            maxLength={100}
            value={listed}
            onChange={(e) => setScope(e.target.value)}
          />
        </label>
      )}
      {lists && (
        <p className="muted">
          For a chrome module that shows each person's apps. Allow the scope at your provider first.
        </p>
      )}
      {required && (!was?.required || Number(typed("recheckDays")) < was.recheckDays) && (
        <p className="old" role="status">
          Users who haven't signed in with it in that time are signed out now.
        </p>
      )}
      {!!was && ((was.required && !required) || (was.enabled && !enabled)) && (
        <p className="old" role="status">
          {`${was.required ? LOOSER : ""}${enabled ? "" : strands(state)}`.trim() || "The button goes away."}
        </p>
      )}
    </Sheet>
  );
}
