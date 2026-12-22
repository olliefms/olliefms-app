import "@fontsource-variable/figtree";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.js";
import { CALLBACK_PATH, createSession } from "./auth/session.js";
import { loadConfig } from "./config.js";
import { applyTheme, loadTheme } from "./theme/apply.js";
import { BUILTIN } from "./theme/builtin.js";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function start() {
  const root = createRoot(document.getElementById("root") as HTMLElement);
  try {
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
    root.render(
      <StrictMode>
        <App install={{ config, theme, themeProblem, session }} signInProblem={signInProblem} />
      </StrictMode>,
    );
  } catch (e) {
    applyTheme(BUILTIN);
    root.render(
      <main className="notice">
        <h1>The app isn't set up yet</h1>
        <p>{message(e)}</p>
        <p>If you run this install, the self-hosting guide explains every setting.</p>
        <button type="button" className="button" onClick={() => location.reload()}>
          Try again
        </button>
      </main>,
    );
  }
}

start();
