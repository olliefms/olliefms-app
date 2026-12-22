import { type ReactNode, useState } from "react";
import { Link } from "react-router";
import { useInstall, useTitle } from "../app.js";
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
      <Link to="/about">About this app</Link>
    </main>
  );
}

export function SignedOut(props: { returnTo: string; ended: boolean; problem: string | undefined }) {
  const { session, theme } = useInstall();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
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
      {props.ended && !problem && <p role="status">You were signed out. Sign in again to carry on.</p>}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <button type="button" className="button" disabled={busy} onClick={signIn}>
        {busy ? "Opening the sign-in page…" : "Sign in"}
      </button>
    </Notice>
  );
}
