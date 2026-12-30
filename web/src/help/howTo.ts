// The Help that goes with a how-to question to Bola or Owl (1.242.0): the
// topics that match it best (at most 3, 2 parts each, about 4,500 characters),
// searched over every topic, those this user's role cannot use too. Only their
// ids and part numbers are sent: HyPlug reads their words and what each part
// needs from its own copy of the Help (helpCatalog.ts) and decides from the
// role, not this browser. Pure.
import type { Schemas } from "../api/client";
import { hit, type HelpTopic, stopWords, wordsOf } from "./help";
import { asksHowTo } from "./howToAsks";
import { HELP_TOPICS } from "./topics";

type Sent = Schemas["AssistantHowToTopic"];

/** A topic that matches, and the places of its parts that do, best first. */
export interface HowToMatch { topic: HelpTopic; parts: number[] }

const MAX_TOPICS = 3;
const MAX_PARTS = 2;
const BUDGET = 4500; // characters of headings and points

const MORE_STOP = new Set(("hyplug app system ats crm way there possible able please this that these those mean means "
  + "he she him her his hers they them their theirs its our us someone anyone at "
  + "beside next near thing called stand set up why t s hey hi ok okay tell know show shows work works would should will we you "
  + "mana nak camne camana bagaimana bagaimanakah macam saya boleh bolehkah untuk di kat ke cara kata ni tu ini itu yang dalam dengan ada tak").split(" "));

// The words people use, and the ones Help uses for each.
const SYNONYMS: Record<string, string[]> = {
  resume: ["cv"], resumes: ["cv"], signoff: ["signature"], excel: ["export"], csv: ["export"], spreadsheet: ["export"],
  download: ["export"], kpi: ["target"], kpis: ["target"], dedupe: ["merge"], duplicate: ["duplicates", "merge"],
  teammate: ["team"], teammates: ["team"], colleague: ["team"], colleagues: ["team"], user: ["team"], users: ["team"],
  "2fa": ["two", "step"], mfa: ["two", "step"], otp: ["two", "step"], wa: ["whatsapp"],
  icon: ["orb", "icon"], indicator: ["icon", "badge"], dot: ["icon", "dot"], orb: ["orb", "icon"], ball: ["ball", "orb"],
  bubble: ["icon", "ball"], badge: ["badge"], marker: ["icon", "badge"], handle: ["handle", "icon"], grip: ["handle", "icon"],
  band: ["band"], stripe: ["band"], colour: ["colours", "band"], color: ["colours", "band"],
  create: ["add"], new: ["add"], make: ["add"], post: ["add"], open: ["add"],
  opening: ["job"], openings: ["job"], vacancy: ["job"], find: ["search"], respond: ["reply"],
  turn: ["switch"], disable: ["switch", "off"], enable: ["switch"], hide: ["switch", "off"],
  // Malay
  calon: ["candidate"], tambah: ["add"], tukar: ["change"], padam: ["delete"], eksport: ["export"], laporan: ["reports"],
  laluan: ["password"], jemput: ["invite"], gabung: ["merge"], pendua: ["duplicates"], tandatangan: ["signature"],
  tetapan: ["settings"], kerja: ["job"], jawatan: ["job"], tengok: ["see"], lihat: ["see"], rakan: ["team"], sepasukan: ["team"],
  syarikat: ["company"], emel: ["email"], nota: ["note"], balas: ["reply"], jawab: ["reply"],
};
const APP_NAMES = new Set(["bola", "owl"]);
// Words most of the Help has: alone, they say nothing of what is asked ("what does the Finance Manager role do?").
const GENERIC = new Set(("role roles manager managers job jobs candidate candidates company companies client clients "
  + "contact contacts page pages list lists see person people record records").split(" "));
const generic = (t: string) => GENERIC.has(t) || (SYNONYMS[t] ?? []).some((s) => GENERIC.has(s));

/** How well one word (or any of its synonyms, a little less) matches some words. */
const matches = (token: string, words: string[]) =>
  Math.max(hit(token, words) * 2, ...(SYNONYMS[token] ?? []).map((s) => hit(s, words)));

/** A topic's words: its title, what it is about (summary and search words), its parts' headings and its text. */
const textOf = (topic: HelpTopic) => ({
  title: wordsOf(topic.title),
  about: wordsOf(`${topic.summary} ${topic.words}`),
  headings: wordsOf(topic.sections.map((s) => s.heading).join(" ")),
  body: wordsOf(topic.sections.flatMap((s) => s.points).join(" ")),
});

type Scored = { topic: HelpTopic; score: number; inAbout: boolean; found: string[] };

// Doing words: "how do I create a report?" asks about reports. Each counts
// when the topic has it, but a topic without it is not left out for that.
const VERBS = new Set(["add", "create", "make", "new", "post", "open", "find", "tambah"]);

/**
 * The topics with the words, best first: every one ("all"; a doing word only
 * adds, unless the question has nothing else) or most ("some"). A word few
 * topics have counts for more than one most have.
 */
