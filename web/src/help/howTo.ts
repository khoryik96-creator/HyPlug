// The Help that goes with a how-to question to Bola or Owl (1.242.0): the
// topics that match it best (at most 3, 2 parts each, about 4,500 characters),
// searched over every topic, those this user's role cannot use too, each part
// with what it needs, so HyPlug can say "your role may not" (the server
// decides from the role, not this browser). Links are not sent. Pure.
import type { Schemas } from "../api/client";
import { hit, type HelpTopic, stopWords, wordsOf } from "./help";
import { asksHowTo } from "./howToAsks";
import { HELP_TOPICS } from "./topics";

type Sent = Schemas["AssistantHowToTopic"];

const MAX_TOPICS = 3;
const MAX_PARTS = 2;
const BUDGET = 4500; // characters of headings and points
const MAX_POINT = 600;
const MAX_POINTS = 8;

const MORE_STOP = new Set(("hyplug app system ats crm way there possible able please this that these those mean means "
  + "he she him her his hers they them their theirs its our us someone anyone "
  + "beside next near thing called stand set up why t s hey hi ok okay tell know show shows work works would should will we you "
  + "mana nak camne camana bagaimana macam saya boleh untuk di kat ke").split(" "));

// The words people use, and one Help uses for each.
const SYNONYMS: Record<string, string[]> = {
  resume: ["cv"], resumes: ["cv"], signoff: ["signature"], excel: ["export"], csv: ["export"], spreadsheet: ["export"],
  download: ["export"], kpi: ["target"], kpis: ["target"], dedupe: ["merge"], duplicate: ["duplicates", "merge"],
  teammate: ["team"], teammates: ["team"], colleague: ["team"], colleagues: ["team"], user: ["team"], users: ["team"],
  "2fa": ["two", "step"], mfa: ["two", "step"], otp: ["two", "step"], wa: ["whatsapp"],
  icon: ["orb", "icon"], indicator: ["icon", "badge"], dot: ["icon", "dot"], orb: ["orb", "icon"], ball: ["ball", "orb"],
  bubble: ["icon", "ball"], badge: ["badge"], marker: ["icon", "badge"], handle: ["handle", "icon"], grip: ["handle", "icon"],
  band: ["band"], stripe: ["band"], colour: ["colours", "band"], color: ["colours", "band"],
};
const APP_NAMES = new Set(["bola", "owl"]);

type Scored = { topic: HelpTopic; score: number; inAbout: boolean; found: number };

/** How well one word (or any of its synonyms, a little less) matches some words. */
const matches = (token: string, words: string[]) =>
  Math.max(hit(token, words) * 2, ...(SYNONYMS[token] ?? []).map((s) => hit(s, words)));

/** A topic's words: its title, what it is about (summary and search words) and its text. */
const textOf = (topic: HelpTopic) => ({
  title: wordsOf(topic.title),
  about: wordsOf(`${topic.summary} ${topic.words}`),
  body: wordsOf(topic.sections.flatMap((s) => [s.heading, ...s.points]).join(" ")),
});

/** The topics with the words (every one, or any), best first: a word few topics have counts for more than one most have. */
function score(topics: readonly HelpTopic[], tokens: string[], every: boolean): Scored[] {
  const texts = topics.map(textOf);
  const rare = new Map(tokens.map((t) => {
    const holding = texts.filter((x) => matches(t, [...x.title, ...x.about, ...x.body]) > 0).length;
    return [t, Math.log(1 + topics.length / Math.max(1, holding))];
  }));
  return topics.flatMap((topic, i) => {
    const { title, about, body } = texts[i] ?? textOf(topic);
    let total = 0;
    let inAbout = false;
    let found = 0;
    for (const t of tokens) {
      const [a, b, c] = [matches(t, title), matches(t, about), matches(t, body)];
      if (!a && !b && !c) { if (every) return []; continue; }
      found++;
      inAbout ||= a > 0 || b > 0;
      total += (a * 6 + b * 3 + c) * (rare.get(t) ?? 1);
    }
    return found > 0 ? [{ topic, score: total, inAbout, found }] : [];
  }).sort((x, y) => y.score - x.score);
}

/** The Help topics that match a how-to question, best first, in the contract's shape; undefined when it does not ask or nothing matches. */
export function howToFor(question: string, topics: readonly HelpTopic[] = HELP_TOPICS): Sent[] | undefined {
  const strength = asksHowTo(question);
  if (!strength) return undefined;
  let tokens = [...new Set(wordsOf(question).filter((t) => !stopWords.has(t) && !MORE_STOP.has(t)))];
  if (tokens.length === 0) return undefined;
  let found = score(topics, tokens, true);
  if (found.length === 0) { // names (Dana, Northwind) and the app's own name are not in the Help: search the rest
    const vocabulary = new Set(topics.flatMap((t) => wordsOf([t.title, t.summary, t.words, ...t.sections.flatMap((s) => [s.heading, ...s.points])].join(" "))));
    const known = tokens.filter((t) => [t, ...(SYNONYMS[t] ?? [])].some((w) => vocabulary.has(w)));
    const rest = known.filter((t) => !APP_NAMES.has(t));
    tokens = rest.length > 0 ? rest : known;
    found = tokens.length >= 2 || (tokens.length === 1 && known.length !== tokens.length) ? score(topics, tokens, true) : [];
    // One stray word ("the new Bola indicator on the profile") is not in the right topic: most of the words, the rare ones counting most.
    if (found.length === 0 && tokens.length >= 3) found = score(topics, tokens, false).filter((f) => f.found >= Math.ceil(tokens.length * 0.6));
  }
  const best = found[0];
  if (!best || (strength === "weak" && !best.inAbout)) return undefined;
  const kept = found.filter((f) => f.score * 2 >= best.score).slice(0, MAX_TOPICS);
  let used = 0;
  const out: Sent[] = [];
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
    const parts: Sent["parts"] = [];
    for (const { s } of (hits.length > 0 ? hits : ranked).slice(0, MAX_PARTS)) {
      const points = s.points.slice(0, MAX_POINTS).map((p) => p.slice(0, MAX_POINT));
      const size = s.heading.length + points.join("").length;
      if (used + size > BUDGET && !(ti === 0 && parts.length === 0)) continue;
      used += size;
      parts.push({ heading: s.heading.slice(0, 80), points, ...(s.needs?.length ? { needs: [...s.needs] } : {}) });
    }
    if (parts.length > 0) out.push({ id: topic.id, title: topic.title.slice(0, 80), ...(topic.needs?.length ? { needs: [...topic.needs] } : {}), parts });
  });
  return out.length > 0 ? out : undefined;
}
