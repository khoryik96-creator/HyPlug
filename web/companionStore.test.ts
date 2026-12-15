// @vitest-environment node
// The companion packaged for the Chrome Web Store: the download's files at the
// zip's root, under the store's name with its icons, without the self-update.
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { companionFiles, zip } from "./companionZip";
import { STORE_NAME, storeFiles, storeHome } from "./companionStore";

const dir = new URL("../extension/linkedin-companion/", import.meta.url).pathname;
const storeDir = new URL("../extension/store/", import.meta.url).pathname;

interface Manifest { name?: string; version?: string; icons?: Record<string, string>; action?: { default_title?: string; default_icon?: Record<string, string> }; host_permissions?: string[] }

describe("the companion for the Chrome Web Store", () => {
  const files = storeFiles(dir, storeDir);
  const manifest = JSON.parse(files.get("manifest.json")?.toString() ?? "{}") as Manifest;

  it("has the manifest at the zip's root, at the download's version, under the store's name", () => {
    const download = JSON.parse(companionFiles(dir).get("hiringplug-linkedin-companion/manifest.json")?.toString() ?? "{}") as Manifest;
    expect(manifest.version).toBe(download.version);
    expect(manifest.name).toBe(STORE_NAME);
    expect(manifest.action?.default_title).toBe(STORE_NAME);
    expect([...files.keys()].every((n) => !n.startsWith("hiringplug-linkedin-companion/"))).toBe(true);
  });

  it("carries its icons, each a PNG the manifest names", () => {
    expect(Object.keys(manifest.icons ?? {})).toEqual(["16", "32", "48", "128"]);
    for (const path of [...Object.values(manifest.icons ?? {}), ...Object.values(manifest.action?.default_icon ?? {})]) {
      expect(files.get(path)?.subarray(1, 4).toString(), path).toBe("PNG");
    }
  });

  it("keeps to the store's limits: a name of 75 characters at most, a description of 132", () => {
    const m = manifest as Manifest & { description?: string };
    expect(m.name?.length).toBeLessThanOrEqual(75);
    expect(m.description?.length ?? 0).toBeGreaterThan(0);
    expect(m.description?.length).toBeLessThanOrEqual(132);
  });

  it("its popup has no update link (no update page in the package)", () => {
    const popup = files.get("popup.html")?.toString() ?? "";
    expect(popup).not.toContain('id="update"');
    expect(popup).toContain('id="connect"');
  });

  it("leaves out the self-update and the tests; every file the companion runs is there", () => {
    const names = [...files.keys()];
    for (const gone of ["updater.js", "update.html", "update.js", "README.md"]) expect(names).not.toContain(gone);
    expect(names.some((n) => n.startsWith("test/"))).toBe(false);
    for (const kept of ["worker.js", "bridge.js", "popup.html", "popup.js", "profilepdf.js", "callshortcuts.js", "pdf.js", "reader.js"]) expect(names).toContain(kept);
  });

  it("opens beside the page (1.14.0): its side panel's files, and the popup's button that opens it", () => {
    const m = manifest as Manifest & { permissions?: string[]; side_panel?: { default_path?: string } };
    expect(m.permissions).toContain("sidePanel");
    expect(m.side_panel?.default_path).toBe("panel.html");
    for (const kept of ["panel.html", "panel.css", "panel.js", "dock.js", "sidepanel.js"]) expect([...files.keys()]).toContain(kept);
    const popup = files.get("popup.html")?.toString() ?? "";
    expect(popup).toContain('id="dock"');
    expect(popup).toContain('<script src="dock.js"></script>');
  });

  it("carries the side panel's Add to HyPlug (1.15.0) and Connect + note (1.16.0)", () => {
    const names = [...files.keys()];
    for (const kept of ["panelimport.js", "sidepanelimport.js"]) expect(names).toContain(kept);
    expect(names).not.toContain("paneltabs.js"); // 1.16.1: no Add | Connect tabs, Add is in the profile card
    const connect = ["panel.css", "panel.js", "panellimits.js", "limits.js", "templates.js", "worker.js", "dom.js", "find.js", "note.js", "send.js", "page.js"];
    for (const kept of connect) expect(names).toContain(`connect/${kept}`);
  });

  it("comes connected to its HyPlug (1.22.0): access to it, and its address in home.js; the download has neither", () => {
    expect(storeHome(storeDir)).toBe("https://hyplug.co");
    expect(manifest.host_permissions).toEqual(["https://www.linkedin.com/*", "https://*.licdn.com/*", "https://hyplug.co/*"]);
    expect(files.get("home.js")?.toString()).toContain(`const HOME = "https://hyplug.co";`);
    const download = companionFiles(dir);
    expect(download.get("hiringplug-linkedin-companion/home.js")?.toString()).toContain("const HOME = '';");
    const downloaded = JSON.parse(download.get("hiringplug-linkedin-companion/manifest.json")?.toString() ?? "{}") as Manifest;
    expect(downloaded.host_permissions).not.toContain("https://hyplug.co/*");
  });

  it("is the same bytes each build", () => {
    expect(zip(storeFiles(dir, storeDir)).equals(zip(storeFiles(dir, storeDir)))).toBe(true);
  });

  it("is built in the web image too: it copies both folders the build reads", () => {
    const dockerfile = readFileSync(new URL("../deploy/web.Dockerfile", import.meta.url), "utf8");
    for (const folder of ["extension/linkedin-companion", "extension/store"]) {
      expect(dockerfile, folder).toContain(`COPY ${folder} /${folder}`);
    }
  });
});
