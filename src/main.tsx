import "@fontsource-variable/figtree";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.js";
import { CALLBACK_PATH, createSession, startsSignIn } from "./auth/session.js";
import { asksStandard, choseStandard, keepStandard } from "./chrome/layout.js";
import { startChrome } from "./chrome/used.js";
import { keptBrand, keptChrome, keptTheme } from "./company.js";
import { HostUnreachable, loadConfig } from "./config.js";
import { loadExtensions } from "./extensions/extensions.js";
import { readKept } from "./kept.js";
import { Legal } from "./pages/Legal.js";
import { applyTheme, loadTheme, wearCompany, wearTheme } from "./theme/apply.js";
import { BUILTIN } from "./theme/builtin.js";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function storageWorks(): boolean {
  try {
    localStorage.setItem("olliefms.probe", "1");
    localStorage.removeItem("olliefms.probe");
    return !!sessionStorage;
  } catch {
    return false;
  }
}

async function start() {
  const root = createRoot(document.getElementById("root") as HTMLElement);
  try {
    if (!storageWorks())
      throw new Error("This browser blocks storage for this site. Allow it, then try again.");
    const config = await loadConfig();
    // A way back that no module can draw over: the app's address with this after it.
    const rest = asksStandard(new URL(location.href));
    if (rest) {
      keepStandard(true);
      history.replaceState(null, "", rest);
    }
    const chrome = startChrome(config.chrome, keptChrome(config.server));
    const [{ theme, problem: themeProblem }, { extensions, problem: extensionsProblem }] = await Promise.all([
      loadTheme(config.theme),
      loadExtensions(config.extensions),
      // Nobody who chose the standard layout waits for it.
      choseStandard() || chrome,
    ]);
    applyTheme(theme);
    wearTheme(keptTheme(config.server), config.server);
    const session = createSession(config);

    // The code in the address works once, so it is used before anything can render twice.
    let signInProblem: string | undefined;
    if (location.pathname === CALLBACK_PATH) {
      let next = "/";
      try {
        next = await session.finishSignIn();
      } catch (e) {
        if (!session.signedIn()) signInProblem = message(e);
      }
      history.replaceState(null, "", next);
    }
    // Gone from the address before anything starts, so going back or a reload doesn't start it again.
    const signInNow = startsSignIn(location.pathname);
    if (signInNow) history.replaceState(null, "", "/");
    if (signInNow && session.signedIn()) {
      // What is kept here may be from before the new password, or somebody else's. It stays until the new one works.
      const back = (e: PageTransitionEvent) => e.persisted && location.reload();
      addEventListener("pageshow", back);
      try {
        return await session.signIn("/");
      } catch {
        removeEventListener("pageshow", back); // the app opens as it was
      }
    }
    if (session.signedIn()) wearCompany(session.lastMe()?.brand ?? keptBrand(config.server));
    const kept = session.signedIn() ? await readKept(session.signInId()) : [];
    root.render(
      <StrictMode>
        <App
          kept={kept}
          install={{
            config,
            theme,
            themeProblem,
            extensions,
            extensionsProblem,
            session,
          }}
          signInProblem={signInProblem}
          signInNow={signInNow && !session.signedIn()}
        />
      </StrictMode>,
    );
  } catch (e) {
    applyTheme(BUILTIN);
    const passing = e instanceof HostUnreachable;
    root.render(
      <main className="notice wide">
        <h1>{passing ? "The app can't open" : "The app isn't set up yet"}</h1>
        <p>{message(e)}</p>
        <p>{passing ? "Try again in a moment." : "See the self-hosting guide for configuration."}</p>
        <button type="button" className="button" onClick={() => location.reload()}>
          Try again
        </button>
        <Legal />
      </main>,
    );
  }
}

start();
if (import.meta.env.PROD) navigator.serviceWorker?.register("/sw.js").catch(() => {});
