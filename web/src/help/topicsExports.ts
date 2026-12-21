// Help topic on exports (one of the tool topics, topicsTools.ts): a part for
// each kind of list, each with the permission it needs, so Bola can tell a
// recruiter whose role may not export placements so, and give no steps
// (1.242.0). Summarised from docs/features.md.
import type { HelpTopic } from "./help";

export const EXPORTS_TOPIC: HelpTopic = {
  id: "exports",
  title: "Export to Excel or CSV",
  summary: "Download what a list or report shows as an Excel or CSV file.",
  words: "export exports download excel xlsx csv spreadsheet backup list report sheet",
  needs: ["candidates:export", "companies:export", "contacts:export", "jobs:export", "placements:export", "reports:read"],
  links: [{ label: "Candidates", href: "#/candidates" }, { label: "Jobs", href: "#/jobs" }, { label: "Reports", href: "#/reports" }],
  sections: [
    {
      heading: "Export a list",
      points: [
        "Export (Excel .xlsx or CSV) is on Candidates, Companies, Contacts, Jobs, Placements and Reports.",
        "It gives what the page's search and filters find (for candidates, the advanced search too), up to 10,000 rows. Narrow the search for more.",
        "Salaries and fees are in the file only for roles that may see them, and every export is in the audit log.",
        "By default owners and admins export candidates, companies, contacts and placements; recruiters may export jobs. Settings › Roles and access can change this.",
      ],
    },
    {
      heading: "Candidates, companies and contacts",
      needs: ["candidates:export", "companies:export", "contacts:export"],
      points: ["On the Candidates, Companies or Contacts list, search or filter for the ones you want, press Export, then choose Excel (.xlsx) or CSV."],
    },
    {
      heading: "Jobs and placements",
      needs: ["jobs:export", "placements:export"],
      points: ["On the Jobs or Placements list, search or filter for the ones you want, press Export, then choose Excel (.xlsx) or CSV."],
    },
    {
      heading: "Reports",
      needs: ["reports:read"],
      points: ["More › Reports: choose the dates, press Export, then choose Excel (.xlsx) or CSV."],
    },
  ],
};
