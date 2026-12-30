// Tagging teammates with @ in a note (1.114.0), as plain functions: where an
// @ is being typed, who it may mean, putting their name in, and which names
// are still in the note when it is saved.

/** Someone who can be tagged (from GET /v1/notes/mentionable). */
export type Teammate = { id: string; name: string; seesSensitive: boolean };

/** An @ being typed just before the caret: where it starts and what follows it ("" right after the @). */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const start = before.lastIndexOf("@");
  if (start < 0) return null;
  // At the start, or after a space or bracket: not an email address.
  if (start > 0 && !/[\s([{]/.test(before[start - 1] ?? "")) return null;
  const query = before.slice(start + 1);
  // A name is a few words on one line.
  if (query.length > 40 || /\n/.test(query) || /^\s/.test(query) || query.split(" ").length > 4) return null;
  return { start, query };
}

/** Who an @ may mean, best first: names that start with what was typed, then a word in them, then the rest that hold it. */
export function matching(team: readonly Teammate[], query: string, limit = 8): Teammate[] {
  const q = query.trim().toLowerCase();
  const rank = (t: Teammate) => {
    const name = t.name.toLowerCase();
    if (name.startsWith(q)) return 0;
    if (name.split(/\s+/).some((w) => w.startsWith(q))) return 1;
    return name.includes(q) ? 2 : -1;
  };
  return team.map((t) => ({ t, r: rank(t) })).filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.t.name.localeCompare(b.t.name)).slice(0, limit).map((x) => x.t);
}

/** The note with "@Name " in place of the @ being typed (start to caret), and where the caret goes. */
export function putMention(text: string, start: number, caret: number, name: string): { value: string; caret: number } {
  const after = text.slice(caret).replace(/^\S*/, ""); // the rest of a word being typed goes
  const put = `@${name}${/^\s/.test(after) ? "" : " "}`;
  return { value: text.slice(0, start) + put + after, caret: start + put.length };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const tagOf = (name: string) => new RegExp(`(^|[\\s([{])@${escape(name)}(?![\\p{L}\\p{N}])`, "giu");

/** Where each tag is in a note: "@Name" for the names given (the longest first, so "Ann Lee" is not "Ann"). */
export function tagsIn(text: string, names: readonly string[]): { from: number; to: number; name: string }[] {
  const found: { from: number; to: number; name: string }[] = [];
  for (const name of [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length)) {
    for (const m of text.matchAll(tagOf(name))) {
      const from = (m.index) + (m[1]?.length ?? 0), to = from + 1 + name.length;
      if (!found.some((f) => from < f.to && to > f.from)) found.push({ from, to, name });
    }
  }
  return found.sort((a, b) => a.from - b.from);
}

/** The teammates still tagged in the note (their "@Name" is in it), once each. */
export function taggedIn(text: string, team: readonly Teammate[]): Teammate[] {
  const names = new Set(tagsIn(text, team.map((t) => t.name)).map((t) => t.name));
  return team.filter((t) => names.has(t.name));
}

/**
 * Who a text tags once edited, by id: those named in it, whoever was tagged before still among them (one who has left
 * too). A tag is taken out only when its "@Name" was in the text opened and is no longer: one whose name is not there
 * (renamed since, or tagged through the API) stays tagged however the words change.
 */
export function tagsAfterEdit(was: readonly { id: string; name: string }[], opened: string, now: string, tagged: readonly Teammate[]): string[] {
  return [...new Set([
    ...was.filter((m) => tagsIn(now, [m.name]).length > 0 || tagsIn(opened, [m.name]).length === 0).map((m) => m.id),
    ...tagged.map((t) => t.id),
  ])];
}

/** The same people tagged, in whatever order. */
export const sameTags = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** A note's text in pieces, the tags marked (to show them highlighted). */
export function withTags(text: string, names: readonly string[]): { text: string; tag: boolean }[] {
  const out: { text: string; tag: boolean }[] = [];
  let at = 0;
  for (const t of tagsIn(text, names)) {
    if (t.from > at) out.push({ text: text.slice(at, t.from), tag: false });
    out.push({ text: text.slice(t.from, t.to), tag: true });
    at = t.to;
  }
  if (at < text.length) out.push({ text: text.slice(at), tag: false });
  return out;
}
