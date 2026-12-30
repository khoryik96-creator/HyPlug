// Which Help topics cover each part of docs/features.md (1.242.0): Bola
// answers how-to questions from Help alone, so a part of HyPlug with no topic
// is one Bola cannot explain. A new "## " heading in docs/features.md must be
// mapped here (featureCoverage.test.ts): to the topics that cover it, or to
// why none does.

/** A heading of docs/features.md: the Help topic ids that cover it, or why none does. */
export const FEATURE_HELP: Record<string, readonly string[] | { none: string }> = {
  "Candidates": ["add-candidates", "candidate-page", "search", "screen"],
  "AI assistant": ["ai", "bola"],
  "CV vs job match": ["ai"],
  "Companies and contacts": ["companies-contacts"],
  "Job ads puller": ["leads"],
  "Jobs, pipeline, interviews, matching": ["jobs-pipeline", "interviews-calendar"],
  "Booking links (a small Calendly of our own)": ["interviews-calendar"],
  "Client shortlist links": ["jobs-pipeline"],
  "Offers": ["offers-placements"],
  "Placements and fees": ["offers-placements"],
  "Automations": ["automations"],
  "Folders": ["folders", "views"],
  "Notes and activity": ["candidate-page", "notes", "notifications"],
  "Audit log and who was shown a salary": ["team-roles"],
  "Import": ["add-candidates"],
  "Dashboard": ["reports"],
  "Reports": ["reports", "forecast", "exports"],
  "Market map": { none: "not in Help yet: a tab on each job" },
  "Interview insights": { none: "not in Help yet: a tab on each job" },
  "Data protection (PDPA)": ["team-roles"],
  "Filling in forms": { none: "how forms behave; nothing to learn to do" },
  "The top bar and page widths": ["screen", "whats-new", "getting-started"],
  "Main settings": ["team-roles", "your-account"],
  "API documentation": { none: "for developers, not recruiters" },
  "User access": ["team-roles"],
  "Agency and in-house, own team and SaaS": { none: "how HyPlug is set up for a company, not something recruiters do" },
  "On a phone": { none: "the same screens, laid out for a phone" },
  "Calendar and Outlook": ["interviews-calendar"],
  "Expense claims": ["claims"],
  "Outlook Mail": ["emails"],
  "Notes without Kind, a call's parts as tabs, coloured circles for contacts and companies": ["candidate-page", "companies-contacts"],
};

/** A heading as FEATURE_HELP keys it: without its number, ✅ or 🟡, version and "(off until …)". */
export function featureKey(heading: string): string {
  return heading.replace(/^##\s+/, "")
    .replace(/^[\d.,\s]+(?=\p{L})/u, "")
    .replace(/[✅🟡]/gu, "")
    .replace(/\((?:\d+\.\d+\.\d+[^)]*|off until[^)]*)\)/g, "")
    .replace(/\s+/g, " ").trim();
}
