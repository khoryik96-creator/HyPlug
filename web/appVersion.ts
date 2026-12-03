// HyPlug's version (the VERSION file, raised with every update): shown in the
// top bar (__APP_VERSION__) and published beside the app as /version.json, so
// a tab left open across an update can tell that the server has a newer
// HyPlug (src/newVersion.ts). Served uncached, as nginx serves it
// (deploy/nginx.conf), while developing and by `vite preview`.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

export const VERSION_FILE = "version.json";

export function appVersion(versionPath: string): Plugin {
  const version = () => readFileSync(versionPath, "utf8").trim();
  const body = () => JSON.stringify({ version: version() });
  return {
    name: "hyplug-app-version",
    config() {
      return { define: { __APP_VERSION__: JSON.stringify(version()) } };
    },
    configureServer(server) {
      server.middlewares.use(`/${VERSION_FILE}`, (_req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        res.end(body());
      });
    },
    configurePreviewServer(server) {
      const built = resolve(server.config.root, server.config.build.outDir, VERSION_FILE);
      server.middlewares.use(`/${VERSION_FILE}`, (_req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        res.end(readFileSync(built));
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: VERSION_FILE, source: body() });
    },
  };
}
