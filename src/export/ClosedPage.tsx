import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ONLY_HERE, useInstall, useMe, useTitle } from "../app.js";
import { useLeave } from "../pages/Account.js";
import { Outside } from "../pages/SignedOut.js";
import { plain } from "../problem.js";
import { setHere } from "../time.js";
import { Tips } from "../ui/Glyph.js";
import { Export } from "./Export.js";
import { accountLink, closingSays, deletionPlanned, seesExport } from "./model.js";

/**
 * All there is of the app while the company's account is closed: what happened, its records for whoever may
 * have them, and the way back. The address stays, so once it is open again people are where they were.
 */
export function ClosedPage() {
  const me = useMe();
  const { session } = useInstall();
  const queries = useQueryClient();
  const { busy, unreached, leave } = useLeave();
  useTitle("Account closed");
  setHere(me.preferences?.timeZone ?? null);
  const [checked, setChecked] = useState("");
  const check = async () => {
    setChecked("Checking…");
    await queries.refetchQueries({ queryKey: ["me"] });
    const { error } = queries.getQueryState(["me"]) ?? {};
    setChecked(error ? plain(error) : "Still closed.");
  };
  // It can take the place of the page somebody was on.
  useEffect(() => document.querySelector<HTMLElement>(".outside h1")?.focus(), []);
  const { company } = me;
  if (!company) return null;
  const link = accountLink(company);
  return (
    <Outside title="This account is closed" wide>
      <Tips />
      <p className={deletionPlanned(company) ? "problem" : undefined}>
        {closingSays(company) ?? "Nothing was deleted. For access, ask the account's owner."}
      </p>
      <div className="actions">
        {link && (
          <a className="button" href={link}>
            Reactivate account
          </a>
        )}
        <button type="button" className="button quiet" onClick={check}>
          Check again
        </button>
        <button type="button" className="button quiet" disabled={busy} onClick={leave}>
          {busy ? "Signing out…" : "Sign out"}
        </button>
        {unreached && (
          <button type="button" className="button quiet" onClick={() => session.forget()}>
            Sign out on this device only
          </button>
        )}
      </div>
      <p role="status" className="checked">
        {checked}
      </p>
      {unreached && (
        <p className="problem" role="alert">
          Couldn't reach the server. You're still signed in. {ONLY_HERE}
        </p>
      )}
      {seesExport(me) && <Export />}
    </Outside>
  );
}
