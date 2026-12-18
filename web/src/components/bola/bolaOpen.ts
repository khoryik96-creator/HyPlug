// Bola opens records (1.219.0): "open Dana Lim", "go to Northwind", "buka the
// Senior Auditor job". The words are read here, in the browser, and searched
// with /find's search (HyPlug's own records, the kinds the person may read);
// no AI is asked. One clear match is opened, several are listed to choose
// from; nothing found leaves the words to the AI as a question.
import type { OwlFound } from "../owl/owlAsks";

export type OpenKind = "Candidates" | "Jobs" | "Companies" | "Contacts";
/** What to open: the words to search, of a kind when named; soft: "show me …", acted on only when one match is clear. */
export type OpenAsk = { q: string; kind?: OpenKind; soft: boolean };
export type OpenHit = OwlFound["hits"][number] & { label: string };
/** go: the one to open; choices: those to choose from (none: nothing found). */
export type OpenPick = { go?: OpenHit; choices: OpenHit[] };

const POLITE = /^(?:(?:hey|hi|ok|okay)\s+)?(?:bola[,:]?\s+)?(?:(?:please|pls|plz|tolong|can you|could you|would you|will you|kindly)[,]?\s+)*/i;
const STRONG = /^(?:open(?:\s+up)?|go\s+to|goto|take\s+me\s+to|bring\s+up|pull\s+up|jump\s+to|navigate\s+to|buka|pergi\s+ke)\s+/i;
const SOFT = /^(?:show\s+me|show|tunjuk(?:kan)?)\s+/i;
const KINDS: [RegExp, OpenKind][] = [
  [/\b(?:candidate|candidates|calon)\b/i, "Candidates"],
  [/\b(?:job|jobs|role|vacancy|position|kerja|jawatan)\b/i, "Jobs"],
  [/\b(?:company|companies|client|clients|syarikat|pelanggan)\b/i, "Companies"],
  [/\b(?:contact|contacts|hiring manager)\b/i, "Contacts"],
];
const FILLER = /\b(?:the|a|an|my|our|record|records|profile|profiles|page|details|file|card|for me|please|pls|now)\b/gi;
const MAX_WORDS = 8;
// "open jobs at Northwind", "show me how many …": a question about records, not one record to open.
const NOT_A_NAME = /^(?:at|for|from|in|of|with|by|on|how|what|who|which|where|when|why|all|every|any|open|latest|recent|these|those|me|us)\b/i;

/** The record asked to be opened, or null when the words do not ask to open one. */
export function openAsk(text: string): OpenAsk | null {
  let rest = text.trim().replace(/[.!?]+$/, "").replace(POLITE, "");
  const strong = STRONG.exec(rest);
  const soft = strong ? null : SOFT.exec(rest);
  if (!strong && !soft) return null;
  rest = rest.slice((strong ?? soft)?.[0].length ?? 0);
  let kind: OpenKind | undefined;
  for (const [words, k] of KINDS) {
    if (words.test(rest)) { kind = k; rest = rest.replace(words, " "); break; }
  }
  const q = rest.replace(/['’]s\b/g, "").replace(FILLER, " ").replace(/[,:;"“”]/g, " ").replace(/\s+/g, " ").trim();
  if (!q || q.split(" ").length > MAX_WORDS || NOT_A_NAME.test(q)) return null;
  return { q, ...(kind ? { kind } : {}), soft: !strong };
}

const same = (a: string, b: string) => a.toLowerCase().replace(/\s+/g, " ").trim() === b.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Which record to open: the one found by its whole name (or the only one
 * found); never a name only alike (a typo's), which is a choice. A kind
 * named keeps to it. HyPlug's own candidates come before JobAdder's archive.
 * A soft ask ("show me …") opens only a record found by its whole name.
 */
export function pickOpen(groups: OwlFound[], ask: OpenAsk): OpenPick {
  const wanted = groups.filter((g) => !ask.kind || g.label === ask.kind || (ask.kind === "Candidates" && g.label === "From JobAdder"));
  const all: OpenHit[] = wanted.flatMap((g) => g.hits.map((h) => ({ ...h, label: g.label })));
  const sure = all.filter((h) => !h.alike);
  const own = sure.filter((h) => h.label !== "From JobAdder");
  for (const pool of [own, sure]) {
    const named = pool.filter((h) => same(h.name, ask.q));
    if (named.length === 1) return { go: named[0], choices: [] };
    if (named.length > 1) return { choices: named };
  }
  if (ask.soft) return { choices: [] };
  if (sure.length === 1) return { go: sure[0], choices: [] };
  return { choices: all.slice(0, 8) };
}
