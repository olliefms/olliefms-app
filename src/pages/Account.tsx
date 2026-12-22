import { useState } from "react";
import { useInstall, useTitle } from "../app.js";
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
    try {
      await session.signOut();
    } catch {
      setUnreached(true);
    }
  };
  return (
    <>
      <h1>Your account</h1>
      <section className="card">
        <h2>{me.displayName}</h2>
        {me.username && <p className="muted">Signs in as {me.username}</p>}
        {unreached ? (
          <>
            <p role="alert">
              You're signed out on this device, but the server couldn't be told. Your sign-in page may still
              remember you, so don't leave a shared computer until you've tried again.
            </p>
            <button type="button" className="button" onClick={() => session.forget()}>
              Done
            </button>
          </>
        ) : (
          <button type="button" className="button" disabled={busy} onClick={leave}>
            {busy ? "Signing out…" : "Sign out"}
          </button>
        )}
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
