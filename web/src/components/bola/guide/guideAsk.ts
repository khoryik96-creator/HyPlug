// What a question to Bola asks to be shown (1.266.0): "how do I blind a CV?"
// is a tutorial, "where is the audit log?" and "open the calendar" a place.
// Read here in the browser, so it costs no AI and works without one. Anything
// else (a record's name, advice, a question on people) is left to the chat.
import type { Permission } from "../../../api/client";
import { asksHowTo } from "../../../help/howToAsks";
import type { RecordKind, Step, Tour, WrittenTour } from "./guideTypes";
import { aroundTour, FILLER, isAt, placeAbout, placeNamed, places, placeTour, wayTo } from "./places";
import { TOURS } from "./tours";

const POLITE = /^(?:(?:hey|hi|ok|okay|eh)[,!:]?\s+)?(?:bola[,:!]?\s+)?(?:(?:please|pls|plz|tolong|can you|could you|would you|will you|kindly|teach me|tell me)[,]?\s+)*/i;
const OPEN = /^(?:open(?:\s+up)?|go\s+to|goto|take\s+me\s+to|bring\s+up|pull\s+up|jump\s+to|navigate\s+to|show\s+me|show|buka(?:kan)?|pergi\s+ke|tunjuk(?:kan)?)\s+/i;
const WHERE = /^(?:(?:show\s+me\s+)?where(?:'?s|\s+is|\s+are|\s+can\s+i\s+(?:find|see)|\s+do\s+i\s+(?:find|go\s+for|see))?|how\s+(?:do|can)\s+(?:i|we)\s+(?:open|get\s+to|go\s+to|find|navigate\s+to|reach)|how\s+to\s+(?:open|get\s+to|go\s+to|find|navigate(?:\s+to)?)|(?:kat|di)\s+mana)\s+/i;
const AROUND = /^(?:(?:show|walk|take)\s+me\s+(?:around|round)|(?:give\s+me\s+)?(?:a|the)?\s*(?:tour|look\s+around)|how\s+(?:do|can)\s+i\s+use\s+(?:hyplug|this(?:\s+(?:app|ats|system))?|the\s+(?:app|ats|system))|how\s+to\s+(?:use|navigate)(?:\s+(?:hyplug|this|the))?(?:\s+(?:app|ats|system))?|how\s+does\s+(?:hyplug|this|the\s+ats)\s+work)\b(?:\s+(?:hyplug|the\s+(?:app|ats|system)|please|of\s+(?:hyplug|the\s+ats|the\s+app)))*[.!?\s]*$/i;
// "How do I persuade a candidate…": advice about people, for the AI, not a button to press.
const ADVICE = /\b(?:approach|convince|persuade|negotiate|deal with|handle|explain to|respond to|motivate|close (?:a|the|this) (?:deal|candidate|client|sale)|build rapport|phrase|politely|professionally|nicely|say to|tell (?:him|her|them|the|a|my)|best way|improve|better)\b/i;

/** "How do I …" itself: its "do" is not something done. */
const OPENER = /\bhow\s+(?:do|does|can|could|should|would|to)\b(?:\s+(?:i|we|you)\b)?/gi;

const plain = (t: string) => ` ${t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
const has = (said: string, word: string) => said.includes(plain(word));

/** The tutorial a question asks for: every group of its words is there; the one with most of them, then the one of the page open now, then as listed. */
export function tourFor(question: string, permissions: readonly Permission[], hash = "", tours: readonly WrittenTour[] = TOURS): WrittenTour | null {
  if (ADVICE.test(question)) return null;
  const said = plain(question.replace(OPENER, " "));
  let best: { tour: WrittenTour; score: number } | null = null;
  for (const tour of tours) {
    if (tour.needs?.some((p) => !permissions.includes(p)) || tour.not?.some((w) => has(said, w))) continue;
    if (!tour.words.every((group) => group.some((w) => has(said, w)))) continue;
    const score = new Set(tour.words.flatMap((group) => group.filter((w) => has(said, w)))).size + tour.words.length + (isHere(tour, hash) ? 0.5 : 0);
    if (!best || score > best.score) best = { tour, score };
  }
  return best?.tour ?? null;
}

const SMALL = new Set(("one two some any many more another other others someone something somebody them they him her his their its that these those then now today tomorrow first last next quickly fast "
  + "easily properly manually again just only also thanks thank lah same time after before using button option feature way page screen untuk dengan yang ke pada ini itu "
  // Whom or what it is done to: which tutorial it is was told by them already.
  + "candidate candidates calon client clients company companies contact contacts job jobs cv cvs resume person people recruiter recruiters colleague colleagues teammate team sending sent back").split(" "));
/** Whether every telling word of the question is one the tutorial has too: in what it answers, its title or what it says. */
export function sureOf(question: string, tour: WrittenTour): boolean {
  const known = new Set(plain([tour.title, tour.on ?? "", ...tour.words.flat(), ...tour.steps.flatMap((s) => ["at" in s && s.at ? [s.at.name].flat() : [], s.say]).flat()].join(" ")).split(" "));
  const one = (w: string) => w.replace(/s$/, "");
  const all = new Set([...known].map(one));
  return plain(question).replace(FILLER, " ").split(" ").every((w) => !w || w.length < 2 || SMALL.has(w) || all.has(one(w)));
}

const LIST: Record<RecordKind, { href: string; page: RegExp; first: string; many: string }> = {
  candidate: { href: "#/candidates", page: /^#\/candidates\/cand_[0-9a-z]+$/, first: "#/candidates/cand_", many: "candidate" },
  job: { href: "#/jobs", page: /^#\/jobs\/jo_[0-9a-z]+$/, first: "#/jobs/jo_", many: "job" },
  company: { href: "#/companies", page: /^#\/companies\/comp_[0-9a-z]+$/, first: "#/companies/comp_", many: "company" },
  contact: { href: "#/contacts", page: /^#\/contacts\/cont_[0-9a-z]+$/, first: "#/contacts/cont_", many: "contact" },
};
/** Whether the page open is the one this tutorial happens on. */
const isHere = ({ on }: WrittenTour, hash: string) => Boolean(on && hash && (on.startsWith("#") ? isAt(on, hash) : onRecord(on as RecordKind, hash)));
/** Whether the page open is a record's own page of this kind. */
export const onRecord = (kind: RecordKind, hash: string) => LIST[kind].page.test(hash.split("?")[0] ?? "");

/** Whether the page open is this part of a record's ("#/candidates/cand_1/screening"). */
export const inPart = (part: string, hash: string) => (hash.split("?")[0] ?? "").endsWith(`/${part}`);

/** A written tutorial from where the person is: the way to its page first, and a record of theirs opened when it needs one. */
export function fromHere(tour: WrittenTour, hash: string, permissions: readonly Permission[]): Tour {
  const { id, title, on } = tour;
  const to = (href: string) => {
    const place = places(permissions).find((p) => !p.heading && p.href === href);
    return place && !isAt(href, hash) ? wayTo(place, hash, permissions) : [];
  };
  const steps = tour.steps.flatMap((s) => ("way" in s ? to(s.way).map((w, i, all) => (i === all.length - 1 ? { ...w, say: s.say } : w)) : [s]));
  if (!on) return { id, title, steps };
  if (on.startsWith("#")) return { id, title, steps: [...to(on), ...steps] };
  const kind = on as RecordKind;
  if (onRecord(kind, hash) || steps.some((s) => s.into && inPart(s.into, hash))) return { id, title, steps };
  const pick: Step = { at: { role: "record", name: LIST[kind].first }, pick: kind,
    say: `Open the ${LIST[kind].many} you want, and I'll carry on from there. Or press Open this one.`,
    missing: `There is no ${LIST[kind].many} here yet. Add one first, then ask me again.` };
  return { id, title, steps: [...to(LIST[kind].href), pick, ...steps] };
}

