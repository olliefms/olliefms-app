import { type ReactNode, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useMe, useTitle } from "../app.js";
import { can, featureSays, isForm, isRecord, offAt } from "./model.js";

/**
 * A section's pages, for as long as its feature is on. Once it is off a list gives way to a note, and the
 * old records still open, to be read.
 */
export function Switched({ section, children }: { section: string; children: ReactNode }) {
  const me = useMe();
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const feature = offAt(me, pathname);
  const [reads, setReads] = useState(state?.past === true);
  if (!feature) return children;
  const settings = can(me, "settings.features.update") && <Link to="/settings/features">Features</Link>;
  const read = () => {
    setReads(true);
    // A form has no past to show.
    if (isForm(pathname)) navigate(`/${section}`);
  };
  if (isForm(pathname) || !(reads || isRecord(pathname)))
    return <Off feature={feature} settings={settings} read={read} />;
  return (
    <>
      <p className="old">
        {featureSays(feature)} is turned off. Past records are read-only. {settings}
      </p>
      {children}
    </>
  );
}

function Off({ feature, settings, read }: { feature: string; settings: ReactNode; read: () => void }) {
  const label = featureSays(feature);
  useTitle(label);
  return (
    <>
      <h1>{label}</h1>
      <p className="lead">Turned off for your company. {settings}</p>
      <button type="button" className="button quiet" onClick={read}>
        <span className="words">View past records</span>
      </button>
    </>
  );
}
