import { useQueryClient } from "@tanstack/react-query";
import { ONLY_HERE, useInstall, useMe, useTitle } from "../app.js";
import { useLeave } from "../pages/Account.js";
import { Outside } from "../pages/SignedOut.js";
import { setHere } from "../time.js";
import { Tips } from "../ui/Glyph.js";
import { Export } from "./Export.js";
import { accountLink, closingSays, seesExport } from "./model.js";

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
  const { company } = me;
  if (!company) return null;
  const link = accountLink(company);
  return (
    <Outside title="This account is closed" wide>
      <Tips />
      <p>{closingSays(company) ?? "Nothing was deleted. For access, ask the account's owner."}</p>
      <div className="actions">
        {link && (
          <a className="button" href={link}>
            Reactivate account
          </a>
        )}
        <button
          type="button"
          className="button quiet"
          onClick={() => void queries.invalidateQueries({ queryKey: ["me"] })}
        >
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
      {unreached && (
        <p className="problem" role="alert">
          Couldn't reach the server. You're still signed in. {ONLY_HERE}
        </p>
      )}
      {seesExport(me) && <Export />}
    </Outside>
  );
}
