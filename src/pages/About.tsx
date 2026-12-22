import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useInstall, useTitle } from "../app.js";

/**
 * The app's legal notices. LICENSE-EXTENSION-EXCEPTION.md section 2 needs this
 * page reachable by everyone, signed in or not, and out of a theme's reach:
 * nothing here but the page's look and the theme's own line comes from a theme.
 */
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
      <section className="card">
        <h2>OllieFMS app {__APP_VERSION__}</h2>
        <p>Copyright © 2026 OG Holdings US, Inc.</p>
        <p>
          This is free software under the{" "}
          <a href="/licenses/LICENSE.txt">GNU Affero General Public License, version 3</a>, with the{" "}
          <a href="/licenses/LICENSE-EXTENSION-EXCEPTION.txt">OllieFMS App Extension Exception 1.0</a>. You
          may share and change it under those terms.
        </p>
        <p>It comes with no warranty, to the extent the law allows.</p>
        <p>
          <a href={__SOURCE_URL__}>Get the source code of this version</a>
        </p>
        <p>
          <a href="/licenses/third-party.txt">Licences of the software it's built with</a>
        </p>
      </section>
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
