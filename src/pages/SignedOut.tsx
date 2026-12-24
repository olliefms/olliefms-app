import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useInstall, useTitle } from "../app.js";
import { dress, NOBODY, useCompany } from "../company.js";
import { SUSPENDED } from "../export/closed.js";
import { clearShown, dropPush, OPEN_KEY, PUSH_KEY, sweepPush } from "../notices/push.js";
import { plain } from "../problem.js";
import { BUILTIN } from "../theme/builtin.js";
import { Brand } from "../ui/Brand.js";

/**
 * A page outside the menu: signed out, or stopped before the app could open. It looks like the server's
 * sign-in page, which comes next (olliefms-server, src/idp/assets.ts): change both.
 */
export function Outside(props: { title?: string; wide?: boolean; children?: ReactNode }) {
  const { title, wide, children } = props;
  const { theme } = useInstall();
  const told = useCompany();
  const company = typeof told === "string" ? null : told;
  const [drawn, setDrawn] = useState<string>();
  const name = company?.name ?? theme.brand.name;
  const icon = theme.brand.icon ?? (theme.brand === BUILTIN.brand ? "/icon.svg" : undefined);
  const ours = theme.brand.logo || theme.brand.logoDark;
  const Name = title ? "p" : "h1";
  return (
    <div
      className={`outside${company === undefined ? " unknown" : ""}${wide ? " wide" : ""}`}
      style={company?.color ? dress(company.color, company.menu) : undefined}
    >
      <main>
        <header>
          {company?.logo && (
            <img
              className="paper"
              src={company.logo}
              alt=""
              hidden={drawn !== company.logo}
              onLoad={() => setDrawn(company.logo)}
            />
          )}
          {!company && ours && <Brand on="surface" />}
          {!company && !ours && icon && <img className="mark" src={icon} alt="" />}
          <Name className={!company && ours ? "hidden" : "who"}>{name}</Name>
        </header>
        {title && <h1 tabIndex={-1}>{title}</h1>}
        {children}
      </main>
      <footer>
        {company && <span>{theme.brand.name}</span>}
        <Link to="/about">About</Link>
      </footer>
    </div>
  );
}

export function Notice({ title, children }: { title: string; children?: ReactNode }) {
  useTitle(title);
  return <Outside title={title}>{children}</Outside>;
}

export function Suspended({ children }: { children?: ReactNode }) {
  return (
    <Notice title="This account is suspended">
      <p>For help, contact whoever hosts it.</p>
      {children}
    </Notice>
  );
}

/** Kept in a browser where the driver app was chosen last. */
const DRIVER_KEY = "olliefms.driver-app-first";
/** Whoever has installed the app has chosen it. */
const installed = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;

export function SignedOut(props: {
  returnTo: string;
  ended: boolean;
  problem: string | undefined;
  /** A sign-in to start without a press, once. */
  now?: { due: boolean };
}) {
  const { session, config } = useInstall();
  const told = useCompany();
  useTitle("Sign in");
  const driverApp = installed() ? undefined : config.driverApp;
  // The app chosen here last comes first, except for a link to one of this app's own pages.
  const [driverFirst] = useState(
    () => /^\/([?#]|$)/.test(props.returnTo) && !props.ended && !!localStorage.getItem(DRIVER_KEY),
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  // Where a sign-in ended by itself, that person's notifications go on.
  const [shows, setShows] = useState(
    // Without push nothing comes while nobody is signed in.
    () => !!localStorage.getItem(PUSH_KEY) && !localStorage.getItem(OPEN_KEY),
  );
  useEffect(() => void sweepPush(), []);
  // The Back button can bring this page back as it was left.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => e.persisted && setBusy(false);
    addEventListener("pageshow", back);
    return () => removeEventListener("pageshow", back);
  }, []);
  const signIn = async () => {
    setBusy(true);
    setFailed(undefined);
    try {
      localStorage.removeItem(DRIVER_KEY);
      await session.signIn(props.returnTo);
    } catch (e) {
      setFailed(`The sign-in page could not be opened. ${plain(e, "")}`);
      setBusy(false);
    }
  };
  const start = useRef(signIn);
  const { now } = props;
  useEffect(() => {
    // The company comes first: there may be none to sign in to.
    if (!now?.due || told === undefined) return;
    now.due = false;
    if (told !== SUSPENDED && told !== NOBODY) void start.current();
  }, [now, told]);
  const problem = failed ?? props.problem;
  if (told === SUSPENDED) return <Suspended />;
  if (told === NOBODY)
    return (
      <Outside title="There is no company at this address.">
        <p>Check the spelling.</p>
      </Outside>
    );
  const office = (
    <button
      key="office"
      type="button"
      className={driverApp && driverFirst ? "button quiet" : "button"}
      disabled={busy}
      onClick={signIn}
    >
      {busy ? "Opening the sign-in page…" : driverApp ? "Office app" : "Sign in"}
    </button>
  );
  const driver = driverApp && (
    <a
      key="driver"
      className={driverFirst ? "button" : "button quiet"}
      href={driverApp}
      onClick={() => localStorage.setItem(DRIVER_KEY, "1")}
    >
      Driver app
    </a>
  );
  return (
    <Outside>
      {props.ended && !problem && <p role="status">You were signed out.</p>}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {driver ? (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset is for a form, and this is two ways on.
        <div role="group" aria-labelledby="sign-in-to" className="ways">
          <p id="sign-in-to">Sign in to</p>
          {driverFirst ? [driver, office] : [office, driver]}
        </div>
      ) : (
        office
      )}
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
    </Outside>
  );
}
