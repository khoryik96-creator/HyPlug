import { describe, expect, it } from "vitest";

import { howToFor, howToMatches } from "./howTo";
import { asksHowTo } from "./howToAsks";

// Each how-to question, and the Help topic Bola should be given first for it (either of two that both answer it).
const POSITIVE: [string, string | string[]][] = [
  ["what is the bola icon beside the name?", "bola"],
  ["What's the little orb next to the candidate name", "bola"],
  ["what is that purple round thing beside the file?", "screen"],
  ["what does this icon mean", ["bola", "screen"]],
  ["what does the red dot on the ball mean?", ["screen", "bola"]],
  ["what does the LOOKING OUT badge mean?", "screen"],
  ["what is the green Local band on the banner?", "screen"],
  ["What's that purple thing?", "screen"],
  ["what is the What's new link beside the version?", "whats-new"],
  ["How do I add my email signature?", ["emails", "your-account"]],
  ["where do I change my signature", ["emails", "your-account"]],
  ["Can I export my candidates?", "exports"],
  ["how to merge duplicate candidates", "duplicates"],
  ["how does the forecast work?", "forecast"],
  ["what can Bola do?", "bola"],
  ["where do I see what's new", "whats-new"],
  ["how do I move Dana Lim to the interview stage?", "jobs-pipeline"],
  ["macam mana nak export candidates", "exports"],
  ["Hey Bola, how do I invite a teammate?", "team-roles"],
  ["why can’t I export candidates?", "exports"],
  ["How can I set up two-step sign-in?", "your-account"],
  ["is there a way to undo a merge?", "duplicates"],
  ["I can't find the bin", "team-roles"],
  ["can I drag a CV onto Bola in HyPlug?", "bola"],
  ["how do I send a WhatsApp template?", "whatsapp"],
  ["where can I set the activity targets", "forecast"],
  ["how do I set up automations", "automations"],
  ["please tell me how to export placements", "exports"],
  ["where is the audit log page?", "team-roles"],
  ["how do I throw the ball", "bola"],
  ["what does the forecast board show?", "forecast"],
  // Plain how-tos in other words: create, new, open, turn off.
  ["how do I create a new job?", "jobs-pipeline"],
  ["how do I create a company?", "companies-contacts"],
  ["how do I open a new job", "jobs-pipeline"],
  ["how do I turn off Bola?", "bola"],
  // A record's title is what it is about, not what to do: "finance" and "manager" are not roles here.
  ["How do I find candidates for the Finance Manager job?", "search"],
  ["how to find candidates for the Finance Manager job", "search"],
  ["where can I find a Python developer?", "search"],
  ["where do I find my signature", ["emails", "your-account"]],
  // A doing word adds, but does not choose the topic.
  ["how do I create a report?", "reports"],
  ["how do I make a report?", "reports"],
  ["how do I add a placement?", "offers-placements"],
  ["how do I create a placement?", "offers-placements"],
  ["how do I make a new job opening?", "jobs-pipeline"],
  // What a candidate's Details tab changes, not Edit profile (1.260.2).
  ["how do I add a tag to a candidate?", "candidate-page"],
  ["where do I change a candidate's source?", "candidate-page"],
  ["how can I change the industry of a candidate?", "candidate-page"],
  ["where can I edit someone's tags?", "candidate-page"],
  // In Malay.
  ["boleh saya export calon?", "exports"],
  ["kat mana nak tukar password", "your-account"],
  ["di mana tetapan tandatangan email?", ["emails", "your-account"]],
  ["macam mana nak export calon?", "exports"],
  ["macam mana nak tambah calon", "add-candidates"],
  ["bagaimana saya boleh tukar kata laluan?", "your-account"],
  ["bagaimana nak gabung calon pendua", "duplicates"],
  ["macam mana nak jemput rakan sepasukan", "team-roles"],
  ["macam mana nak tengok laporan", "reports"],
];

const NEGATIVE = [
  "Who needs a call today?",
  "What's new on Bola?",
  "find Dana Lim",
  "/find Dana Lim",
  "open Northwind Trading Sdn Bhd",
  "How many candidates are at interview?",
  "How is Dana Lim doing?",
  "How's the Finance Manager job going?",
  "how much is the fee for Dana",
  "Is Candidate 3 a fit for the Finance Manager job?",
  "how do I know if Dana Lim is a fit",
  "Export my candidates to Excel",
  "Where is Dana Lim?",
  "Draft an email to Dana",
  "what is Dana Lim's notice period?",
  "What is the notice period on her profile?",
  "what is the link to Dana's LinkedIn?",
  "what are the main things I should do today?",
  "what's the first thing to do this morning?",
  "Summarise this candidate and match them to my open jobs",
  "Find candidates for this job",
  "What is Arif Rahman's current salary?",
  "Who is the best candidate for the Finance Manager job?",
  "What does he do?",
  "what does this candidate do now?",
  ["We are hiring", "a Finance Manager", "Duties:", "Reporting", "how to manage stakeholders", "Skills", "SAP", "Excel"].join("\n"),
  `${"Dana Lim has ten years in audit and finance. ".repeat(8)}how to export`,
  // About records, not using HyPlug: a search or the record answers them.
  "can I see candidates for the Finance Manager job?",
  "can I see Dana's salary?",
  "can I move Dana to interview?",
  "where's the Finance Manager job at?",
  "how should I approach Dana about the offer?",
];

// They may read as a how-to, but only words most of the Help has match: no Help goes.
const NO_HELP = ["what does the Finance Manager role do?"];

describe("asksHowTo", () => {
  it.each(POSITIVE)("%s → help topic %s", (question, id) => {
    expect(asksHowTo(question)).not.toBeNull();
    const sent = howToFor(question);
    expect([id].flat()).toContain(sent?.[0]?.id);
    for (const want of [id].flat()) expect(sent?.map((t) => t.id), "both go when either may answer it").toContain(want);
  });

  it("sends the part that answers it", () => {
    const points = (q: string) => howToMatches(q).flatMap(({ topic, parts }) => parts.flatMap((i) => topic.sections[i]?.points ?? [])).join(" ");
    expect(points("what does the red dot on the ball mean?")).toContain("A red dot on the ball");
    expect(points("How do I add my email signature?")).toContain("Settings › Your account › Email signature");
  });

  it.each(NEGATIVE)("not a how-to: %s", (question) => {
    expect(asksHowTo(question)).toBeNull();
    expect(howToFor(question)).toBeUndefined();
  });

  it.each(NO_HELP)("no Help when only words most of it has match: %s", (question) => {
    expect(howToFor(question)).toBeUndefined();
  });

  it("calls \"what does X do?\" weak, and sends nothing when the Help has no word of it", () => {
    expect(asksHowTo("what does the forecast board show?")).toBe("weak");
    expect(asksHowTo("what does Dana Lim do?")).toBe("weak");
    expect(howToFor("what does Dana Lim do?")).toBeUndefined();
    expect(asksHowTo("how do I add my email signature?")).toBe("strong");
  });

  it("sends nothing for a how-to the Help knows nothing of", () => {
    expect(asksHowTo("how do I set up Slack in HyPlug?")).toBe("strong");
    expect(howToFor("how do I set up Slack in HyPlug?")).toBeUndefined();
  });
});
