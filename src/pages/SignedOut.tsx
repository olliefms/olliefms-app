import { type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router";
import { useInstall, useTitle } from "../app.js";
import { clearShown, dropPush, PUSH_KEY, sweepPush } from "../notices/push.js";
import { plain } from "../problem.js";
import { Brand } from "../ui/Brand.js";

/** A page outside the menu: signed out, or stopped before the app could open. */
export function Notice({ title, children }: { title: string; children?: ReactNode }) {
  useTitle(title);
  return (
    <main className="notice">
      <Brand on="background" />
      <h1>{title}</h1>
      {children}
      <Link to="/about">About</Link>
    </main>
  );
}

export function SignedOut(props: { returnTo: string; ended: boolean; problem: string | undefined }) {
  const { session, theme } = useInstall();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  // Where a sign-in ended by itself, that person's notifications go on.
  const [shows, setShows] = useState(() => !!localStorage.getItem(PUSH_KEY));
  useEffect(() => void sweepPush(), []);
  const problem = failed ?? props.problem;
  const signIn = async () => {
    setBusy(true);
    setFailed(undefined);
    try {
      await session.signIn(props.returnTo);
    } catch (e) {
      setFailed(`The sign-in page could not be opened. ${plain(e, "")}`);
      setBusy(false);
    }
  };
  return (
    <Notice title={`Sign in to ${theme.brand.name}`}>
      {props.ended && !problem && <p role="status">You were signed out.</p>}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <button type="button" className="button" disabled={busy} onClick={signIn}>
        {busy ? "Opening the sign-in page…" : "Sign in"}
      </button>
      {shows && (
        <button
          type="button"
          className="button quiet"
          onClick={() => {
            void dropPush();
            void clearShown();
            setShows(false);
          }}
        >
          Stop notifications on this device
        </button>
      )}
    </Notice>
  );
}
