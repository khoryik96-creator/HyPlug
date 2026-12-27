import { headingOf } from "../AdText";

/**
 * One of Bola's answers as it goes into a CV (1.268.0): the words alone. A
 * bullet point loses its dash and bold its stars, as the CV has its own: each
 * line pasted among bullet points becomes one.
 */
export const pasteText = (answer: string) => answer.trim().split("\n")
  .map((line) => (headingOf(line.trim()) ?? line.trim().replace(/^[-•*]\s+/, "")).replace(/\*\*([^*\n]+)\*\*/g, "$1"))
  .join("\n").replace(/\n{3,}/g, "\n\n");

/** What HyPlug puts where money stood before the AI sees a text. */
export const AMOUNT_REMOVED = "[amount removed]";
