// Help topic on Leads: Job leads, Lead finder and Sources (one of the tool
// topics, topicsTools.ts). Summarised from docs/features.md.
import type { HelpTopic } from "./help";

export const LEADS_TOPIC: HelpTopic = {
  id: "leads",
  title: "Leads (job ads)",
  summary: "Companies that are hiring: one list of job ads from feeds, careers pages, LinkedIn and ads saved by hand.",
  words: "leads lead job ads hiring business development bd prospects jobstreet linkedin follow up favourites sources lead finder find leads candidate cv",
  needs: ["leads:read"],
  links: [{ label: "Leads", href: "#/leads" }],
  sections: [
    {
      heading: "Leads",
      points: [
        "Leads › Job leads is one list of companies that are hiring now: ads from job board feeds and careers pages, ads saved by hand and ads the LinkedIn companion read. One ad is one lead, however it came in.",
        "The Sources tab adds a job board feed or a careers page (checked every day); \"+ Save a lead\" keeps an ad you found elsewhere.",
        "Click a lead's job to open it beside the list: where it came from, the ad's text as saved, and its status, follow-up date and notes.",
        "Mark each lead new, to contact, contacted, following up, became a client or ignored, and set a follow-up date (in red once due). Star a lead to add it to your own favourites; \"My favourites\" shows only those.",
      ],
    },
    {
      heading: "Lead finder",
      needs: ["leads:manage", "candidates:read", "documents:read"],
      points: [
        "Leads › Lead finder (or Find leads on a candidate's page): pick the candidate and one of the CVs they sent, where to look and which sites, and press Find leads. More options adds notes, an industry, how many results and filters.",
        "It looks through your company's own open leads, at no cost, for jobs that suit the CV, and warns when the target role you typed does not suit the CV.",
        "Search relevance scores how well each ad's title, place, date and words match the search; it is not a reading of the CV against the ad.",
        "Results stay with the search until you Save them (or Save selected): then they show in Job leads as found for the candidate. Ignore keeps a result out of that candidate's later searches.",
      ],
    },
  ],
};
