// Help on the views over the Candidates, Contacts and Companies lists: the
// ready-made ones and a person's own (1.288.0).
import type { HelpTopic } from "./help";

export const VIEWS_TOPIC: HelpTopic = {
  id: "views",
  title: "Views of your lists",
  summary: "Open a list narrowed the way you need it with one press, and save your own.",
  words: "view views saved view save search filter quick looking out quiet open jobs prospects hiring not spoken to last contact",
  links: [{ label: "Candidates", href: "#/candidates" }, { label: "Contacts", href: "#/contacts" }, { label: "Companies", href: "#/companies" }],
  sections: [
    {
      heading: "Ready-made views",
      points: [
        "The row of buttons over Candidates, Contacts and Companies are views of that list, each with how many it finds. Press one to see those, press All to see everyone again. What you typed in the search box stays, and looks within the view.",
        "Candidates: Looking out, Free within a month, On a job now, and Not spoken to in 90 days.",
        "Contacts: HR, Hiring managers, With open jobs (they still work there and you have an open job with their company), Quiet for 60 days, and Has left.",
        "Companies: Signed, VIP, Prospects, Hiring, no job with us (they have job ads in Leads, and you have no open job for them), and Quiet for 60 days.",
        "Quiet and Not spoken to look at the newest call, meeting, WhatsApp, email or note. Someone nobody was ever in touch with counts too. For another number of days, choose it under Filters.",
      ],
    },
    {
      heading: "Save a view of your own",
      points: [
        "Search and choose filters, an owner or a folder until the list shows what you want. Press Save a view (once you have saved one, it is the plus after the views), give it a name and press Save. It stands beside the others, and opens the same search, filters and order next time, on any computer you sign in on.",
        "Only you see your views. A view keeps what to look for, not the people it found, so it is always up to date.",
        "Changed the filters while your view is open? Press Save changes to keep them in it. The three dots beside it rename or delete it. Deleting a view deletes nothing else.",
        "Beside the CVs, the views after the first two are under More views.",
      ],
    },
  ],
};
