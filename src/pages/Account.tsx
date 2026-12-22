import { useState } from "react";
import { ONLY_HERE, useInstall, useTitle } from "../app.js";
import type { Me } from "../auth/session.js";
import { type Appearance, appearance, setAppearance } from "../theme/apply.js";

const CHOICES: [Appearance, string][] = [
  ["system", "Same as this device"],
  ["light", "Light"],
  ["dark", "Dark"],
];

export function Account({ me }: { me: Me }) {
  const { session, theme } = useInstall();
  useTitle("Your account");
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
        <div className="actions">
          <button type="button" className="button" disabled={busy} onClick={leave}>
            {busy ? "Signing out…" : "Sign out"}
          </button>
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
