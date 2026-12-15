// The LinkedIn companion packaged for the Chrome Web Store: the same files as
// the download (companionZip.ts), at the zip's root as the store reads them,
// under the store's name with its icons (extension/store), and without the
// self-update (Chrome updates a store install itself; the store accepts no
// code that rewrites the extension), and connected to its HyPlug by itself
// (extension/store/home.json, 1.22.0). Built with the web app, so the package
// is always the version in this checkout: the owner uploads it in the Chrome
// Web Store's developer dashboard (docs/playbooks/chrome-web-store.md).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

import { companionFiles, zip } from "./companionZip";

export const COMPANION_STORE_ZIP = "linkedin-companion-store.zip";
/** The store's listed name: the companion's own, "for LinkedIn" (another company's name is never the product's). */
export const STORE_NAME = "HyPlug Companion for LinkedIn";
/** The self-update's files, left out of the store's package. */
const SELF_UPDATE = new Set(["updater.js", "update.html", "update.js", "README.md"]);
const ICON_SIZES = [16, 32, 48, 128] as const;

interface Manifest { name: string; icons?: Record<string, string>; action?: { default_title?: string; default_icon?: Record<string, string> }; host_permissions?: string[] }

/** The HyPlug the store's companion connects by itself (extension/store/home.json; home.js, 1.22.0): its origin, https only. */
export function storeHome(storeDir: string): string {
  const { origin } = JSON.parse(readFileSync(join(storeDir, "home.json"), "utf8")) as { origin?: unknown };
  const url = new URL(String(origin));
  if (url.protocol !== "https:" || url.origin !== origin) throw new Error(`extension/store/home.json: "${String(origin)}" is not an https origin`);
  return url.origin;
}

/** The store package's files (path at the zip's root → contents). storeDir: extension/store. */
export function storeFiles(dir: string, storeDir: string): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  for (const [name, data] of companionFiles(dir)) {
    const path = name.slice(name.indexOf("/") + 1); // out of the download's folder
    if (!SELF_UPDATE.has(path)) out.set(path, data);
  }
  const manifest = JSON.parse(out.get("manifest.json")?.toString("utf8") ?? "{}") as Manifest;
  const icons = Object.fromEntries(ICON_SIZES.map((s) => [String(s), `icons/icon-${String(s)}.png`]));
  manifest.name = STORE_NAME;
  manifest.icons = icons;
  manifest.action = { ...manifest.action, default_title: STORE_NAME, default_icon: { 16: icons["16"] ?? "", 32: icons["32"] ?? "" } };
  // Its HyPlug: access to it from the install, and its address in home.js, which connects it by itself.
  const home = storeHome(storeDir);
  manifest.host_permissions = [...(manifest.host_permissions ?? []), `${home}/*`];
  const homeJs = out.get("home.js")?.toString("utf8") ?? "";
  if (!homeJs.includes("const HOME = '';")) throw new Error("home.js has no HOME to fill in");
  out.set("home.js", Buffer.from(homeJs.replace("const HOME = '';", `const HOME = ${JSON.stringify(home)};`)));
  out.set("manifest.json", Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`));
  // Its popup without the update link (the update page is not in the package).
  const popup = out.get("popup.html")?.toString("utf8") ?? "";
  out.set("popup.html", Buffer.from(popup.replace(/\s*<p><button id="update"[^]*?<\/p>/, "")));
  for (const s of ICON_SIZES) out.set(`icons/icon-${String(s)}.png`, readFileSync(join(storeDir, "icons", `icon-${String(s)}.png`)));
  return out;
}

/** Serves /linkedin-companion-store.zip while developing and adds it to the built app. */
export function companionStore(dir: string, storeDir: string): Plugin {
  const build = () => zip(storeFiles(dir, storeDir));
  return {
    name: "hiringplug-companion-store",
    configureServer(server) {
      server.middlewares.use(`/${COMPANION_STORE_ZIP}`, (_req, res) => {
        res.setHeader("Content-Type", "application/zip");
        res.end(build());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: COMPANION_STORE_ZIP, source: build() });
    },
  };
}
