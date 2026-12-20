// "What's new on Bola?" (1.235.0): Bola is not built with HyPlug's What's new,
// the web app is (docs/whats-new.md, read when it is built). A question that
// asks what is new takes it along, newest first, so Bola answers from it.
import type { Schemas } from "../../api/client";
import type { WhatsNewEntry } from "../whatsNew/entries";
import { WHATS_NEW } from "../whatsNew/useWhatsNew";

/** The most versions sent (as the contract allows), each as the panel shows it. */
const MAX_SENT = 12;

const ASKS = new RegExp([
  String.raw`\bwhat'?s\s+new\b`, String.raw`\bwhat\s+is\s+new\b`, String.raw`\bwhat(?:'s|\s+has)?\s+changed\b`,
  String.raw`\b(?:latest|recent|newest)\s+(?:updates?|versions?|releases?|features?|changes)\b`,
  String.raw`\bnew\s+(?:features?|in\s+(?:hyplug|bola|the\s+(?:ats|app|system)))\b`, String.raw`\bchangelog\b`, String.raw`\brelease\s+notes\b`,
].join("|"), "i");

/** Whether the question asks what is new ("what's new on Bola?", "any new features?", "latest updates"). */
export const asksWhatsNew = (question: string): boolean => ASKS.test(question.replace(/[‘’]/g, "'"));

/** What's new to send with the question: only when it asks, the newest first. */
export function whatsNewFor(question: string, entries: readonly WhatsNewEntry[] = WHATS_NEW): Schemas["AssistantWhatsNew"][] | undefined {
  if (!asksWhatsNew(question) || entries.length === 0) return undefined;
  return entries.slice(0, MAX_SENT).map((e) => ({ version: e.version, lines: e.lines.slice(0, 2).map((l) => l.slice(0, 300)) }));
}
