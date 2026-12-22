import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ONLY_HERE, useInstall, useTitle } from "../app.js";
import type { Me } from "../auth/session.js";
import { useSave } from "../save.js";
import { type Appearance, appearance, setAppearance } from "../theme/apply.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";

const CHOICES: [Appearance, string][] = [
  ["system", "Same as this device"],
  ["light", "Light"],
  ["dark", "Dark"],
];

export function Account({ me }: { me: Me }) {
  const { session, theme } = useInstall();
  useTitle("Your account");
  const may = useCan();
  // The server's own sign-in is always at /idp, on whatever host. Elsewhere somebody else keeps the name and
  // the other sign-ins.
  const here = !!me.issuer && new URL(me.issuer).pathname === "/idp";
  const [look, setLook] = useState(appearance);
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
  return (
    <>
      <h1>Your account</h1>
      <section className="card">
        <h2>{me.displayName}</h2>
        {me.username && <p className="muted">Signs in as {me.username}</p>}
        {unreached && (
          <p className="problem" role="alert">
            The server can't be reached, so you're still signed in. Try again when you're connected.{" "}
            {ONLY_HERE}
          </p>
        )}
        {!here && me.issuer && (
          <p className="muted">
            Your name, and signing out of a device you lost, are looked after where you sign in:{" "}
            {new URL(me.issuer).host}.
          </p>
        )}
        <div className="actions">
          <button type="button" className="button" disabled={busy} onClick={leave}>
            {busy ? "Signing out…" : "Sign out"}
          </button>
          {here && may("me.update") && (
            <Opens sheet={(close) => <NameForm me={me} close={close} />}>Change your name</Opens>
          )}
          {here && may("me.signOutEverywhere") && (
            <Opens
              sheet={(close) => (
                <Sure
                  title="Sign out everywhere?"
                  submit="Sign out everywhere"
                  dismiss="Cancel"
                  words="You are signed out here and on every other device, within a quarter of an hour. Do this when a device of yours is lost."
                  done="You are signed out everywhere."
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
          <legend>Appearance on this device</legend>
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
    </>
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
                say("Your name is saved.");
                close();
              },
            })
          : close()
      }
    >
      {boxes.line("name", "Name, as others see it", { required: true })}
    </Sheet>
  );
}
