import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useInstall, useTitle } from "../app.js";
import { Legal } from "./Legal.js";

/** Open to everyone, signed in or not. `alone` where it has no menu round it though somebody is signed in. */
export function About({ alone = false }: { alone?: boolean }) {
  const { config, theme, themeProblem, companyThemeProblem, session, ...install } = useInstall();
  const { extensions = [], extensionsProblem, chrome, chromeProblem } = install;
  useTitle("About");
  const server = useQuery({
    queryKey: ["server-version"],
    queryFn: () => session.client.system.version(),
    retry: 1,
  });
  const signedOut = !session.signedIn();
  return (
    <div className={signedOut || alone ? "notice wide" : undefined}>
      <h1>About this app</h1>
      <Legal />
      <section className="card">
        <h2>This install</h2>
        <dl>
          <dt>Theme</dt>
          <dd>
            {theme.name}
            {theme.version && ` ${theme.version}`}
            {theme.publisher && `, by ${theme.publisher}`}
          </dd>
          {chrome && (
            <>
              <dt>Layout</dt>
              <dd>
                {chrome.name} {chrome.version}, by {chrome.publisher}
              </dd>
            </>
          )}
          {extensions.length > 0 && (
            <>
              <dt>Extensions</dt>
              <dd>{extensions.map((x) => `${x.name} ${x.version}, by ${x.publisher}`).join("; ")}</dd>
            </>
          )}
          <dt>Server</dt>
          <dd>
            {config.server}
            {server.data && `, version ${server.data.version}`}
            {server.error && ", not reachable now"}
          </dd>
          {server.data && server.data.modules.length > 0 && (
            <>
              <dt>Server modules</dt>
              <dd>
                {server.data.modules.map((m) => `${m.name} ${m.version}, by ${m.publisher}`).join("; ")}
              </dd>
            </>
          )}
        </dl>
        {config.problem && <p className="problem">{config.problem}</p>}
        {config.unknown && (
          <p className="problem">Unknown settings in config.json: {config.unknown.join(", ")}</p>
        )}
        {extensionsProblem && (
          <p className="problem">The extensions couldn't be loaded, so none are used: {extensionsProblem}</p>
        )}
        {companyThemeProblem && (
          <p className="problem">The company's theme couldn't be used: {companyThemeProblem}</p>
        )}
        {chromeProblem && (
          <p className="problem">
            The custom layout couldn't be loaded. Using the standard layout: {chromeProblem}
          </p>
        )}
        {themeProblem && (
          <p className="problem">
            The custom theme couldn't be loaded. Using the built-in theme: {themeProblem}
          </p>
        )}
      </section>
      {signedOut && <Link to="/">Back to sign in</Link>}
      {alone && <Link to="/">Back</Link>}
    </div>
  );
}
