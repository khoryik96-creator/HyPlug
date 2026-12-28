// HyPlug's What's new: one or two plain lines for each version, newest first,
// written in docs/whats-new.md with every update (AGENTS.md, "Review before
// merge"). The build reads the file (web/whatsNew.ts) into __WHATS_NEW__; the
// app shows the entries newer than the last version each person saw.
// Pure: no browser and no file system, so the build and the app share it.

export type WhatsNewEntry = { version: string; lines: readonly string[] };

/** A version number as the VERSION file has it: major.minor.patch. */
export const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
/** The most an entry's line may be (characters): it is read in a small panel. */
export const MAX_LINE = 300;
/** Lines an entry may have: what changed, then (if useful) what to check. */
export const MAX_LINES = 2;

/** Orders two version numbers as numbers (1.190.10 after 1.190.9): below 0 when a comes first. */
export function compareVersions(a: string, b: string): number {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * The entries of docs/whats-new.md, newest first. Each is a heading
 * "## <version>" with one or two lines under it starting with "- ". What is
 * above the first heading (what the file is, how to add to it) is left out.
 * Anything else throws, saying which line, so the file cannot be shown wrong.
 */
export function parseWhatsNew(text: string, file = "docs/whats-new.md"): WhatsNewEntry[] {
  const entries: { version: string; lines: string[] }[] = [];
  const finish = (at: string) => {
    const last = entries.at(-1);
    if (last?.lines.length === 0) throw new Error(`${at}: ${last.version} has no line under it (one or two, each starting with "- ")`);
  };
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trimEnd(), at = `${file} line ${String(i + 1)}`;
    if (line.startsWith("#") && entries.length === 0 && !line.startsWith("## ")) return; // the file's title
    if (line.startsWith("#")) {
      const version = line.startsWith("## ") ? line.slice(3).trim() : "";
      if (!VERSION_PATTERN.test(version)) throw new Error(`${at}: each heading is a version number, as "## 1.190.0", not "${line}"`);
      finish(at);
      const before = entries.at(-1);
      if (before && compareVersions(version, before.version) >= 0) {
        throw new Error(`${at}: ${version} comes after ${before.version}; the newest version is at the top, each once`);
      }
      entries.push({ version, lines: [] });
      return;
    }
    const entry = entries.at(-1);
    if (!entry || line.trim() === "") return;
    if (!line.startsWith("- ") || line.slice(2).trim() === "") throw new Error(`${at}: each line under ${entry.version} starts with "- " and says something (no wrapped lines)`);
    const said = line.slice(2).trim();
    if (said.includes("**")) throw new Error(`${at}: no ** marks; the app shows a line's words as they are`);
    if (said.length > MAX_LINE) throw new Error(`${at}: a line is at most ${String(MAX_LINE)} characters (this one has ${String(said.length)}); say less, or use the second line`);
    entry.lines.push(said);
    if (entry.lines.length > MAX_LINES) throw new Error(`${at}: ${entry.version} has more than ${String(MAX_LINES)} lines`);
  });
  finish(file);
  return entries;
}

/**
 * The entries to show someone running `running` who last saw `seen`: those
 * after it, up to the version running, newest first. Someone who never saw
 * one (new, or since before What's new) gets the running version's only.
 */
export function unseenEntries(entries: readonly WhatsNewEntry[], seen: string | null, running: string): WhatsNewEntry[] {
  if (seen === null) return entries.filter((e) => e.version === running);
  return entries.filter((e) => compareVersions(e.version, seen) > 0 && compareVersions(e.version, running) <= 0);
}
