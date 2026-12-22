import "@fontsource-variable/figtree";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.js";
import { CALLBACK_PATH, createSession } from "./auth/session.js";
import { HostUnreachable, loadConfig } from "./config.js";
import { readKept } from "./kept.js";
import { Legal } from "./pages/Legal.js";
import { applyTheme, loadTheme } from "./theme/apply.js";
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
    const { theme, problem: themeProblem } = await loadTheme(config.theme);
    applyTheme(theme);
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
    const kept = session.signedIn() ? await readKept(session.signInId()) : [];
    root.render(
      <StrictMode>
        <App kept={kept} install={{ config, theme, themeProblem, session }} signInProblem={signInProblem} />
      </StrictMode>,
    );
  } catch (e) {
    applyTheme(BUILTIN);
    const passing = e instanceof HostUnreachable;
    root.render(
      <main className="notice wide">
        <h1>{passing ? "The app can't open right now" : "The app isn't set up yet"}</h1>
        <p>{message(e)}</p>
        <p>
          {passing
            ? "This usually passes. Try again in a moment."
            : "If you run this install, the self-hosting guide explains every setting."}
        </p>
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
