// @vitest-environment node
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Plugin } from "vite";
import { describe, expect, it } from "vitest";

import { appVersion, VERSION_FILE } from "./appVersion";

/** A VERSION file of its own, so a test can change it. */
function versionFile(version: string): string {
  const path = join(mkdtempSync(join(tmpdir(), "hyplug-version-")), "VERSION");
  writeFileSync(path, `${version}\n`);
  return path;
}

type Handler = (req: unknown, res: { setHeader(name: string, value: string): void; end(body: string | Buffer): void }) => void;

/** What a middleware the plugin adds answers at this path: its headers and body. */
function served(configure: (server: { middlewares: { use(path: string, handler: Handler): void } }) => void, path: string) {
  let handler: Handler | undefined;
  configure({ middlewares: { use(at, h) { if (at === path) handler = h; } } });
  if (!handler) throw new Error(`nothing served at ${path}`);
  const headers: Record<string, string> = {};
  let body = "";
  handler({}, { setHeader(name, value) { headers[name] = value; }, end(b) { body = b.toString(); } });
  return { headers, body };
}

function hook(plugin: Plugin, name: "config" | "configureServer" | "configurePreviewServer" | "generateBundle"): (...args: unknown[]) => unknown {
  const h: unknown = plugin[name];
  if (typeof h !== "function") throw new Error(`no ${name} hook`);
  return h as (...args: unknown[]) => unknown;
}

describe("the version the build publishes", () => {
  it("is the VERSION file's, in the top bar and in version.json beside the app", () => {
    const plugin = appVersion(versionFile("1.106.0"));
    expect(hook(plugin, "config")()).toEqual({ define: { __APP_VERSION__: JSON.stringify("1.106.0") } });
    const emitted: { fileName: string; source: string }[] = [];
    hook(plugin, "generateBundle").call({ emitFile: (f: { fileName: string; source: string }) => { emitted.push(f); } });
    expect(emitted).toEqual([{ type: "asset", fileName: VERSION_FILE, source: JSON.stringify({ version: "1.106.0" }) }]);
  });

  it("is served uncached while developing, read afresh each time", () => {
    const file = versionFile("1.106.0");
    const plugin = appVersion(file);
    const configure = (server: unknown) => hook(plugin, "configureServer")(server);
    const first = served(configure, `/${VERSION_FILE}`);
    expect(first.headers["Cache-Control"]).toBe("no-store");
    expect(JSON.parse(first.body)).toEqual({ version: "1.106.0" });
    writeFileSync(file, "1.107.0\n");
    expect(JSON.parse(served(configure, `/${VERSION_FILE}`).body)).toEqual({ version: "1.107.0" });
  });

  it("is served uncached by `vite preview`, from the built app, as nginx serves it", () => {
    const dist = mkdtempSync(join(tmpdir(), "hyplug-dist-"));
    writeFileSync(join(dist, VERSION_FILE), JSON.stringify({ version: "1.107.0" }));
    const plugin = appVersion(versionFile("1.106.0"));
    const preview = (server: object) => hook(plugin, "configurePreviewServer")({ ...server, config: { root: "/", build: { outDir: dist } } });
    const got = served(preview, `/${VERSION_FILE}`);
    expect(got.headers["Cache-Control"]).toBe("no-store");
    expect(JSON.parse(got.body)).toEqual({ version: "1.107.0" });
  });
});
