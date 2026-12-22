// The LinkedIn companion's reads and page locations in plain words, shared by
// Settings › LinkedIn companion and Problems (1.207.0), and a failed read's
// private page sample as HTML for a developer.
import { api, type Schemas, unwrap } from "../api/client";

/** Its overview (actions, reads, fixes), one query for both pages. */
export const companionActionsKey = ["companion", "actions"] as const;

export const companionActionsQuery = {
  queryKey: companionActionsKey,
  queryFn: async () => unwrap(await api.GET("/v1/companion/actions")),
  // While the AI looks for a fix, look again every few seconds.
  refetchInterval: (q: { state: { data?: Schemas["CompanionActions"] } }) =>
    q.state.data?.fixes.some((f) => f.status === "suggesting") ? 3_000 : false,
};

/** What each read is, in plain words (a newer companion's own are shown as they are). */
const READ: Record<string, string> = {
  profile: "Profile", experience: "Experience", profile_pdf: "Profile PDF", company_about: "Company page",
  company_people: "Company people", people_search: "People search (Find HR)", company_search: "Company search",
  recruiter: "Recruiter", job_search: "Job search", job_ad: "Job ad", page: "Other LinkedIn page",
};
export const readName = (read: string) => READ[read] ?? read.replace(/_/g, " ");

/** The page each group of page locations is on. */
const GROUP: Record<string, string> = {
  access: "LinkedIn's check", search: "Search", recruiter: "Recruiter", profile: "Profile", job: "Job ad",
  jobs: "Job search", company: "Company search", hr: "Find HR", experience: "Experience", pdf: "Profile PDF",
  messages: "LinkedIn messages", about: "Company page",
};

/** The parts of a page that need more than their name split into words. */
const PART: Record<string, string> = {
  card: "result cards", cardNested: "result cards inside others", cardName: "names on the result cards",
  cardTitle: "titles on the result cards", cardPlace: "places on the result cards",
  cardCompany: "companies on the result cards", cardLocation: "locations on the result cards",
  cardSubtitle: "subtitles on the result cards", cardFor: "result cards", modernCard: "result cards",
  modernCardFor: "result cards", topCard: "top card", publicLink: "public link", pageList: "page numbers",
  pageButton: "page buttons", nextButton: "next page button", activePage: "current page",
  facts: "facts (industry, size, website)",
};

/** Places read by steps (1.255.0) whose own parts say little. */
const WHOLE: Record<string, string> = {
  "hr.person.first": "Find HR first line of a result", "hr.person.link": "Find HR link to the person's profile",
  "hr.person.name": "Find HR person's name", "hr.person.title": "Find HR person's title", "hr.person.place": "Find HR person's place",
  "company.heading": "Company people page heading", "experience.heading": "Experience heading",
};

const words = (part: string) => part.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/** "hr.card" → "Find HR result cards"; "search.card.lite" → "Search result cards (lite)". */
export function placeName(key: string): string {
  if (WHOLE[key]) return WHOLE[key];
  const [group = "", part = "", ...more] = key.split(".");
  const page = GROUP[group] ?? words(group);
  const what = PART[part] ?? words(part);
  return `${page} ${what}${more.length > 0 ? ` (${more.map(words).join(", ")})` : ""}`.trim();
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The sample as indented HTML, with what was read and the places looked for first. */
export function sampleHtml(s: Schemas["CompanionPageSample"]): string {
  const lines = [
    `<!-- HyPlug page sample: ${readName(s.read)} (${s.read}), companion ${s.companionVersion}, kept ${s.keptAt}.`,
    `     No names or numbers: LinkedIn's own words, {{company}}-style values asked for, and shapes (Aa·5 = a word of 5).`,
    `     Places looked for: ${s.keys.length > 0 ? s.keys.join(", ") : "not said"}.${s.cut ? " The page had more than the sample holds." : ""} -->`,
  ];
  const open: { tag: string; depth: number }[] = [];
  const pad = (depth: number) => "  ".repeat(depth);
  const close = (depth: number) => {
    while (open.length > 0 && (open[open.length - 1]?.depth ?? -1) >= depth) {
      const n = open.pop();
      if (n) lines.push(`${pad(n.depth)}</${n.tag}>`);
    }
  };
  for (const n of s.nodes) {
    close(n.depth);
    const attrs = Object.entries(n.attrs ?? {}).map(([k, v]) => (v === "" ? ` ${k}` : ` ${k}="${escape(v)}"`)).join("");
    lines.push(`${pad(n.depth)}<${n.tag}${attrs}>${n.text ? escape(n.text) : ""}`);
    open.push({ tag: n.tag, depth: n.depth });
  }
  close(0);
  return lines.join("\n");
}
