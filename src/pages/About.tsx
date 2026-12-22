import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useInstall, useTitle } from "../app.js";
import { Legal } from "./Legal.js";

/** Open to everyone, signed in or not. */
export function About() {
  const { config, theme, themeProblem, session } = useInstall();
  useTitle("About");
  const server = useQuery({
    queryKey: ["server-version"],
    queryFn: () => session.client.system.version(),
    retry: 1,
  });
  const signedOut = !session.signedIn();
  return (
    <div className={signedOut ? "notice wide" : undefined}>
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
          <p className="problem">
            config.json has settings this version doesn't know: {config.unknown.join(", ")}
          </p>
        )}
        {themeProblem && (
          <p className="problem">
            This install's own theme could not be used, so you're seeing the built-in one: {themeProblem}
          </p>
        )}
      </section>
      {signedOut && <Link to="/">Back to sign in</Link>}
    </div>
  );
}
