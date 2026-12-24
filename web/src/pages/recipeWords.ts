// A find recipe (1.264.0) in plain words, for the owner or developer looking
// at a suggested fix: "In the page's main part: paragraphs, saying "industry"
// or "website", shown on the page; its value: ...". Each selector is a part of
// its own, so the page shows it as code.
import type { Schemas } from "../api/client";

type Recipe = Schemas["CompanionFindRecipe"];
type Step = Schemas["CompanionFindStep"];

/** Words, or a selector to show as code. */
export type RecipePart = string | { css: string };

const FROM: Record<Recipe["from"], string> = {
  document: "On the whole page", main: "In the page's main part", scope: "In each result",
};
const LINK: Record<Schemas["CompanionFindLink"], string> = { in: "a profile", company: "a company page", jobs: "a job" };

const quoted = (phrases: string[]) => phrases.map((p) => `“${p}”`).join(" or ");

function which(nth: number): string {
  if (nth < 0) return "the last one";
  return nth === 0 ? "the first one" : `number ${String(nth + 1)}`;
}

/** One step in words, most with their selector after them. */
function step(s: Step): RecipePart[] {
  if (s.find !== undefined) return ["find", { css: s.find }];
  if (s.up !== undefined) return ["go up to", { css: s.up }];
  if (s.next !== undefined) return ["go on to the next", { css: s.next }];
  if (s.prev !== undefined) return ["go back to the one before", { css: s.prev }];
  if (s.part !== undefined) return ["take the part around it"];
  if (s.is !== undefined) return ["that is", { css: s.is }];
  if (s.not !== undefined) return ["that is not", { css: s.not }];
  if (s.inside !== undefined) return ["inside", { css: s.inside }];
  if (s.outside !== undefined) return ["not inside", { css: s.outside }];
  if (s.has !== undefined) return ["holding", { css: s.has }];
  if (s.text !== undefined) return [`saying ${quoted(s.text)}`];
  if (s.textStarts !== undefined) return [`beginning with ${quoted(s.textStarts)}`];
  if (s.label !== undefined) return [`labelled ${quoted(s.label)}`];
  if (s.links !== undefined) return [`linking to ${LINK[s.links]}`];
  if (s.nth !== undefined) return [which(s.nth)];
  if (s.keep !== undefined) return ["shown on the page"];
  if (s.named) return ["naming something (not only LinkedIn's words)"];
  return s.outer ? ["the outermost ones"] : [];
}

/** Parts with their own spaces: one before each selector and between steps, none before a comma. */
const steps = (list: Step[]): RecipePart[] => list.map(step).filter((words) => words.length > 0).flatMap(([first, css], i) => {
  const words = `${i === 0 ? " " : ", "}${first as string}`;
  return css === undefined ? [words] : [`${words} `, css];
});

/** The recipe in words and selectors, in order: to be shown one after the other as they are. */
export function recipeWords(r: Recipe): RecipePart[] {
  return [`${FROM[r.from]}:`, ...steps(r.steps), ...(r.value ? ["; its value:", ...steps(r.value)] : []), "."];
}
