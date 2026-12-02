// A long call, or long notes, sorted a part at a time (1.105.2): the server
// sorts at most 20,000 characters of notes or 100,000 of a call at once, and
// hides at most 500 (notes) or 999 (a call) numbers from the AI. Since words
// are no longer sorted as the call goes on, a long call goes to the AI whole
// when Sort is pressed, so it is cut into parts well under those limits,
// between sentences, a question a part would end on going with the next part
// (where its answer is).
import type { Schemas } from "../../api/client";

type Kind = Schemas["DictationNotesKind"];

/** The most sent to be sorted at once: well under the server's limits. */
export const PART_LIMITS: Record<Kind, { chars: number; numbers: number }> = {
  notes: { chars: 12000, numbers: 250 },
  call: { chars: 40000, numbers: 500 },
  note: { chars: 40000, numbers: 500 },
};

const NUMBER = /\d[\d,.]*/g;
const numbersIn = (t: string) => t.match(NUMBER)?.length ?? 0;
const ENDS_ON_QUESTION = /[?？]["')\]]*\s*$/;

/** A text's sentences as written, each with the space after it (together they are the text). */
function sentences(t: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const m of t.matchAll(/[.!?。！？]["')\]]*(?:\s+|$)/g)) {
    const to = m.index + m[0].length;
    if (to > from) out.push(t.slice(from, to));
    from = to;
  }
  if (from < t.length) out.push(t.slice(from));
  return out;
}

/** The text in parts small enough to sort at once, each a stretch of it, cut between sentences. */
export function partsOf(text: string, limit: { chars: number; numbers: number }): string[] {
  const t = text.trim();
  if (!t) return [];
  if (t.length <= limit.chars && numbersIn(t) <= limit.numbers) return [t];
  // A "sentence" longer than a part (no full stops) is cut where it must be.
  const pieces = sentences(t).flatMap((s) => {
    const out: string[] = [];
    for (let i = 0; i < s.length; i += limit.chars) out.push(s.slice(i, i + limit.chars));
    return out;
  });
  const parts: string[][] = [];
  let part: string[] = [];
  let chars = 0;
  let numbers = 0;
  for (const piece of pieces) {
    const n = numbersIn(piece);
    if (part.length > 0 && (chars + piece.length > limit.chars || numbers + n > limit.numbers)) {
      const last = part[part.length - 1] ?? "";
      if (part.length > 1 && ENDS_ON_QUESTION.test(last)) { // its answer is in the next part: it goes there too
        part.pop();
        parts.push(part);
        part = [last];
        chars = last.length;
        numbers = numbersIn(last);
      } else {
        parts.push(part);
        part = [];
        chars = 0;
        numbers = 0;
      }
    }
    part.push(piece);
    chars += piece.length;
    numbers += n;
  }
  if (part.length > 0) parts.push(part);
  return parts.map((p) => p.join("").trim()).filter(Boolean);
}
