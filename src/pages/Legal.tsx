/**
 * The app's legal notices. Section 2 of LICENSE-EXTENSION-EXCEPTION.md needs every
 * user to be able to reach them, so this works without settings, a server, a theme
 * or a sign-in, and the page shown when the app can't start has it too.
 */
export function Legal() {
  return (
    <section className="card">
      <h2>OllieFMS app {__APP_VERSION__}</h2>
      <p>Copyright © 2026 OG Holdings US, Inc.</p>
      <p>
        This is free software under the{" "}
        <a href="/licenses/LICENSE.txt">GNU Affero General Public License, version 3</a>, with the{" "}
        <a href="/licenses/LICENSE-EXTENSION-EXCEPTION.txt">OllieFMS App Extension Exception 1.0</a>. You may
        share and change it under those terms.
      </p>
      <p>It comes with no warranty, to the extent the law allows.</p>
      <p>
        <a href={__SOURCE_URL__}>Get the source code of this version</a>
      </p>
      <p>
        <a href="/licenses/third-party.txt">Licences of the software it's built with</a>
      </p>
    </section>
  );
}
