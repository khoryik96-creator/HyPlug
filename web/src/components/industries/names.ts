// An agency's industries as recruiters read them: "Banking", not "Financial
// Services / FSI – Banking", and finding one by what is typed. The names are
// each agency's own (Settings › Industries), so they are shortened by rule.
import type { Schemas } from "../../api/client";

export type Category = Schemas["Industry"];
/** An industry (no parent) or a subindustry, with what is shown of it. */
export interface Named {
  id: string;
  /** Never empty. */
  short: string;
  /** "Financial Services / FSI – Banking". */
  path: string;
  /** The industry it is in; an industry stands for itself. */
  industry: string;
  parentId: string | undefined;
  /** What stands in grey beside it where its short name alone could be another's, else "". */
  apart: string;
  /** To choose from: neither it nor its industry is retired. */
  active: boolean;
  retired: boolean;
}
export interface Names {
  get: (id: string) => Named | undefined;
  /** What may be chosen, by name: the industries, and one's subindustries. */
  roots: Named[];
  under: (id: string) => Named[];
  /** The best fits for what is typed first; none when it has no letter or number. */
  find: (typed: string) => Named[];
}

export const WHOLE = "whole industry";

/** The name before a dash and what follows it. A dash with no space at all is part of a word (E-Commerce). */
const DASH = /\s+[-–—]\s*|\s*[-–—]\s+/;
function cut(label: string): [string, string] {
  const at = DASH.exec(label);
  return at ? [label.slice(0, at.index).trim(), label.slice(at.index + at[0].length).trim()] : ["", label.trim()];
}
const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** What an industry's subindustries start with when it only says the industry again: its own name, or one word that (nearly) all of them start with ("FSI", "Tech", "P&C"). */
function repeats(industry: string, subs: Category[]): (first: string) => boolean {
  const counted = subs.some((s) => !s.retired) ? subs.filter((s) => !s.retired) : subs;
  const firsts = counted.map((s) => cut(s.label)[0]).filter(Boolean);
  const shared = firsts.find((f) => { const n = firsts.filter((x) => same(x, f)).length; return n > 1 && n >= counted.length * 0.75; });
  return (first) => same(first, industry) || (shared !== undefined && same(first, shared));
}

/** One industry's subindustries by their short names. Two that would come out alike keep their full ones. */
function shortened(industry: string, subs: Category[]): Map<string, string> {
  const again = repeats(industry, subs);
  const short = new Map(subs.map((s) => {
    const [first, rest] = cut(s.label);
    if (!rest) return [s.id, s.label];
    return [s.id, first === "" || again(first) ? rest : `${first} – ${rest}`];
  }));
  const all = [...short.values()];
  return new Map(subs.map((s) => { const name = short.get(s.id) ?? s.label; return [s.id, all.filter((n) => same(n, name)).length > 1 ? s.label : name]; }));
}

/* Finding one. Letters of any language count; accents, capitals and kinds of dash do not. */
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase().replace(/[‐‑‒–—−]/g, "-");
const wordsOf = (s: string) => plain(s).split(/[^\p{L}\p{N}&]+/u).filter(Boolean);
const SMALL = new Set(["&", "and", "of", "the", "for"]);
/** Every word a name has; "E-Commerce" is also "ecommerce". */
const known = (s: string) => [...wordsOf(s), ...wordsOf(plain(s).replace(/(\p{L})-(?=\p{L})/gu, "$1"))];
/** "Food & Beverage" is also "f&b" and "fb"; "Information Technology & Services" is also "it". */
function initials(s: string): string[] {
  const words = wordsOf(s);
  if (words.length < 2) return [];
  const all = words.map((w) => w[0]).join("");
  return [all, all.replaceAll("&", ""), all.split("&")[0] ?? ""].filter((x) => x.length > 1);
}
/** The same word with another ending: packaging and package, plastics and plastic, printing and print. */
function kin(typed: string, own: string): boolean {
  let n = 0;
  while (n < typed.length && typed[n] === own[n]) n++;
  return n >= 5 && n >= own.length * 0.7;
}

