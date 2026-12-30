// A client's benefits in short (1.300.0): one line for each, for Bola's card,
// the companion and the voice. HyPlug makes it, not the AI, so nothing in it
// is made up: a line holds what is saved, days and amounts first, and says how
// much more there is. Pure: unit tested.
import type { Benefit, Step } from "../benefitRows";
import { type Fact, factsOf, figuresIn } from "../facts";
import { compared, sameTogether } from "../GradeValues";

/** One line. left: how many things saved of it are not in the text; more: these, or a part of one that is. */
export type Gist = { key: string; label: string; text: string; left: number; more: boolean };

/** One thing that is saved, whole and in short (null: it cannot be shortened); bare: only named, one of several; range: from one grade to another; more: not all of it is in `whole`. */
type Thing = { whole: string; short: string | null; bare?: boolean; range?: boolean; more?: boolean };

/** The most a line holds: with its name, two lines of the chat. */
const ROOM = 84;
/** The most a thing says beside others that has no amount to end after. */
const PART = 56;
/** How many things without room are passed over for a shorter one further on. */
const PASSED = 1;

/** Where a text may end: at the end of a clause, never inside a number ("1,200"). */
const CLAUSE = /[,;.]\s|[，；。]|\s[–—-]\s|\s\(/g;
/** An amount with a name also before what it depends on: "Sick leave 14 days a year" of "14 days a year with a certificate". */
const DEPENDS = /[,;.]\s|[，；。]|\s[–—-]\s|\s\(|\s(?=(?:after|based|before|depending|during|except|excluding|for(?!\s(?:each|every)\s)|if|including|inclusive|once|subject|unless|until|upon|when|where|while|with|without)\s)/g;
const FIGURE_FIRST = /^(?:[A-Z]{2,3}\s?|[$€£¥₹])?\d/;
/** Words a text cannot end with. */
const HANGING = /\s+(?:an?|and|as|at|by|every|for|from|in|into|of|on|or|per|the|to|up|with|within)$/i;

function tidy(s: string): string {
  const out = s.replace(/[\s,;:.(–—，；。-]+$/, "").replace(/[\uD800-\uDBFF]$/, "");
  return HANGING.test(out) ? tidy(out.replace(HANGING, "")) : out;
}
/** Not ending inside a bracket. */
function closed(s: string): string {
  const open = s.lastIndexOf("(");
  return open > 0 && !s.includes(")", open) ? tidy(s.slice(0, open)) : s;
}

/** A text up to the last clause that fits; null when it has none. Not before a bracket that says whose it is, as one before it did ("2 months (Executive), 3 months (Manager)"). */
function clauses(text: string, most: number, least: number): string | null {
  if (text.length <= most) return text;
  const ends = [...text.matchAll(CLAUSE)].filter((m) => m.index <= most && m.index >= least && !(m[0].endsWith("(") && text.slice(0, m.index).includes(")")));
  const end = ends.at(-1)?.index;
  return end === undefined ? null : closed(tidy(text.slice(0, end)));
}

/** A text that is too long, up to the last clause that fits; else up to a word, and marked. */
function cut(text: string, most: number): string {
  const word = text.lastIndexOf(" ", most);
  return clauses(text, most, most / 2) ?? `${closed(tidy(text.slice(0, word > 0 ? word : most)))}…`;
}

/** Its beginning with its first amount: "RM 150 a visit" of "RM 150 a visit, up to RM 3,000 a year"; without one, its first clauses. */
function brief(text: string): string | null {
  let after = 0;
  const parts = figuresIn(text), at = parts.findIndex((p) => p.figure);
  if (at < 0) return clauses(text, PART, PART / 4);
  for (const p of parts.slice(0, at + 1)) after += p.text.length;
  const end = [...text.matchAll(DEPENDS)].map((m) => m.index).find((i) => i >= after);
  return end === undefined ? text : closed(tidy(text.slice(0, end)));
}

/** A name without what a long bracket adds to it: "Optical" of "Optical (frames and lenses)", but "EPF (employer)". */
const shortName = (name: string | null) => (name ? name.replace(/\s*\([^()]{13,}\)/g, "").trim() || name : null);
/** "Outpatient RM 1,500 a year", "Eligibility: confirmed staff"; not the name of the line itself again. */
function named(name: string | null, text: string, label: string): string {
  if (!name || name.toLowerCase() === label.toLowerCase()) return text;
  return FIGURE_FIRST.test(text) ? `${name} ${text}` : `${name}: ${text}`;
}

function thing(f: Fact, label: string): Thing {
  const short = f.name ? brief(f.text) : clauses(f.text, PART, PART / 4);
  return { whole: named(f.name, f.text, label), short: short && named(shortName(f.name), short, label) };
}

/** What a text says, one by one: more of the one before goes with it, and what is only named stands alone. */
function thingsOf(text: string | null | undefined, label: string): Thing[] {
  const facts: (Fact & { bare?: boolean })[] = [];
  for (const f of factsOf(text)) {
    const last = facts.at(-1), names = f.name ? [] : f.text.split(" · ");
    if (f.goesOn && last) last.text += `, ${f.text}`;
    else if (names.length > 1) facts.push(...names.map((t) => ({ name: null, text: t, bare: true })));
    else facts.push({ ...f });
  }
  return facts.map((f) => ({ ...thing({ ...f, text: f.text.replace(/\s*[.;]$/, "") }, label), bare: f.bare })).filter((t) => t.whole);
}

/** Between two figures that are already a range: "0-3 months". */
const TO = /^\s?(?:[–-]|to)\s?$/;
/** Texts that differ in one figure alone, from the lowest to the highest: "16–25 days". */
export function rangeOf(texts: readonly string[]): string | null {
  const split = texts.map((t) => t.split(/(\d[\d,]*(?:\.\d+)?)/)); // every second one a figure
  const [first = []] = split, differ = first.flatMap((_, i) => (split.some((s) => s[i] !== first[i]) ? [i] : []));
  const [at] = differ;
  if (split.some((s) => s.length !== first.length) || differ.length > 1 || (at !== undefined && at % 2 === 0)) return null;
  if (at === undefined) return texts[0] ?? null;
  if ((at > 1 && TO.test(first[at - 1] ?? "")) || (at < first.length - 2 && TO.test(first[at + 1] ?? ""))) return null;
  const value = (s: string) => Number(s.replaceAll(",", ""));
  const figures = split.map((s) => s[at] ?? "").sort((a, b) => value(a) - value(b));
  return [...first.slice(0, at), `${figures[0] ?? ""}–${figures.at(-1) ?? ""}`, ...first.slice(at + 1)].join("");
}

/** What several grades get of one thing: the same, from the lowest to the highest, or one after the other. */
const together = (texts: string[]) => (new Set(texts).size === 1 ? texts[0] ?? "" : rangeOf(texts) ?? texts.join(" / "));
/** And in short; what is not an amount only where it still tells them apart. */
function togetherInShort(texts: string[]): string | null {
  const short = texts.map(brief), told = short.filter((s) => s !== null);
  if (told.length < texts.length || (new Set(told).size === 1 && new Set(texts).size > 1 && !/\d/.test(told[0] ?? ""))) return null;
  return together(told);
}

/** What the grades get: one thing after the other where they are of the same things, else one grade after the other. */
function ofGrades(byGrade: { grade: string; value: string }[], grades: readonly string[], label: string): Thing[] {
  const same = sameTogether(byGrade), rows = same.length > 1 ? compared(same) : null;
  const all = grades.every((g) => byGrade.some((v) => v.grade === g));
  if (rows) {
    return rows.map((r) => {
      const cells = r.cells.map((c) => c.join(", ").replace(/\s*[.;]$/, "")), have = cells.filter(Boolean);
      const who = all && have.length === cells.length ? "" : ` for ${same.filter((_, i) => cells[i]).map((v) => v.grades).join(", ")}`;
      const short = togetherInShort(have);
      return { whole: `${named(r.name, together(have), label)}${who}`, short: short && `${named(shortName(r.name), short, label)}${who}`, range: new Set(have).size > 1 };
    });
  }
  const [one] = same;
  if (one && same.length === 1 && all) return thingsOf(one.value, label);
  const firsts = same.map((v) => ({ grades: v.grades, things: thingsOf(v.value, label) })).filter((v) => v.things.length > 0);
  const said = (g: string, text: string) => (FIGURE_FIRST.test(text) ? `${g} ${text}` : `${g}: ${text}`);
  const each = firsts.map(({ grades: g, things: [t, ...rest] }) => {
    const short = brief(t?.whole ?? "");
    return { whole: said(g, t?.whole ?? ""), short: short && said(g, short), more: rest.length > 0 };
  });
  const range = rangeOf(firsts.map((f) => brief(f.things[0]?.whole ?? "") ?? ""));
  return range && all && length(each.map((e) => e.short ?? e.whole)) > ROOM ? [{ whole: range, short: range, range: true, more: true }] : each;
}

const SEP = " · ";
const length = (texts: string[]) => texts.join(SEP).length;
/** What it begins with, then what says how much or when, then the rest. */
function mostTelling(things: Thing[]): Thing[] {
  const rank = (t: Thing, i: number) => (i === 0 && !t.bare ? 0 : figuresIn(t.whole).some((p) => p.figure) ? 1 : 2);
  return things.map((t, i) => ({ t, rank: rank(t, i) })).sort((a, b) => a.rank - b.rank).map((x) => x.t);
}

/** The line of a benefit; grades: all that the client has. */
export function gistOf(b: Benefit, grades: readonly string[] = []): Gist {
  const value = b.byGrade?.length ? ofGrades(b.byGrade, grades, b.label) : thingsOf(b.value, b.label);
  const remarks = thingsOf(b.remarks, b.label), all = [...value, ...remarks];
  const shown = new Map<Thing, string>();
  if (length(all.map((t) => t.whole)) <= ROOM) for (const t of all) shown.set(t, t.whole);
  else {
    let left = ROOM, passed = 0;
    for (const t of [...mostTelling(value), ...mostTelling(remarks)]) {
      const first = shown.size === 0, text = all.length > 1 && t.short && t.short.length <= ROOM ? t.short : first ? cut(t.whole, ROOM) : null;
      if (text === null || (!first && text.length > left)) {
        if (++passed > PASSED) break;
        continue;
      }
      shown.set(t, text);
      left -= text.length + SEP.length;
    }
  }
  const inOrder = all.filter((t) => shown.has(t)), lastRange = inOrder.findLast((t) => t.range);
  const text = inOrder.map((t) => `${shown.get(t) ?? ""}${t === lastRange ? ", by grade" : ""}`).join(SEP);
  const left = all.length - inOrder.length;
  return { key: b.key, label: b.label, text, left, more: left > 0 || inOrder.some((t) => t.more === true || shown.get(t) !== t.whole) };
}

const small = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** The steps before an offer that the client takes, on one line; what it does not ask for only where that is all that is known. */
export function stepsGist(steps: readonly Step[]): Gist | null {
  const known = steps.filter((s) => s.applies !== null || s.remarks);
  if (known.length === 0) return null;
  const taken = known.filter((s) => s.applies), not = known.filter((s) => s.applies === false);
  const text = taken.length > 0 ? taken.map((s) => s.label) : not.length > 0 ? not.map((s) => `no ${small(s.label)}`) : known.map((s) => `${s.label}: not known`);
  return { key: "steps", label: "Before an offer", text: text.join(SEP), left: 0, more: text.length < known.length || known.some((s) => s.remarks) };
}

/** How a line ends that does not hold all: "+4 more", or only marked. */
export const gistEnd = (g: Gist): string => (g.left > 0 ? `${SEP}+${String(g.left)} more` : g.more && !g.text.endsWith("…") ? "…" : "");

/** All that is saved of a client's benefits, a line for each, and one for the steps before an offer. */
export const gistsOf = (benefits: readonly Benefit[], steps: readonly Step[], grades: readonly string[]): Gist[] =>
  [...benefits.map((b) => gistOf(b, grades)), stepsGist(steps)].filter((g) => g !== null).filter((g) => g.text);
