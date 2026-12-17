import type { components } from "../../api/schema";

type Person = components["schemas"]["AssistantPerson"];

/**
 * Bola's answer as the recruiter reads it (1.215.0): the AI never sees
 * candidates' names, only "Candidate 1", "Candidate 2"…, so each label goes
 * back to the name it stands for here, or "a candidate" when the reader may no
 * longer see them. A label the answer made up stays as written.
 */
export function withNames(text: string, people: readonly Person[]): string {
  if (people.length === 0) return text;
  const byLabel = new Map(people.map((p) => [p.label.toLowerCase(), p]));
  return text.replace(/\b(the |a )?candidate (\d+)\b/gi, (whole: string, article: string | undefined, n: string) => {
    const p = byLabel.get(`candidate ${n}`);
    if (!p) return whole;
    if (p.name) return p.name;
    return article ? `${article}candidate` : "a candidate";
  });
}
