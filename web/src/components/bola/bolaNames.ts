import type { components } from "../../api/schema";

type Person = components["schemas"]["AssistantPerson"];

// Not "a candidate 2 weeks ago": a number with its unit is not a label.
const NOT_A_UNIT = String.raw`\b(?!\s*(?:%|(?:years?|months?|weeks?|days?|hours?|minutes?|times?|x)\b))`;
const ONE = new RegExp(String.raw`\b(the |a )?candidate (\d+)` + NOT_A_UNIT, "gi");
// "Candidates 1 and 3", "Candidates 2, 4 or 5": several labels at once.
const SEVERAL = new RegExp(String.raw`\b(the )?candidates (\d+(?:\s*(?:,|,? and|,? or|&)\s*\d+)+)` + NOT_A_UNIT, "gi");

/**
 * Bola's answer as the recruiter reads it (1.215.0): the AI never sees
 * candidates' names, only "Candidate 1", "Candidate 2"…, so each label goes
 * back to the name it stands for here, or "a candidate" when the reader may no
 * longer see them, also several at once ("Candidates 1 and 3"). A label the
 * answer made up, or a number with its unit after "candidate" ("a candidate
 * 2 weeks ago"), stays as written.
 */
export function withNames(text: string, people: readonly Person[]): string {
  if (people.length === 0) return text;
  const byLabel = new Map(people.map((p) => [p.label.toLowerCase(), p]));
  const known = (n: string) => byLabel.get(`candidate ${n}`);
  return text
    .replace(SEVERAL, (whole: string, _article: string | undefined, list: string) =>
      (list.match(/\d+/g) ?? []).every((n) => known(n)) ? list.replace(/\d+/g, (n) => known(n)?.name ?? "a candidate") : whole)
    .replace(ONE, (whole: string, article: string | undefined, n: string) => {
      const p = known(n);
      if (!p) return whole;
      if (p.name) return p.name;
      return article ? `${article}candidate` : "a candidate";
    });
}