function score(topics: readonly HelpTopic[], tokens: string[], mode: "all" | "some"): Scored[] {
  const texts = topics.map(textOf);
  const rare = new Map(tokens.map((t) => {
    const holding = texts.filter((x) => matches(t, [...x.title, ...x.about, ...x.headings, ...x.body]) > 0).length;
    return [t, Math.log(1 + topics.length / Math.max(1, holding))];
  }));
  const optional = tokens.some((t) => !VERBS.has(t)) ? VERBS : new Set<string>();
  return topics.flatMap((topic, i) => {
    const { title, about, headings, body } = texts[i] ?? textOf(topic);
    let total = 0;
    let inAbout = false;
    const found: string[] = [];
    for (const t of tokens) {
      const [a, b, h, c] = [matches(t, title), matches(t, about), matches(t, headings), matches(t, body)];
      if (!(a || b || h || c)) { if (mode === "all" && !optional.has(t)) return []; continue; }
      found.push(t);
      inAbout ||= a > 0 || b > 0;
      total += (a * 6 + b * 3 + h * 3 + c) * (rare.get(t) ?? 1);
    }
    // Only words most of the Help has, when the question has others: not this.
    if (found.length === 0 || (found.every(generic) && !tokens.every(generic))) return [];
    return [{ topic, score: total, inAbout, found }];
  }).sort((x, y) => y.score - x.score);
}

/** Every word, anywhere (a doing word only adds); those in titles, summaries and headings count most. */
const everyWord = (topics: readonly HelpTopic[], tokens: string[]) => score(topics, tokens, "all");

// A record named by its title, "for the Finance Manager job": what it is about, not what to do in HyPlug.
const RECORD_TITLE = /\bfor\s+(?:the|this|that|a|an|our|my|their)\s+(?:[\w'&.-]+\s+){0,6}?(?:job|role|position|vacancy|opening)s?\b/gi;

/** The Help topics (and parts) that match a how-to question, best first; empty when it does not ask or nothing matches. */
export function howToMatches(question: string, topics: readonly HelpTopic[] = HELP_TOPICS): HowToMatch[] {
  const strength = asksHowTo(question);
  if (!strength) return [];
  const asked = [...new Set(wordsOf(question.replace(RECORD_TITLE, " ")).filter((t) => !stopWords.has(t) && !MORE_STOP.has(t)))];
  if (asked.length === 0) return [];
  let tokens = asked;
  let found = everyWord(topics, tokens);
  if (found.length === 0) { // names (Dana, Northwind) and the app's own name are not in the Help: search the rest
    const vocabulary = new Set(topics.flatMap((t) => wordsOf([t.title, t.summary, t.words, ...t.sections.flatMap((s) => [s.heading, ...s.points])].join(" "))));
    const known = tokens.filter((t) => [t, ...(SYNONYMS[t] ?? [])].some((w) => vocabulary.has(w)));
    const rest = known.filter((t) => !APP_NAMES.has(t));
    tokens = rest.length > 0 ? rest : known;
    // Only words most of the Help has, the rest unknown ("where's the Finance Manager job at?"): not about using HyPlug.
    if (tokens.length === 0 || (tokens.every(generic) && !asked.every(generic))) return [];
    found = everyWord(topics, tokens);
    // One stray word ("the new Bola indicator on the profile") is not in the right topic: most of the words, the rare ones counting most.
    if (found.length === 0 && tokens.length >= 3) found = score(topics, tokens, "some").filter((f) => f.found.length >= Math.ceil(tokens.length * 0.6));
  }
  const best = found[0];
  if (!best || (strength === "weak" && !best.inAbout)) return [];
  const kept = found.filter((f) => f.score * 2 >= best.score).slice(0, MAX_TOPICS);
  let used = 0;
  const out: HowToMatch[] = [];
  kept.forEach(({ topic }, ti) => {
    const ranked = topic.sections.map((s, i) => {
      const heading = wordsOf(s.heading);
      const points = wordsOf(s.points.join(" "));
      const inHeading = tokens.filter((t) => matches(t, heading) > 0).length;
      const inPoints = tokens.filter((t) => matches(t, points) > 0).length;
      const distinct = tokens.filter((t) => matches(t, heading) > 0 || matches(t, points) > 0).length;
      return { s, i, distinct, n: inHeading * 2 + inPoints };
    });
    // The part with the most of the words first, then those in its heading.
    const hits = ranked.filter((r) => r.n > 0).sort((a, b) => b.distinct - a.distinct || b.n - a.n || a.i - b.i);
    const parts: number[] = [];
    for (const { s, i } of (hits.length > 0 ? hits : ranked).slice(0, MAX_PARTS)) {
      const size = s.heading.length + s.points.join("").length;
      if (used + size > BUDGET && !(ti === 0 && parts.length === 0)) continue;
      used += size;
      parts.push(i);
    }
    if (parts.length > 0) out.push({ topic, parts });
  });
  return out;
}

/** What is sent with the question: the matching topics' ids and part numbers; undefined when none. */
export function howToFor(question: string, topics: readonly HelpTopic[] = HELP_TOPICS): Sent[] | undefined {
  const found = howToMatches(question, topics);
  return found.length > 0 ? found.map(({ topic, parts }) => ({ id: topic.id, parts })) : undefined;
}
