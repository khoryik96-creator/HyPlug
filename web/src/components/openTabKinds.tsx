// The four kinds of record a tab can be (components/OpenTabs.tsx): their
// names, their list, and the small line icon that starts their group on the
// strip, drawn in the kind's colour (the CSS sets it: .kind-<kind>).
import type { ReactNode } from "react";

import type { TabKind } from "./openRecords";

const Icon = ({ children }: { children: ReactNode }) => (
  <svg className="open-tab-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>
);

export const KIND: Record<TabKind, { word: string; plural: string; list: string; icon: ReactNode }> = {
  // A person.
  candidate: { word: "Candidate", plural: "Candidates", list: "#/candidates", icon: <Icon><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></Icon> },
  // A person's card: someone at a client.
  contact: { word: "Contact", plural: "Contacts", list: "#/contacts",
    icon: <Icon><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="11" r="2.2" /><path d="M5.8 16.5c.6-1.6 1.7-2.4 3.2-2.4s2.6.8 3.2 2.4M15 10h3M15 13.5h3" /></Icon> },
  // A building.
  company: { word: "Company", plural: "Companies", list: "#/companies", icon: <Icon><path d="M4 21V5l8-3v19M12 9h8v12M8 8h1M8 12h1M8 16h1M16 13h1M16 17h1" /></Icon> },
  // A briefcase.
  job: { word: "Job", plural: "Jobs", list: "#/jobs", icon: <Icon><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5h6v2" /></Icon> },
};
export const ORDER = Object.keys(KIND) as TabKind[];
