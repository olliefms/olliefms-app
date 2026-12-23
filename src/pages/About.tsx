import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useInstall, useTitle } from "../app.js";
import { Legal } from "./Legal.js";

/** Open to everyone, signed in or not. */
export function About() {
  const { config, theme, themeProblem, extensions = [], extensionsProblem, session } = useInstall();
  useTitle("About");
  const server = useQuery({
    queryKey: ["server-version"],
    queryFn: () => session.client.system.version(),
    retry: 1,
  });
  const signedOut = !session.signedIn();
  // There is no menu round it then.
  const closed = !signedOut && session.lastMe()?.company?.status === "closed";
  return (
    <div className={signedOut || closed ? "notice wide" : undefined}>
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
        {config.unknown && (
          <p className="problem">Unknown settings in config.json: {config.unknown.join(", ")}</p>
        )}
        {extensionsProblem && (
          <p className="problem">The extensions couldn't be loaded, so none are used: {extensionsProblem}</p>
        )}
        {themeProblem && (
          <p className="problem">
            The custom theme couldn't be loaded. Using the built-in theme: {themeProblem}
          </p>
        )}
      </section>
      {signedOut && <Link to="/">Back to sign in</Link>}
      {closed && <Link to="/">Back</Link>}
    </div>
  );
}
