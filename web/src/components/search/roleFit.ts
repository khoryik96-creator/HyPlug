// A search for a role (1.254.4): Bola's "find business analysts", and the
// same search opened on the Candidates page. The server ranks everyone found
// for the role as a job's possible candidates are, and puts apart those far
// more senior or junior, or in another job function. Here: running it, and
// how each one stands to the role in words.
import { api, type Schemas, unwrap } from "../../api/client";

type Page = Schemas["CandidateSearchPage"];
type Fit = Schemas["CandidateRoleFit"];

/** How long a list waits for the role to be read by meaning, and how often it asks. */
export const MEANING_WAIT_MS = 1500;
const ASK_AGAIN_MS = 350;

/**
 * Runs a search. One ranked for a role is asked again while the role's words
 * are read by meaning (a moment), for the closer order; when the next answer
 * would come after MEANING_WAIT_MS, it shows as it is, by title, level and job
 * function, and is not asked again, so the list never moves under the
 * recruiter's finger.
 */
export async function runSearch(body: Schemas["CandidateSearch"]): Promise<Page> {
  const ask = async (b: Schemas["CandidateSearch"]) => unwrap(await api.POST("/v1/candidates/search", { body: b }));
  const started = Date.now();
  const first = await ask(body);
  if (first.ranking?.meaning !== "reading") return first;
  const took = Date.now() - started;
  // Meanwhile without salaries: each page with them is counted in the log of who was shown one.
  const { includeSalary, ...lean } = body;
  while (Date.now() + ASK_AGAIN_MS + took <= started + MEANING_WAIT_MS) {
    await new Promise((resolve) => { window.setTimeout(resolve, ASK_AGAIN_MS); });
    const page = await ask(lean);
    if (page.ranking?.meaning !== "reading") return includeSalary ? ask(body) : page;
  }
  return first;
}

/** How they held the role, in words: "Business Analyst now", "was Business Analyst until 2019"; "" when only their CV says it. */
export function heldLine(fit: Fit): string {
  if (!fit.title) return "";
  if (fit.held === "past") return `was ${fit.title}${fit.when && fit.when !== "earlier" ? ` ${fit.when}` : " earlier"}`;
  return `${fit.title} now`;
}

/** "Business analyst" at the start of a line, the rest as written. */
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Those put apart, in a line: "6 more senior or in another role". */
export function apartLine(n: number, fits: (Fit | null | undefined)[]): string {
  const says = (word: string) => fits.some((f) => f?.mismatch?.toLowerCase().includes(word));
  const ways = [says("senior") ? "more senior" : "", says("junior") ? "more junior" : "", says("function") ? "in another role" : ""].filter(Boolean);
  const last = ways.pop();
  if (!last) return `${n.toLocaleString("en")} at another level or in another role`;
  return `${n.toLocaleString("en")} ${ways.length > 0 ? `${ways.join(", ")} or ` : ""}${last}`;
}
