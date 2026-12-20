// "What's new on Bola?" (1.235.0): Bola is not built with HyPlug's What's new,
// the web app is (docs/whats-new.md, read when it is built). A question that
// asks what is new takes it along, newest first, so Bola answers from it.
import type { Schemas } from "../../api/client";
import type { WhatsNewEntry } from "../whatsNew/entries";
import { WHATS_NEW } from "../whatsNew/useWhatsNew";

/** The most versions sent (as the contract allows), each as the panel shows it. */
const MAX_SENT = 12;

// HyPlug itself, by the names a recruiter uses: "what's new" about anything else (a candidate) is not about it.
const APP = String.raw`(?:hyplug|hiring\s?plug|bola|(?:the\s+)?(?:ats|app|system|crm))`;
const ASKS = new RegExp([
  String.raw`^\W*(?:so\s+|ok(?:ay)?\s+|hey\s+bola\W*)?(?:what'?s|what\s+is|anything)\s+new\W*$`, // "What's new?" on its own
  String.raw`\b(?:what'?s|what\s+is|anything|something)\s+new\s+(?:on|in|with|for|about|at)\s+` + APP + String.raw`\b`,
  String.raw`\b(?:what'?s|what\s+has|what)\s+changed\s+(?:on|in|with|for|about)\s+` + APP + String.raw`\b`,
  String.raw`\bwhat(?:'s|\s+has)?\s+changed\s+(?:lately|recently)\b`,
  String.raw`\b(?:latest|recent|newest)\s+(?:updates?|versions?|releases?|features?|changes)\b`,
  String.raw`\b(?:what'?s|what\s+is)\s+the\s+latest\s+(?:on|in|with)\s+` + APP + String.raw`\b`,
  String.raw`\bnew\s+(?:features?|updates?|versions?)\b`, String.raw`\b(?:updates?|changes)\s+(?:on|in|to|of)\s+` + APP + String.raw`\b`,
  String.raw`\bchangelog\b`, String.raw`\brelease\s+notes\b`,
].join("|"), "i");

/** Whether the question asks what is new in HyPlug ("what's new on Bola?", "any new features?", "latest updates"), not about a candidate. */
export const asksWhatsNew = (question: string): boolean => ASKS.test(question.replace(/[‘’]/g, "'"));

/** What's new to send with the question: only when it asks, the newest first. */
export function whatsNewFor(question: string, entries: readonly WhatsNewEntry[] = WHATS_NEW): Schemas["AssistantWhatsNew"][] | undefined {
  if (!asksWhatsNew(question) || entries.length === 0) return undefined;
  return entries.slice(0, MAX_SENT).map((e) => ({ version: e.version, lines: e.lines.slice(0, 2).map((l) => l.slice(0, 300)) }));
}
