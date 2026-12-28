// @vitest-environment node
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { compareVersions, parseWhatsNew, unseenEntries } from "./src/components/whatsNew/entries";
import { whatsNew } from "./whatsNew";

const repo = (path: string) => new URL(`../${path}`, import.meta.url).pathname;

/** A list of its own, so a test can write it. */
function listFile(text: string): string {
  const path = join(mkdtempSync(join(tmpdir(), "hyplug-whats-new-")), "whats-new.md");
  writeFileSync(path, text);
  return path;
}

const LIST = "# What's new\n\nHow to add one: a heading, then lines.\n- like this\n\n## 1.190.10\n- Ten.\n- Check: ten.\n\n## 1.190.9\n- Nine.\n";

describe("What's new in each version", () => {
  it("has an entry for the version being built, at the top: every VERSION gets one", () => {
    const version = readFileSync(repo("VERSION"), "utf8").trim();
    const entries = parseWhatsNew(readFileSync(repo("docs/whats-new.md"), "utf8"));
    expect(entries[0]?.version, `docs/whats-new.md needs "## ${version}" at the top, with one or two plain lines for recruiters`).toBe(version);
    expect(entries.length).toBeGreaterThanOrEqual(10);
  });

  it("is built into the app, newest first, without what is above the first version", () => {
    const plugin = whatsNew(listFile(LIST));
    const config = plugin.config as () => { define: Record<string, string> };
    expect(JSON.parse(config().define.__WHATS_NEW__ ?? "null")).toEqual([
      { version: "1.190.10", lines: ["Ten.", "Check: ten."] },
      { version: "1.190.9", lines: ["Nine."] },
    ]);
  });

  it("stops the build when the list is written wrong, saying which line", () => {
    const wrong = (text: string) => () => parseWhatsNew(text);
    expect(wrong("## 1.190.0\n- One.\n## 1.191.0\n- Two.\n")).toThrow(/line 3: 1\.191\.0 comes after 1\.190\.0/);
    expect(wrong("## 1.190.0\n- One.\n## 1.190.0\n- Again.\n")).toThrow(/line 3: .*each once/);
    expect(wrong("## Version 1.190.0\n- One.\n")).toThrow(/line 1: each heading is a version number/);
    expect(wrong("## 1.190.0\n- One.\n### Details\n")).toThrow(/line 3: each heading is a version number/);
    expect(wrong("## 1.190.0\n## 1.189.0\n- One.\n")).toThrow(/line 2: 1\.190\.0 has no line/);
    expect(wrong("## 1.190.0\n")).toThrow(/1\.190\.0 has no line/);
    expect(wrong("## 1.190.0\n- One.\n- Two.\n- Three.\n")).toThrow(/line 4: 1\.190\.0 has more than 2 lines/);
    expect(wrong("## 1.190.0\n- One that goes on\n  onto a second line.\n")).toThrow(/line 3: each line under 1\.190\.0 starts with "- "/);
    expect(wrong(`## 1.190.0\n- ${"x".repeat(301)}\n`)).toThrow(/line 2: a line is at most 300 characters \(this one has 301\)/);
    expect(wrong("## 1.190.0\n- **Calls.** One.\n")).toThrow(/line 2: no \*\* marks/);
    expect(parseWhatsNew(`# What's new\r\n\r\n## 1.190.0\r\n- ${"x".repeat(300)}\r\n`)).toHaveLength(1);
  });

  it("orders versions as numbers, and finds those someone has not seen", () => {
    expect(compareVersions("1.190.10", "1.190.9")).toBeGreaterThan(0);
    expect(compareVersions("1.99.0", "1.100.0")).toBeLessThan(0);
    expect(compareVersions("2.0.0", "2.0.0")).toBe(0);
    const entries = parseWhatsNew("## 1.192.0\n- c\n## 1.191.0\n- b\n## 1.190.0\n- a\n## 1.189.0\n- z\n");
    const versions = (seen: string | null, running: string) => unseenEntries(entries, seen, running).map((e) => e.version);
    expect(versions("1.189.0", "1.191.0")).toEqual(["1.191.0", "1.190.0"]);
    expect(versions("1.191.0", "1.191.0")).toEqual([]);
    expect(versions("1.192.0", "1.191.0"), "a tab not reloaded since an update").toEqual([]);
    expect(versions(null, "1.191.0"), "never seen one: this version's only").toEqual(["1.191.0"]);
  });
});
