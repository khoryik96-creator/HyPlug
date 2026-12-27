import type { Permission, Schemas } from "../api/client";
import { resolve, type Route } from "../routes";
import { settingsParts } from "./settingsIndex";
import { settingSlug } from "./useSettingsAnchor";

export const settingsGroups = [
  { label: "My settings", sections: ["account", "settings-bola", "my-dropdowns"] },
  { label: "Recruiting setup", sections: ["settings-stages", "settings-lists", "industries", "settings-salary", "cv-templates"] },
  { label: "Email & scheduling", sections: ["email-connection", "email-templates", "whatsapp-templates", "booking-calendars", "automations"] },
  { label: "Team & agency", sections: ["settings", "team", "access", "privacy", "audit-log"] },
  { label: "Finance", sections: ["invoicing", "settings-targets", "settings-claims-storage"] },
  { label: "System & integrations", sections: ["integrations", "jobadder-import", "ai-provider", "ai-usage", "companion", "system", "problems", "backups", "merged-candidates", "bin"] },
];

const aliases: Record<string, string> = {
  account: "profile personal preferences change password signature",
  "my-dropdowns": "my options presets personal choices",
  "settings-stages": "pipeline recruitment workflow stage templates applied screening interview offer",
  "settings-lists": "dropdown options candidate source job types company categories contact roles benefits expense claim types",
  industries: "industry subindustry subindustries taxonomy edit rename",
  "settings-salary": "compensation pay fixed monthly package breakdown screening bonus allowance epf",
  "cv-templates": "format resume résumé CV Studio document styling",
  "email-connection": "connect outlook microsoft gmail google SMTP mailbox inbox sign in login OAuth Entra application registration",
  "email-templates": "candidate email messages banner canned replies",
  "whatsapp-templates": "whatsapp chat message text phone ask for an updated CV follow up introduce a role my own personal private saved",
  "booking-calendars": "team interview availability scheduling bookings calendar",
  automations: "rules automatic workflow reminders email triggers",
  settings: "agency name branding required fields",
  team: "invite users staff teammates recruiter onboarding",
  access: "permissions user access admin roles visibility",
  privacy: "privacy consent retention data deletion do not contact",
  "audit-log": "audit history who changed log changes activity salary views who saw salary viewed",
  invoicing: "invoice billing placement fees finance",
  "settings-targets": "activity targets KPI goals calls CVs sent interviews placements recruiter revenue forecast pipeline weights",
  "settings-claims-storage": "receipt files scans expenses claim uploads OneDrive Google Drive Dropbox",
  integrations: "connections API service webhooks third party",
  "jobadder-import": "JobAdder MigratorX migration migrate import send to HyPlug code archive old ATS make live release sort contacts",
  "ai-provider": "AI assistant model API key OpenAI Claude DeepSeek",
  "settings-bola": "Bola assistant ball orb look looks colour color design theme trail aurora",
  "ai-usage": "AI cost costs tokens limit monthly usage spend budget prices billing allowance",
  companion: "browser extension LinkedIn CV profile import",
  system: "configuration uptime application status background jobs retries",
  problems: "errors bugs crashes crashed broken page server error report helper copy issues",
  backups: "database restore export data backup recovery",
  "merged-candidates": "undo merge merged duplicate candidates put back unmerge",
  bin: "recycle trash deleted records restore",
};

const features = [
  { section: "outlook", label: "Outlook Mail", href: "#/outlook", words: "inbox messages drafts forwarding schedule mail reply" },
  { section: "calendar", label: "Calendar", href: "#/calendar", words: "day week month agenda events outlook calendar dock" },
  { section: "import", label: "Import profiles", href: "#/import", words: "upload CV CVs resume resumes bulk parse documents create candidates", permission: "intake:create" },
  { section: "help", label: "Help", href: "#/help", words: "help guide how to question support getting started checklist" },
] satisfies { section: string; label: string; href: string; words: string; permission?: Permission }[];

export function groupSettings(pages: Route[]) {
  const ungrouped = new Set(pages);
  const groups = settingsGroups.map(({ label, sections }) => {
    const links = sections.flatMap((section) => pages.filter((route) => route.section === section));
    for (const link of links) ungrouped.delete(link);
    return { label, pages: links };
  });
  return [...groups, { label: "Other settings", pages: [...ungrouped] }].filter((group) => group.pages.length);
}

type SearchEntry = { label: string; href: string; group: string; words: string };

/**
 * The company's own dropdown lists ("Screening call", "Notice period"...), found
 * by name or by any of their options, each linking to its editor on the page.
 * Industries have their own page, so they are not listed here.
 */
function listEntries(lists: readonly Pick<Schemas["FieldList"], "name" | "label" | "options">[], href: string, group: string): SearchEntry[] {
  return lists.filter((list) => list.name !== "industry").map((list) => ({
    label: list.label,
    href: `${href}#${settingSlug(list.label)}`,
    group,
    words: `dropdown list options choices ${list.options.map((option) => option.label).join(" ")}`,
  }));
}

export function settingsSearchEntries(groups: ReturnType<typeof groupSettings>, permissions: readonly Permission[],
  lists: readonly Pick<Schemas["FieldList"], "name" | "label" | "options">[] = []): SearchEntry[] {
  const settings = groups.flatMap(({ label: group, pages }) => pages.flatMap(({ section, menu }) => {
    if (!menu) return [];
    return [
      { label: menu.label, href: menu.href, group, words: aliases[section] ?? "" },
      ...(settingsParts[section] ?? []).filter(({ needs }) => !needs || permissions.includes(needs)).map(({ label, words, anchor }) => ({ label, href: `${menu.href}#${anchor ?? settingSlug(label)}`, group: menu.label, words })),
    ];
  }));
  const listsPage = groups.flatMap((g) => g.pages).find((route) => route.section === "settings-lists")?.menu;
  const unique = new Map([...settings, ...(listsPage ? listEntries(lists, listsPage.href, listsPage.label) : [])].map((entry) => [entry.href, entry]));
  return [
    ...unique.values(),
    ...features.filter((feature) =>
      (!feature.permission || permissions.includes(feature.permission)) &&
      resolve(feature.href, permissions).route.section === feature.section
    ).map((feature) => ({ ...feature, group: "Features" })),
  ];
}

const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const stopWords = new Set("a an i me my can could how do where what who which want to the for in and with is edit change add update find".split(" "));

export function searchSettings(entries: SearchEntry[], query: string) {
  const phrase = normalize(query);
  if (!phrase) return [];
  const tokens = [...new Set(phrase.split(" ").filter((token) => !stopWords.has(token)))];
  if (!tokens.length) return [];
  return entries.flatMap((entry) => {
    const label = normalize(entry.label);
    const labelWords = label.split(" ");
    const keywords = normalize(`${entry.words} ${entry.group}`).split(" ");
    let score = label === phrase ? 100 : label.startsWith(phrase) ? 30 : 0;
    for (const token of tokens) {
      if (labelWords.includes(token)) score += 5;
      else if (labelWords.some((word) => word.startsWith(token))) score += 3;
      else if (keywords.includes(token)) score += 2;
      else if (keywords.some((word) => word.startsWith(token))) score += 1;
      else return [];
    }
    return [{ entry, score }];
  }).sort((a, b) => b.score - a.score).map(({ entry }) => entry);
}
