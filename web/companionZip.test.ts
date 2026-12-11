// @vitest-environment node
import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { companionBundle, companionFiles, crc32, zip } from "./companionZip";

const dir = new URL("../extension/linkedin-companion/", import.meta.url).pathname;

/** Reads a zip back by its central directory: name → contents (checked against its CRC). */
function unzip(z: Buffer): Map<string, Buffer> {
  const end = z.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = z.readUInt16LE(end + 10);
  let at = z.readUInt32LE(end + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    expect(z.readUInt32LE(at)).toBe(0x02014b50);
    const crc = z.readUInt32LE(at + 16), size = z.readUInt32LE(at + 20), nameLength = z.readUInt16LE(at + 28), offset = z.readUInt32LE(at + 42);
    const name = z.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    const dataAt = offset + 30 + z.readUInt16LE(offset + 26) + z.readUInt16LE(offset + 28);
    const data = inflateRawSync(z.subarray(dataAt, dataAt + size));
    expect(crc32(data), name).toBe(crc);
    out.set(name, data);
    at += 46 + nameLength;
  }
  return out;
}

describe("the companion download", () => {
  it("holds the extension's files in one folder, without its tests", () => {
    const files = unzip(zip(companionFiles(dir)));
    const names = [...files.keys()];
    expect(names).toContain("hiringplug-linkedin-companion/manifest.json");
    expect(names).toContain("hiringplug-linkedin-companion/worker.js");
    expect(names.some((n) => n.includes("/test/")), "tests stay out").toBe(false);
    const manifest = JSON.parse(files.get("hiringplug-linkedin-companion/manifest.json")?.toString() ?? "{}") as { manifest_version?: number };
    expect(manifest.manifest_version).toBe(3);
  });

  it("carries the side panel (1.14.0), its Add to HyPlug (1.15.0), Add in the profile card (1.16.1), Save this job ad (1.17.0) and Owl (1.18.0): the page the manifest names and every file it and the worker load", () => {
    const files = companionFiles(dir);
    const manifest = JSON.parse(files.get("hiringplug-linkedin-companion/manifest.json")?.toString() ?? "{}") as { side_panel?: { default_path?: string } };
    expect(manifest.side_panel?.default_path).toBe("panel.html");
    const panel = files.get("hiringplug-linkedin-companion/panel.html")?.toString() ?? "";
    const worker = files.get("hiringplug-linkedin-companion/worker.js")?.toString() ?? "";
    expect(worker).toContain("'sidepanel.js', 'sidepanelimport.js'");
    const loaded = [...panel.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1] ?? "");
    expect(worker).toContain("importScripts('jobsearch.js', 'sidepaneljob.js', 'sideowl.js', 'linkedinmessagesimport.js')");
    expect(loaded.filter((n) => !n.startsWith("connect/"))).toEqual(["panel.css", "owl.css", "dock.js", "panel.js", "panelimport.js", "paneljob.js", "panelowl.js", "panelowlfiles.js", "panelpages.js"]);
    // Owl's files and voice, and LinkedIn messages' Import CV and Create job (1.19.0), with the tab that allows the microphone.
    for (const name of [...loaded, "sidepanel.js", "sidepanelimport.js", "jobsearch.js", "sidepaneljob.js", "sideowl.js", "linkedinmessagesimport.js",
      "linkedinmessages.js", "micallow.html", "micallow.js"]) expect([...files.keys()]).toContain(`hiringplug-linkedin-companion/${name}`);
  });

  it("carries Connect + note (1.16.0): the panel's and the worker's connect files, and every file the worker injects", () => {
    const files = companionFiles(dir);
    const panel = files.get("hiringplug-linkedin-companion/panel.html")?.toString() ?? "";
    const worker = files.get("hiringplug-linkedin-companion/worker.js")?.toString() ?? "";
    const connect = files.get("hiringplug-linkedin-companion/connect/worker.js")?.toString() ?? "";
    const loaded = [...panel.matchAll(/(?:src|href)="(connect\/[^"]+)"/g)].map((m) => m[1] ?? "");
    expect(loaded).toEqual(["connect/panel.css", "connect/panel.js", "connect/panellimits.js"]);
    expect(worker).toContain("importScripts('connect/limits.js', 'connect/templates.js', 'connect/worker.js')");
    const injected = [...(/const FILES = \[([^\]]+)\]/.exec(connect)?.[1] ?? "").matchAll(/'([^']+)'/g)].map((m) => m[1] ?? "");
    expect(injected).toEqual(["connect/dom.js", "connect/find.js", "connect/note.js", "connect/send.js", "connect/page.js"]);
    for (const name of [...loaded, "connect/limits.js", "connect/templates.js", "connect/worker.js", ...injected]) {
      expect([...files.keys()]).toContain(`hiringplug-linkedin-companion/${name}`);
    }
  });

  it("is also served as the bundle the companion updates itself from: the same files, at its manifest's version", () => {
    const bundle = companionBundle(dir);
    const zipped = [...companionFiles(dir).keys()].map((n) => n.replace("hiringplug-linkedin-companion/", "")).sort();
    expect(Object.keys(bundle.files).sort()).toEqual(zipped);
    const manifest = JSON.parse(bundle.files["manifest.json"] ?? "{}") as { version?: string; name?: string };
    expect(bundle.version).toBe(manifest.version);
    // What installed companions' updaters accept: the listed name changes to HyPlug's
    // once every companion takes either name (1.7.0 onwards).
    expect(manifest.name).toBe("HiringPlug LinkedIn Companion");
    expect(Object.keys(bundle.files)).toContain("update.html");
    // Every path is one the updater writes (extension/linkedin-companion/updater.js).
    for (const p of Object.keys(bundle.files)) expect(p).toMatch(/^[a-z0-9_-]+(\/[a-z0-9_-]+)*\.(js|json|html|css|md|txt)$/i);
  });

  it("is the same bytes each build", () => {
    expect(zip(companionFiles(dir)).equals(zip(companionFiles(dir)))).toBe(true);
  });

  it("checks contents the standard way", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
  });
});