interface Known { it: Named; short: string; first: string | undefined; label: string; words: string[]; initials: string[]; others: string[][]; industry: string[] }
const knownOf = (it: Named, item: Category): Known => ({
  it, short: plain(it.short), first: wordsOf(it.short)[0], label: plain(item.label), words: known(`${it.short} ${item.label}`), initials: initials(it.short),
  others: item.aliases.map(known), industry: it.parentId ? known(it.industry) : [],
});
/** How well one typed word fits: 0 not at all, higher is better. */
function fit(k: Known, word: string): number {
  if (k.first === word || k.first === `${word}s` || k.initials.includes(word)) return 5.6; // "hospital": Hospitals before Hospitality
  if (k.short.startsWith(word)) return 5;
  if (k.words.some((o) => o.startsWith(word))) return 4;
  if (k.others.some((other) => other.some((o) => o.startsWith(word)))) return 3.5;
  if (word.length > 2 && k.label.includes(word)) return 3;
  if (k.words.some((o) => kin(word, o))) return 2;
  return k.industry.some((o) => o.startsWith(word)) ? 1 : 0;
}
const byName = (a: Named, b: Named) => a.short.localeCompare(b.short);

/** An industry stands before its subindustries. Every typed word has to fit; when nothing has them all, those that have some of them. */
function search(all: Known[], typed: string): Named[] {
  const words = wordsOf(typed);
  const telling = words.filter((w) => !SMALL.has(w));
  const want = telling.length ? telling : words;
  if (!want.length) return [];
  const best = (score: (fits: number[]) => number) => all
    .map((k) => ({ it: k.it, score: score(want.map((w) => fit(k, w))) }))
    .filter((x) => x.score >= 1)
    .map((x) => (x.it.parentId ? x : { ...x, score: x.score + 0.5 }))
    .sort((a, b) => b.score - a.score || byName(a.it, b.it)).map((x) => x.it);
  const every = best((fits) => Math.min(...fits));
  return every.length || want.length < 2 ? every : best((fits) => fits.filter((f) => f > 1).length);
}

function read(items: Category[]): Names {
  const labels = new Map(items.map((i) => [i.id, i]));
  const shorts = new Map(items.filter((i) => !i.parentId).flatMap((root) =>
    [[root.id, root.label] as const, ...shortened(root.label, items.filter((i) => i.parentId === root.id))]));
  const times = new Map<string, number>();
  for (const s of shorts.values()) times.set(s.toLocaleLowerCase(), (times.get(s.toLocaleLowerCase()) ?? 0) + 1);
  const all = items.map((i): Named => {
    const parent = i.parentId ? labels.get(i.parentId) : undefined;
    const short = shorts.get(i.id) ?? i.label;
    const twin = (times.get(short.toLocaleLowerCase()) ?? 0) > 1;
    return { id: i.id, short, path: parent ? `${parent.label} / ${i.label}` : i.label, industry: parent?.label ?? i.label, parentId: parent?.id,
      apart: twin ? parent?.label ?? WHOLE : "", active: !i.retired && !parent?.retired, retired: i.retired };
  });
  const byId = new Map(all.map((n) => [n.id, n]));
  const open = all.filter((n) => n.active).sort(byName);
  let index: Known[] | undefined;
  return {
    get: (id) => byId.get(id),
    roots: open.filter((n) => !n.parentId),
    under: (id) => open.filter((n) => n.parentId === id),
    find: (typed) => search(index ??= open.flatMap((n) => { const item = labels.get(n.id); return item ? [knownOf(n, item)] : []; }), typed),
  };
}

/** Worked out once for each reading of the list. */
const kept = new WeakMap<Category[], Names>();
export function namesOf(items: Category[]): Names {
  const names = kept.get(items) ?? read(items);
  kept.set(items, names);
  return names;
}

/** Its name where there is no grey beside it (read out, a button's name): "Retail", or "Retail, FMCG" where another is called that too. */
export const spoken = (n: Named | undefined) => (n ? `${n.short}${n.apart && `, ${n.apart}`}` : "Removed category");
