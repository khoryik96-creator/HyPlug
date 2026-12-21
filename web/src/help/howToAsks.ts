// Whether a question to Bola or Owl asks how to use HyPlug (1.242.0): "how do
// I add my email signature?", "can I export my candidates?", "what is the Bola
// icon beside the name?". Only then do Help topics go with it (howTo.ts), so a
// question about a record ("what is Dana Lim's notice period?"), a search or a
// pasted job description costs nothing more. Pure: unit tested.

/** Strong: plainly about using HyPlug. Weak: "what does X do?", which may be a person's job too. */
export type HowToStrength = "strong" | "weak";

const LEAD = /^(?:(?:hey|hi|ok(?:ay)?)\s+bola\b[\s,!.:-]*|bola\s*[,:!-]\s*|please\s+|can\s+you\s+tell\s+me\s+|tell\s+me\s+|do\s+you\s+know\s+)+/;

// Things on a screen, as a recruiter may call them.
const THING = String.raw`(?:icons?|dots?|orbs?|balls?|bubbles?|badges?|indicators?|markers?|handles?|grips?|symbols?|buttons?|bands?|stripes?|chips?|pills?|logos?|labels?|circles?|emojis?|links?(?!\s+(?:to|for|of)\b))`;
const SPOT = String.raw`(?:beside|next\s+to|near|by|under|above|below|after|before|left\s+of|right\s+of)\s+(?:the|a|my|her|his|their|each|every|this|that|someone'?s|a\s+candidate'?s)\s+(?:\w+\s+)?(?:names?|files?|cvs?|resumes?|versions?|photos?|status)`;

const NOT = [
  /^how\s+(?:many|much|long|far|often|old|is|are|was|were|did|'s|s)\b/,
  /^how\s+(?:do|can|would)\s+(?:i|we)\s+(?:know|tell)\s+(?:if|whether)\b/,
  /\b(?:candidate|job|client|company|contact)\s+\d+\b/, // the chat's labels: about records
  /^\//,
  /^where(?:'?s|\s+(?:is|are))\s+.+\s+at\s*\??$/, // "where's the Finance Manager job at?": where it stands
  /^what\s+(?:does|do|did)\s+(?:he|she|they|this\s+person|the\s+person|th(?:is|e)\s+(?:candidate|contact|client))\s+do\b/, // their job
];

const STRONG = [
  /^how\s+(?:do|can|could|would|will)\s+(?:i|we|you|my\s+team)\b/, // not "how should I approach Dana…": advice
  /^how\s+to\b/,
  /^how\s+does\s+.+\s+work\b/,
  /^(?:is|are)\s+there\s+(?:a\s+|an\s+)?(?:way|option|setting|button|place)\s+to\b/,
  /^where(?:'?s|\s+(?:do|can|could|should)\s+(?:i|we))\b/,
  /^where\s+(?:is|are)\s+(?:the|my|our)\s+.*\b(?:settings?|buttons?|pages?|menus?|options?|switch(?:es)?|tabs?|screens?|boards?|reports?|templates?|links?|lists?)\b/,
  // Not see, use, send, schedule, book, move or share: "can I see candidates for the Finance Manager job?" is for records.
  /^(?:can|could|may)\s+(?:i|we)\s+(?:export|import|add|change|set|turn|switch|delete|remove|merge|undo|restore|invite|connect|upload|download|edit|rename|hide|print|drag|drop|throw)\b/,
  /^(?:can|could|may)\s+(?:i|we)\s+.+\s+(?:in|on|with|from)\s+(?:hyplug|bola|owl)\b/,
  /^(?:why\s+can'?t|how\s+come)\s+(?:i|we)\b/,
  /^what\s+can\s+(?:bola|owl|hyplug|you)\s+do\b/,
  /^(?:show|teach)\s+me\s+how\b|^explain\s+how\b|^walk\s+me\s+through\b|^help\s+me\s+(?:set\s+up|use|turn)\b|^i\s+can'?t\s+find\s+(?:the|my|where)\b|^i\s+(?:want|need)\s+to\s+know\s+how\b|^i\s+don'?t\s+know\s+how\b/,
  /^(?:macam\s*mana|camne|camana|bagaimana(?:kah)?)\b/,
  /^(?:boleh(?:kah)?\s+saya|(?:kat|di)\s+mana|cara(?:\s+nak)?)\b/,
  // What is on the screen: "what is the bola icon beside the name?", "what's that purple thing?"
  new RegExp(String.raw`^what(?:'?s|\s+is|\s+are)\s+(?:the|this|that|these|those|a|an)\s+(?:[\w'-]+\s+){0,3}` + THING + String.raw`\b`),
  new RegExp(String.raw`^what(?:'?s|\s+is|\s+are)\s+(?:the|this|that|these|those|a|an)\s+.{1,40}?\b` + SPOT + String.raw`\b`),
  new RegExp(String.raw`^what\s+(?:does|do)\s+(?:the|this|that|these|those|a|an)\s+(?:[\w'-]+\s+){0,3}` + THING + String.raw`\s+(?:.+\s+)?(?:mean|do|show|stand\s+for)\b`),
  /^what\s+(?:does|do)\s+.+\s+(?:icons?|badges?|bands?|colou?rs?)\s+mean\b/,
  /^what(?:'?s|\s+is)\s+(?:that|this|the)\s+(?:[\w'-]+\s+){0,2}thing\b(?!\s+(?:to|i|we|you|that)\b)/,
  /^what\s+is\s+(?:the\s+)?what'?s\s+new\b/,
];

const WEAK = /^what\s+(?:does|do)\s+.+\s+(?:do|mean|show)\b/;

/**
 * Whether the question asks how to use HyPlug (or what something on its
 * screen is): "strong", "weak" ("what does the forecast board show?"), or
 * null for anything else, such as a question about a record or a search.
 */
export function asksHowTo(question: string): HowToStrength | null {
  const head = question.replace(/[‘’`´]/g, "'").slice(0, 300);
  if ((head.match(/\n/g) ?? []).length > 3) return null; // pasted text (a job description that says "how to…")
  const q = head.toLowerCase().trim().replace(LEAD, "").trim();
  if (NOT.some((re) => re.test(q))) return null;
  if (STRONG.some((re) => re.test(q))) return "strong";
  return WEAK.test(q) ? "weak" : null;
}
