import type { components } from "../../api/schema";

type Person = components["schemas"]["AssistantPerson"];

// Not "a candidate 2 weeks ago": a number with its unit is not a label.
const NOT_A_UNIT = String.raw`\b(?!\s*(?:%|(?:years?|months?|weeks?|days?|hours?|minutes?|times?|x)\b))`;
const ONE = new RegExp(String.raw`\b(the |a )?(candidate|contact) (\d+)` + NOT_A_UNIT, "gi");
// "Candidates 1 and 3", "Contacts 2, 4 or 5": several labels at once.
const SEVERAL = new RegExp(String.raw`\b(?:the )?(candidate|contact)s (\d+(?:\s*(?:,|,? and|,? or|&)\s*\d+)+)` + NOT_A_UNIT, "gi");
// "Contact 3 people today" says what to do: no label (the server's whomAfter).
const WHOM = /^\s*(?:more|new|other|of (?:them|these|those)|(?:[a-z]+ )?(?:candidates?|contacts?|people|persons?|clients?|companies|leads?))\b/i;

/**
 * Bola's answer as the recruiter reads it (1.215.0): the AI never sees the
 * names of candidates or of clients' contacts (1.301.0), only "Candidate 1",
 * "Contact 2"…, so each label goes back to the name it stands for here, or
 * "a candidate" ("a contact") when the reader may no longer see them, also
 * several at once ("Candidates 1 and 3"). A label the answer made up, or a
 * number with its unit after "candidate" ("a candidate 2 weeks ago"), stays as
 * written.
 */
export function withNames(text: string, people: readonly Person[]): string {
  if (people.length === 0) return text;
  const byLabel = new Map(people.map((p) => [p.label.toLowerCase(), p]));
  const known = (kind: string, n: string) => byLabel.get(`${kind.toLowerCase()} ${n}`);
  const toDo = (kind: string, after: string) => kind.toLowerCase() === "contact" && WHOM.test(after);
  return text
    .replace(SEVERAL, (whole: string, kind: string, list: string, at: number, all: string) =>
      !toDo(kind, all.slice(at + whole.length)) && (list.match(/\d+/g) ?? []).every((n) => known(kind, n))
        ? list.replace(/\d+/g, (n) => known(kind, n)?.name ?? `a ${kind.toLowerCase()}`) : whole)
    .replace(ONE, (whole: string, article: string | undefined, kind: string, n: string, at: number, all: string) => {
      const p = known(kind, n);
      if (!p || toDo(kind, all.slice(at + whole.length))) return whole;
      return p.name ?? `${article ?? "a "}${kind.toLowerCase()}`;
    });
}
