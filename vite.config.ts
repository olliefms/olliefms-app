import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin, type ViteDevServer } from "vite";
import { VitePWA } from "vite-plugin-pwa";

/** Tells an open page that a newer one is being served. */
const build = Date.now().toString(36);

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
    if (execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim())
      console.warn(
        "There are uncommitted changes. Before others use this build, set APP_SOURCE_URL to the changed source.",
      );
    return `${repository}/tree/${commit}`;
  } catch {
    throw new Error(
      "Set APP_SOURCE_URL to the address of this version's source code (there is no git commit)",
    );
  }
}

const PDFJS = "node_modules/pdfjs-dist";
const pdfParts = ["cmaps", "standard_fonts", "wasm"].flatMap((part) =>
  readdirSync(join(PDFJS, part))
    // Of the decoders, only those in plain script: the app allows no WebAssembly.
    // Without the Liberation fonts, a PDF that brings no sans-serif of its own is shown in the device's.
    .filter((name) => !/liberation/i.test(name))
    .filter((name) => part !== "wasm" || /_nowasm_fallback\.js$|^LICENSE_(?!.*(QUICKJS|QCMS))/.test(name))
    .map((name) => join(PDFJS, part, name)),
);

/** Adds version.json, and the licence texts the About screen links to: ours and every package's in the build. */
function extraFiles(): Plugin {
  const own = ["LICENSE", "LICENSE-EXTENSION-EXCEPTION.md"];
  return {
    name: "extra-files",
    configureServer(server) {
      server.middlewares.use("/licenses", (req, res) => {
        const file = own.find((name) => req.url === `/${name.replace(/\.md$/, "")}.txt`);
        res.setHeader("content-type", "text/plain; charset=utf-8");
        res.end(file ? readFileSync(file) : "Made when the app is built.");
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ build }) });
      const roots = new Set<string>();
      for (const id of this.getModuleIds()) {
        const found = /^\0?(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id);
        if (found?.[1]) roots.add(found[1]);
      }
      const texts = [...roots].sort().map((root) => {
        const { name, version, license } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
        const text = readdirSync(root).find((file) => /^licen[cs]e/i.test(file));
        if (!text) this.warn(`${name} ships no licence text`);
        // The PDF viewer brings fonts, decoders and stand-ins for older browsers by others.
        const more = name === "pdfjs-dist" ? pdfParts : [];
        const all = [
          ...(text ? [join(root, text)] : []),
          ...(name === "pdfjs-dist" ? ["src/files/core-js-LICENSE.txt"] : []),
          ...more.filter((file) => /\/LICENSE/.test(file)),
        ];
        return `${name} ${version} (${license})\n\n${all.map((file) => readFileSync(file, "utf8").trim()).join("\n\n")}`;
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

/**
 * What the PDF viewer reads as it needs it: its worker, fonts, character maps and decoders for scans.
 * They keep their names, because its code asks for them by those, in a folder named for its version.
 */
function pdfFiles(): Plugin {
  const root = PDFJS;
  const folder = `assets/pdfjs-${JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version}`;
  const files = new Map([[`${folder}/pdf.worker.min.mjs`, join(root, "legacy/build/pdf.worker.min.mjs")]]);
  for (const file of pdfParts) files.set(file.replace(root, folder), file);
  return {
    name: "pdf-files",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = files.get(req.url?.slice(1).split("?")[0] ?? "");
        if (!file) return next();
        if (/\.m?js$/.test(file)) res.setHeader("content-type", "text/javascript");
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const [fileName, file] of files)
        this.emitFile({ type: "asset", fileName, source: readFileSync(file) });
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
    // The examples, to try or test against. The browser asks for these files by plain names only.
    server.middlewares.use("/extensions", (req, res, next) => {
      const found = /^\/([a-z-]+)\/([a-z-]+\.(html|js|css|json|svg))$/.exec(req.url ?? "");
      if (!found?.[3]) return next();
      try {
        const [, name = "", part = ""] = found;
        const at = ["examples/extensions", "examples/chrome"].map((folder) => join(folder, name, part));
        const file = readFileSync(at.find((path) => existsSync(path)) ?? "");
        const kind = {
          html: "text/html",
          js: "text/javascript",
          css: "text/css",
          json: "application/json",
          svg: "image/svg+xml",
        };
        res.setHeader("content-type", kind[found[3] as keyof typeof kind]);
        res.setHeader("access-control-allow-origin", "*");
        res.end(file);
      } catch {
        next();
      }
    });
  };
  return { name: "local-config", configureServer: serve, configurePreviewServer: serve };
}

/** In the service worker: a host that is restarting counts as one that can't be reached. */
const failOnServerError = {
  fetchDidSucceed: async ({ response }: { response: Response }) => {
    if (response.status >= 500) throw new Error(`The host answered ${response.status}`);
    return response;
  },
};

/** In the service worker: so does one that hasn't begun to answer in 4 seconds. */
const failWhenSlow = {
  requestWillFetch: async ({ request, state }: { request: Request; state?: Record<string, unknown> }) => {
    const slow = new AbortController();
    if (state) state.timer = setTimeout(() => slow.abort(), 4000);
    return new Request(request, { signal: slow.signal });
  },
  fetchDidSucceed: async ({ response, state }: { response: Response; state?: Record<string, unknown> }) => {
    clearTimeout(state?.timer as number);
    return response;
  },
};

export default defineConfig({
  define: {
    __BUILD__: JSON.stringify(build),
    __APP_VERSION__: JSON.stringify(pkg.version),
    __SOURCE_URL__: JSON.stringify(sourceUrl()),
  },
  plugins: [
    react(),
    extraFiles(),
    pdfFiles(),
    localConfig(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: false, // src/main.tsx does it
      manifest: false,
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2,txt,webmanifest}"],
        // Files on record are read from the server, so the PDF viewer has no use without a connection.
        globIgnores: ["themes/**", "extensions/**", "push.js", "assets/pdf-*.js", "assets/pdfjs-*/**"],
        importScripts: ["/push.js"],
        skipWaiting: true,
        clientsClaim: true,
        navigateFallback: null,
        // Or "/" is the kept index.html, with the security headers of the day it was kept.
        directoryIndex: null,
        runtimeCaching: [
          {
            // Pages come from the host, with its current security headers. The kept copy is for
            // when it can't answer, or not soon. On a server that shares this address, its own pages stay its own.
            urlPattern: ({ request, url, sameOrigin }) =>
              sameOrigin &&
              request.mode === "navigate" &&
              !/^\/(v1|idp|track|brand|\.well-known|openapi\.json|llms\.txt|licenses|themes|extensions)(\/|$)/.test(
                url.pathname,
              ),
            handler: "NetworkOnly",
            options: {
              precacheFallback: { fallbackURL: "/index.html" },
              plugins: [failOnServerError, failWhenSlow],
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin &&
              (url.pathname === "/config.json" ||
                url.pathname.startsWith("/themes/") ||
                /^\/extensions\/.*\.json$/.test(url.pathname)),
            handler: "NetworkFirst",
            options: { cacheName: "install", networkTimeoutSeconds: 4, plugins: [failOnServerError] },
          },
        ],
      },
    }),
  ],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