/** "My profile" is the person's own, never a candidate's. */
const MINE = /\bmy\s+(?:own\s+)?(?:profile|details?|info(?:rmation)?|account)\b/i;
/** "How do I edit?", and no word of what: the record open now, else a candidate. */
const JUST_EDIT = /^(?:how\s+(?:to|do\s+(?:i|we|you)|can\s+(?:i|we)|does\s+one)|macam\s+mana\s+(?:nak|hendak)|cara)\s+(?:(?:do|make)\s+)?(?:an?\s+|the\s+|some\s+)?(?:edits?|editing|changes?|updates?|correct|tukar)(?:\s+(?:it|this|that|these|things?|something|anything|stuff|details?|the|info(?:rmation)?|a|record|page|profile|here|in|on|hyplug))*$/i;
function editHere(hash: string, permissions: readonly Permission[]): WrittenTour | null {
  const kind = (Object.keys(LIST) as RecordKind[]).find((k) => onRecord(k, hash)) ?? "candidate";
  return TOURS.find((t) => t.id === `edit-${kind}` && !t.needs?.some((p) => !permissions.includes(p))) ?? null;
}

/** What Bola should show for these words, or null: they ask for something else. */
export function showAsk(text: string, hash: string, permissions: readonly Permission[]): Tour | null {
  if (text.length > 200 || /\n/.test(text.trim())) return null;
  const q = text.trim().replace(/[’‘`´]/g, "'").replace(/[.!?\s]+$/, "").replace(POLITE, "");
  if (!q) return null;
  if (AROUND.test(q)) return aroundTour(permissions);
  for (const asks of [WHERE, OPEN]) {
    if (!asks.test(q)) continue;
    const place = placeNamed(q.replace(asks, ""), permissions);
    if (!place) continue;
    const tour = placeTour(place, hash, permissions);
    if (asks === WHERE || place.heading) return tour;
    return { ...tour, quick: true, steps: tour.steps.length > 1 ? tour.steps.slice(0, -1) : tour.steps }; // opened, not explained
  }
  const shown = /^(?:show|teach|guide|walk)\s+me\s+(?:how|through)\b/i.test(q);
  if (!shown && asksHowTo(text) !== "strong") return null;
  const tour = JUST_EDIT.test(q) ? editHere(hash, permissions) : MINE.test(q) ? null : tourFor(q, permissions, hash);
  if (tour) return { ...fromHere(tour, hash, permissions), ...(JUST_EDIT.test(q) || sureOf(q, tour) ? {} : { unsure: true as const }) };
  const place = ADVICE.test(q) ? null : MINE.test(q) ? placeNamed("your account", permissions) : placeAbout(q, permissions);
  return place ? placeTour(place, hash, permissions) : null;
}

/** The way to a page by its address (a Help topic's link), for "Show me where" under an answer; null when it is not one to show. */
export function showPlace(href: string, hash: string, permissions: readonly Permission[]): Tour | null {
  const place = places(permissions).find((p) => p.href === href);
  return place ? placeTour(place, hash, permissions) : null;
}
