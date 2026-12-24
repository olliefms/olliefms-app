import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { ONLY_HERE, useInstall, useTitle } from "../app.js";
import type { Me } from "../auth/session.js";
import { keepSlash, useSlash } from "../chrome/layout.js";
import { useSave } from "../save.js";
import { type Appearance, appearance, setAppearance } from "../theme/apply.js";
import { device } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { ZONES, zoneName } from "../ui/zones.js";

const CHOICES: [Appearance, string][] = [
  ["system", "Same as this device"],
  ["light", "Light"],
  ["dark", "Dark"],
];

/** Signing out, and whether the server couldn't be told. */
export function useLeave() {
  const { session } = useInstall();
  const [busy, setBusy] = useState(false);
  const [unreached, setUnreached] = useState(false);
  const leave = async () => {
    setBusy(true);
    setUnreached(false);
    try {
      await session.signOut();
    } catch {
      setUnreached(true);
      setBusy(false);
    }
  };
  return { busy, unreached, leave };
}

export function Account({ me }: { me: Me }) {
  const { session, theme, chrome } = useInstall();
  useTitle("Your account");
  const slash = useSlash();
  const may = useCan();
  // The server's own sign-in is always at /idp, on whatever host. Elsewhere somebody else keeps the name and
  // the other sign-ins.
  const here = !!me.issuer && new URL(me.issuer).pathname === "/idp";
  const [look, setLook] = useState(appearance);
  const { busy, unreached, leave } = useLeave();
  return (
    <>
      <h1>Your account</h1>
      <section className="card">
        <h2>{me.displayName}</h2>
        {me.username && me.username !== me.displayName && <p className="muted">Username: {me.username}</p>}
        {unreached && (
          <p className="problem" role="alert">
            Couldn't reach the server. You're still signed in. {ONLY_HERE}
          </p>
        )}
        <p className="muted">
          Time zone: {me.preferences.timeZone ? zoneName(me.preferences.timeZone) : "same as this device"}
        </p>
        <p>
          <Link to="/notifications/choices">Notification settings</Link>
        </p>
        {!here && me.issuer && (
          <p className="muted">
            Your name and other sessions are managed by your sign-in provider: {new URL(me.issuer).host}.
          </p>
        )}
        <div className="actions">
          <button type="button" className="button quiet" disabled={busy} onClick={leave}>
            {busy ? "Signing out…" : "Sign out"}
          </button>
          {here && may("me.update") && (
            <Opens sheet={(close) => <NameForm me={me} close={close} />}>Edit name</Opens>
          )}
          {may("me.update") && (
            <Opens sheet={(close) => <ZoneForm me={me} close={close} />}>Edit time zone</Opens>
          )}
          {here && may("me.signOutEverywhere") && (
            <Opens
              sheet={(close) => (
                <Sure
                  title="Sign out everywhere?"
                  submit="Sign out everywhere"
                  dismiss="Cancel"
                  words="Signs you out on every device within 15 minutes."
                  done="Signed out everywhere."
                  change={() => session.client.me.signOutEverywhere()}
                  after={() => session.forget()}
                  reads={[]}
                  close={close}
                />
              )}
            >
              Sign out everywhere
            </Opens>
          )}
          {unreached && (
            <button type="button" className="button quiet" onClick={() => session.forget()}>
              Sign out on this device only
            </button>
          )}
        </div>
      </section>
      {theme.colors.light && theme.colors.dark && (
        <fieldset className="card">
          <legend>Appearance</legend>
          {CHOICES.map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name="appearance"
                checked={look === value}
                onChange={() => {
                  setLook(value);
                  setAppearance(theme, value);
                }}
              />
              {label}
            </label>
          ))}
        </fieldset>
      )}
      {Object.values(chrome?.areas ?? {}).some((area) => area.slash) && (
        <fieldset className="card">
          <legend>Keyboard</legend>
          <label>
            <input type="checkbox" checked={slash} onChange={(e) => keepSlash(e.target.checked)} />
            Press / to search
          </label>
        </fieldset>
      )}
    </>
  );
}

function ZoneForm({ me, close }: { me: Me; close: () => void }) {
  const { session } = useInstall();
  const queries = useQueryClient();
  const was = me.preferences.timeZone ?? "";
  const zones: [string, string][] = ZONES.map(([zone, name]) => [zone, name]);
  for (const zone of [device, was])
    if (zone && !zones.some(([known]) => known === zone)) zones.push([zone, zoneName(zone)]);
  const [zone, setZone] = useState(was);
  const save = useSave(
    (timeZone: string | null, idempotencyKey) => session.client.me.update({ timeZone }, { idempotencyKey }),
    () => queries.invalidateQueries({ queryKey: ["me"] }),
  );
  return (
    <Sheet
      title="Your time zone"
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        zone === was
          ? close()
          : save.mutate(zone || null, {
              onSuccess: () => {
                say("Time zone saved.");
                close();
              },
            })
      }
    >
      <label className="field">
        Time zone
        <select value={zone} onChange={(e) => setZone(e.target.value)}>
          <option value="">Device time zone ({zoneName(device)})</option>
          {zones.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <p className="muted">Stops use local time. Hours of service use the driver's home terminal.</p>
    </Sheet>
  );
}

function NameForm({ me, close }: { me: Me; close: () => void }) {
  const { session } = useInstall();
  const queries = useQueryClient();
  const boxes = useBoxes({ name: me.displayName });
  const save = useSave(
    (displayName: string, idempotencyKey) => session.client.me.update({ displayName }, { idempotencyKey }),
    () => queries.invalidateQueries({ queryKey: ["me"] }),
  );
  return (
    <Sheet
      title="Your name"
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        boxes.changed("name")
          ? save.mutate(boxes.typed("name"), {
              onSuccess: () => {
                say("Name saved.");
                close();
              },
            })
          : close()
      }
    >
      {boxes.line("name", "Name", { required: true })}
    </Sheet>
  );
}
