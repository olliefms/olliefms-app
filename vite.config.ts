import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin, type ViteDevServer } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));

/**
 * Where the About screen sends people for this version's source. The AGPL needs
 * it to be the source of what is running, so a changed copy sets APP_SOURCE_URL.
 */
function sourceUrl(): string {
  if (process.env.APP_SOURCE_URL) return process.env.APP_SOURCE_URL;
  const repository = "https://github.com/olliefms/olliefms-app";
  try {
    const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", stdio: "pipe" }).trim();
    return `${repository}/tree/${commit}`;
  } catch {
    throw new Error(
      "Set APP_SOURCE_URL to the address of this version's source code (there is no git commit)",
    );
  }
}

/** Serves the licence texts the About screen links to, with one for every package in the build. */
function licenses(): Plugin {
  const own = ["LICENSE", "LICENSE-EXTENSION-EXCEPTION.md"];
  return {
    name: "licenses",
    configureServer(server) {
      server.middlewares.use("/licenses", (req, res) => {
        const file = own.find((name) => req.url === `/${name.replace(/\.md$/, "")}.txt`);
        res.setHeader("content-type", "text/plain; charset=utf-8");
        res.end(file ? readFileSync(file) : "Made when the app is built.");
      });
    },
    generateBundle() {
      const roots = new Set<string>();
      for (const id of this.getModuleIds()) {
        const found = /^\0?(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id);
        if (found?.[1]) roots.add(found[1]);
      }
      const texts = [...roots].sort().map((root) => {
        const { name, version, license } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
        const text = readdirSync(root).find((file) => /^licen[cs]e/i.test(file));
        if (!text) this.warn(`${name} ships no licence text`);
        return `${name} ${version} (${license})\n\n${text ? readFileSync(join(root, text), "utf8").trim() : ""}`;
      });
      this.emitFile({
        type: "asset",
        fileName: "licenses/third-party.txt",
        source: `${texts.join(`\n\n${"-".repeat(72)}\n\n`)}\n`,
      });
      for (const name of own)
        this.emitFile({
          type: "asset",
          fileName: `licenses/${name.replace(/\.md$/, "")}.txt`,
          source: readFileSync(name),
        });
    },
  };
}

/** Points `vite` and `vite preview` at a server on this computer; a built app ships an empty config.json. */
function localConfig(): Plugin {
  const serve = (server: { middlewares: ViteDevServer["middlewares"] }) => {
    server.middlewares.use("/config.json", (_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(readFileSync(process.env.APP_CONFIG ?? "config.local.json"));
    });
  };
  return { name: "local-config", configureServer: serve, configurePreviewServer: serve };
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __SOURCE_URL__: JSON.stringify(sourceUrl()),
  },
  plugins: [
    react(),
    licenses(),
    localConfig(),
    VitePWA({
      registerType: "prompt",
      manifest: false,
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2,txt,webmanifest}"],
        globIgnores: ["themes/**"],
        // On a server that shares this address, its own pages must reach it.
        navigateFallbackDenylist: [/^\/(v1|idp|oauth|track|unsubscribe|\.well-known|licenses|themes)(\/|$)/],
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && (url.pathname === "/config.json" || url.pathname.startsWith("/themes/")),
            handler: "NetworkFirst",
            options: { cacheName: "install", networkTimeoutSeconds: 4 },
          },
        ],
      },
    }),
  ],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
