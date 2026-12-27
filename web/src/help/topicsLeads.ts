// Help topic on Leads: Job leads, Lead finder and Sources (one of the tool
// topics, topicsTools.ts). Summarised from docs/features.md.
import type { HelpTopic } from "./help";
import { PITCH_HELP } from "./topicsPitch";

export const LEADS_TOPIC: HelpTopic = {
  id: "leads",
  title: "Leads (job ads)",
  summary: "Companies that are hiring: one list of job ads from feeds, careers pages, LinkedIn and ads saved by hand.",
  words: "leads lead job ads hiring business development bd prospects jobstreet linkedin follow up favourites sources lead finder find leads candidate cv internet search tavily brave serpapi serper ai titles pitch pitching pitched",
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
        "The search box finds saved leads by company, job or place; All, LinkedIn and JobStreet show the leads on one site, and Closed too adds ads no longer listed. Find new ads brings in ads not saved yet: on LinkedIn through the companion, on JobStreet with your search service (a job title or company, and any country; JobStreet's own are Malaysia, Singapore, Indonesia and the Philippines): only direct ads are shown, an ad saved before says Already a lead, and only the ads you save become leads.",
        "Clients lists your clients (the company categories ticked there: Signed client, VIP client). Follow the ones you want, tick up to 15 and Pull job ads: the LinkedIn companion reads their LinkedIn jobs, and the ones you pick become leads, into a folder if you choose one.",
      ],
    },
    {
      heading: "Internet search",
      points: [
        "An owner or admin chooses it in Settings › Integrations: Off, Free (no key, no cost: only the leads HyPlug has), or Tavily, Brave Search, SerpAPI or Serper with your company's own key (each has a free tier).",
        "A monthly cap limits the searches made (\"12 of 200 searches used this month\"); Test makes one search to check the key. The key is stored sealed and only its last four characters are ever shown.",
      ],
    },
    {
      heading: "Today, the morning inbox",
      points: [
        "Leads › Today shows the 10 freshest open leads nobody has looked at yet (first seen in the last week), best first: a client's, a job posted again, a company hiring several roles, your candidates who fit it, and posted lately. Each says why now.",
        "To contact or Not for us gives the lead a status, and it leaves Today (as it does once it closes or is over a week old).",
        "Follow-ups due: marking a lead Contacted sets a follow-up four days on. When the day comes it shows first on Today (and in the Dashboard's Today list of whoever marked it Contacted or Following up, or sent its last follow-up) with a note drafted for you: change it, Email it to the company's contact or Copy it, then press Sent, which sets the next follow-up four days on (three at most). In 2 days and Stop change it; a closed ad drops off.",
        "The morning search: turned on (Turn on, and where), HyPlug searches JobStreet once a day for the titles of your newest open jobs, and the ads it finds come into Today. It starts when someone who manages leads opens Today, and each search counts against your monthly internet searches.",
      ],
    },
    {
      heading: "Lead finder",
      needs: ["leads:manage", "candidates:read", "documents:read"],
      points: [
        "Leads › Today › Find leads for one candidate (or Find leads on a candidate's page): pick the candidate and one of the CVs they sent and where to look (tick a country, add any other from the full list, or type a city; up to 12 places), and press Find leads. More options adds notes, an industry, how many results and filters.",
        "It looks through your company's own open leads, at no cost, for jobs that suit the CV, and with internet search on, job ads on the internet too (shown after your own leads; saving one makes it a lead found for the candidate). It warns when the target role you typed does not suit the CV.",
        "Suggest titles with AI asks your AI for the job titles employers would use for this candidate, from the CV's job titles, skills and years only (never their name, contacts, employers or pay). The titles ticked are searched too.",
        "Search relevance scores how well each ad's title, place, date and words match the search; it is not a reading of the CV against the ad.",
        "Results stay with the search until you Save them (or Save selected): then they show in Job leads as found for the candidate. Ignore keeps a result out of that candidate's later searches.",
      ],
    },
    PITCH_HELP, // last, so the parts before keep their numbers
  ],
};
