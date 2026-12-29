// What LinkedinByHand says when LinkedIn could not do something, in plain
// words; a reason only when the person can do something about it.
import { companionAtLeast, type CompanionState } from "../../companion";

/** What LinkedIn was asked for: a company's page by its name, a company's page read, people by a name, a contact's profile, a candidate's PDF. */
export type LinkedinWhat = "find" | "company" | "people" | "contact" | "candidate";
/** Why it is said: LinkedIn is taking long, could not do it, knows no such company, or the companion is missing or too old. */
export type LinkedinWhy = "slow" | "failed" | "none" | "missing" | "old";

const FAILED: Record<LinkedinWhat, string> = {
  find: "LinkedIn could not look this company up just now.",
  company: "LinkedIn did not show this company’s page just now.",
  people: "LinkedIn could not look them up just now.",
  contact: "LinkedIn did not show their profile just now.",
  candidate: "LinkedIn did not give us their profile just now.",
};
const NEEDS: Record<LinkedinWhat, string> = {
  find: "Finding a company on LinkedIn needs",
  company: "Filling this in from LinkedIn needs",
  people: "Seeing the people LinkedIn finds needs",
  contact: "Filling this in from their profile needs",
  candidate: "Saving a profile from its link needs",
};

/** What happened, in a few words. */
export function whatHappened(what: LinkedinWhat, why: LinkedinWhy): string {
  switch (why) {
    case "slow": return what === "candidate" ? "LinkedIn is still at it: a long profile can take a minute." : "LinkedIn is slow just now.";
    case "none": return what === "people" ? "HyPlug found nobody by this name at this company on LinkedIn." : "LinkedIn found no company by this name.";
    case "missing": return `${NEEDS[what]} the HyPlug LinkedIn companion in this browser.`;
    case "old": return `${NEEDS[what]} a newer version of the HyPlug LinkedIn companion.`;
    case "failed": return FAILED[what];
  }
}

/** Whether the companion is missing from this browser, or older than `needs`; null when it can do it, or is still being asked. */
export function companionLacks(companion: CompanionState, needs: string): "missing" | "old" | null {
  if (companion.ready === null) return null;
  if (!companion.ready) return "missing";
  return companionAtLeast(companion.version, needs) ? null : "old";
}

/** LinkedIn answered, but with no company page for the name: said as finding none, not as a failure. */
export const foundNoPage = (error: unknown) => error instanceof Error && /no company page for this name/i.test(error.message);

/** The companion says it is too old for what was asked. */
export const askedTooOld = (error: unknown) => error instanceof Error && /does not know this action|cannot take a PDF/i.test(error.message);

// The companion's own words (extension/linkedin-companion). It says for certain only that LinkedIn's sign-in or check
// page is shown. A limit reached, or a tab LinkedIn moved elsewhere (often to its sign-in page), may be something else:
// then signing in is something to check, never told as the reason to someone signed in already.
const REASONS: [RegExp, string][] = [
  [/needs you to sign in or |needs a verification check/i, "To try LinkedIn again, first sign in to it (or pass its check) in another tab."],
  [/access or usage restriction/i, "LinkedIn may want you to sign in, or may be limiting you for now: open it in another tab to see."],
  [/needs you to sign in, or |tab was changed or closed/i, "Check that you are signed in to LinkedIn, then try again."],
  [/busy with another/i, "The LinkedIn companion is busy with another check: try again once it is done."],
  [/was reloaded/i, "The LinkedIn companion was just updated: refresh this page, once you have saved, to use it again."],
  [/click the companion icon/i, "To use LinkedIn here, first click the companion’s icon in this tab."],
  [/save it yourself/i, "Or save it yourself on LinkedIn (More › Save to PDF) and drop it here."],
];

/** One short sentence on why, only when the person can do something about it; "" otherwise. */
export function reasonFor(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  return REASONS.find(([said]) => said.test(message))?.[1] ?? "";
}
