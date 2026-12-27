// Bola's map of HyPlug (1.266.0): every page and every part of Settings, with
// the way there from where the person is. It is read from the app's own menus
// (routes.tsx, settingsNavigation.ts), so a page added there is on it too.
import type { Permission } from "../../../api/client";
import { menu, resolve } from "../../../routes";
import { groupSettings, searchSettings, settingsSearchEntries } from "../../settingsNavigation";
import type { Step, Tour } from "./guideTypes";
import { PAGE_SAYS } from "./pageSays";

/** A place Bola can show: a page, or a part of a Settings page (its heading). */
export type Place = { label: string; href: string; section: string; words: string; group?: string; heading?: string };

const TOP = "#topbar-menu";
const TOOLS = [
  { section: "outlook", label: "Outlook", href: "#/outlook", words: "mail email emails inbox mailbox outlook mail emel" },
  { section: "calendar", label: "Calendar", href: "#/calendar", words: "calendars kalendar diary schedule" },
];
// Other names people use for a page.
const ALSO: Record<string, string> = {
  dashboard: "home|home page|main page|start page", jobs: "job|job list|job orders|kerja", candidates: "candidate|candidate list|calon",
  companies: "company|clients|client list|syarikat", contacts: "contact|contact list", placements: "placement", leads: "job leads|lead",
  reports: "report|laporan|leaderboard|recruiter performance|team performance", import: "imports|import cvs", claims: "claim|expenses|expense claims|my claims",
  outlook: "mail|email|emails|my email|inbox|mailbox|outlook mail|emel", calendar: "calendars|kalendar|diary|full calendar",
  access: "roles|permissions|permission|role permissions|user permissions", bin: "empty bin|trash|recycle bin|restore|deleted|deleted records|undelete",
  backups: "back up|back ups", "cv-templates": "cv logo|logo|cv look|cv layout|upload logo|company logo|agency logo", companion: "companion|extension|linkedin extension|linkedin connection|connect on linkedin|message on linkedin|linkedin message", "settings-lists": "dropdowns|categories|rejection reasons|reasons|languages|sources", industries: "industry list|list of industries|industry",
  "email-connection": "sync calendar|calendar sync|connect calendar", "ai-provider": "set up ai|ai",
  help: "bantuan|help page|guide|guides", settings: "tetapan|setting", account: "account|my account|profile settings",
};

/** And for a part of a page. */
const PART_ALSO: Record<string, string> = {
  "#/account#two-step-sign-in": "two factor|two factor authentication|two factor login|2fa|mfa|two step|two step login|two step verification|authenticator|authenticator app",
  "#/account#email-signature": "signature|sign off", "#/account#your-password": "password", "#/account#booking-hours": "working hours|availability",
};

/** Every place this person may open. */
export function places(permissions: readonly Permission[]): Place[] {
  const may = (href: string, section: string) => resolve(href, permissions).route.section === section;
  const main = menu("main", permissions).flatMap((r) => (r.menu ? [{ section: r.section, label: r.menu.label, href: r.menu.href, words: "" }] : []));
  const groups = groupSettings(menu("settings", permissions));
  const entries = settingsSearchEntries(groups, permissions);
  const settings = groups.flatMap((g) => g.pages.flatMap((r) => (r.menu ? [{ section: r.section, label: r.menu.label, href: r.menu.href, group: g.label,
    words: `${entries.find((e) => e.href === r.menu?.href)?.words ?? ""} ${(ALSO[r.section] ?? "").replaceAll("|", " ")}` }] : [])));
  const parts = entries.flatMap((e) => {
    const page = settings.find((s) => e.href.startsWith(`${s.href}#`));
    return page ? [{ ...page, label: e.label, href: e.href, words: e.words, heading: e.label }] : [];
  });
  return [...main, ...TOOLS.filter((t) => may(t.href, t.section)), { section: "help", label: "Help", href: "#/help", words: "" }, ...settings, ...parts];
}

const pageOf = (hash: string) => (hash.split("?")[0] ?? "").split("#", 2).join("#").replace(/^$/, "#/");
/** Whether this is the page open now (a record's own page is not its list). */
export const isAt = (href: string, hash: string) => pageOf(hash) === pageOf(href);

/** On a phone the pages are under a Menu button (not there on a wider screen). */
const PHONE: Step = { at: { role: "button", name: "Menu", near: ".topbar-tools" }, press: true, maybe: "phone", say: "On a phone, the pages are in this menu." };

/** The way to a place from the page open now, each thing on it opened by Bola; nothing when it is open. */
export function wayTo(place: Place, hash: string, permissions: readonly Permission[]): Step[] {
  if (isAt(place.href, hash)) return [];
  const page = pageOf(place.href);
  if (place.group || place.section === "help") {
    const opened = Boolean(place.group) && resolve(hash, permissions).route.menu?.in === "settings";
    const door: Step[] = opened ? [] : [
      PHONE,
      { at: { role: "fold", name: "Your account", near: ".profile-menu" }, press: true, maybe: true, say: "Your name opens your own menu." },
      { at: { role: "link", name: place.group ? "Settings" : "Help", near: ".profile-list" }, press: true, say: place.group ? "Settings is in here." : "And here is Help." },
    ];
    if (!place.group) return door;
    return [...door,
      { at: { role: "fold", name: place.group, near: ".settings-nav" }, press: true, maybe: true, say: `It is under ${place.group}.` },
      { at: { role: "link", name: pageName(place, permissions), near: ".settings-nav" }, press: true, opens: page, say: `Then ${pageName(place, permissions)}.` }];
  }
  if (TOOLS.some((t) => t.section === place.section)) {
    return [{ at: { role: "link", name: place.label, near: ".topbar-tools" }, press: true, opens: page, say: `${place.label} is up here, on every page.` }];
  }
  const more = menu("main", permissions).find((r) => r.section === place.section)?.menu?.more;
  return [PHONE,
    ...(more ? [{ at: { role: "fold", name: "More pages", near: TOP }, press: true, say: "Under More are the pages used less often." } satisfies Step] : []),
    { at: { role: "link", name: place.label, near: TOP }, press: true, opens: page, say: `${place.label} is in the menu at the top.` }];
}

const pageName = (place: Place, permissions: readonly Permission[]) =>
  menu("settings", permissions).find((r) => r.section === place.section)?.menu?.label ?? place.label;

/** "Where is …": the way there, and what it is for. */
export function placeTour(place: Place, hash: string, permissions: readonly Permission[]): Tour {
  const way = wayTo(place, hash, permissions);
  const says = PAGE_SAYS[place.section] ?? `This is ${place.label}.`;
  const last: Step = place.heading
    ? { at: { role: "setting", name: place.href.split("#")[2] ?? "" }, opens: place.href, say: `Here it is: ${place.heading}.`,
      missing: `This is its page. “${place.heading}” shows here once there is something in it.` }
    : { say: says };
  return { id: `place ${place.href}`, title: place.heading ? `${pageName(place, permissions)} › ${place.label}` : place.label, steps: [...way, last] };
}

const plain = (t: string) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const bare = (t: string) => plain(t).replace(/^(?:(?:the|my|our|your|a|an|to)\s+)+/, "").replace(/(?:\s+(?:page|tab|screen|section|menu|button|icon|please|pls|now|here|in hyplug|at))+$/, "");

/** The place with exactly this name (or another name for it); a page before a part of one. */
export function placeNamed(words: string, permissions: readonly Permission[]): Place | null {
  const one = (t: string) => t.replace(/s$/, ""); // "where is backup" is Backups
  const want = one(bare(words));
  if (!want) return null;
  const all = places(permissions);
  if (want === "setting" || want === "tetapan") return all.find((p) => p.section === "account" && !p.heading) ?? null;
  const named = all.find((p) => !p.heading && [p.label, ...(ALSO[p.section] ?? "").split("|")].some((n) => one(bare(n)) === want));
  // A part of Settings of one word ("Claude", "Uploads") may as well be a person or a company: left to the records.
  return named ?? all.find((p) => (PART_ALSO[p.href] ?? "").split("|").some((n) => n && one(bare(n)) === want))
    ?? (want.includes(" ") ? all.find((p) => p.heading && one(bare(p.label)) === want) : undefined) ?? null;
}

/** Words a how-to question has whatever it asks. */
export const FILLER = /\b(?:how|do|does|can|could|would|will|to|i|we|you|my|our|your|the|a|an|is|are|there|way|want|need|know|please|hyplug|bola|set|up|setup|see|get|turn|on|off|use|make|put|new|it|this|here|where|what|show|me|for|of|in|go|open|find|change|edit|add|update|own|cara|macam|mana|nak|saya|di|kat|from|with|on|by|and|or|be|have|all|create|send|manage|start|install|check|view|who|which|when|does|into|about)\b/g;
// Words so many parts of Settings have that alone they say nothing of which one is meant ("edit a company" is not Company categories).
const COMMON = new Set("candidate candidates company companies contact contacts client clients job jobs role roles cv cvs file files list lists page pages user users person people records field fields".split(" "));
// Said alone, any of several: "edit a template", "upload".
const VAGUE = new Set("template templates upload uploads email emails call calls message messages setting settings name names status date time new".split(" "));

/** The place a how-to question is about, by the search Settings itself has: every word that says which must be there, one of them in its name. */
export function placeAbout(question: string, permissions: readonly Permission[]): Place | null {
  const every = plain(question).replace(FILLER, " ").split(" ").filter(Boolean);
  const named = placeNamed(every.join(" "), permissions);
  // A list's own name alone ("set up a job") may be the making of one; "see reports" is the page.
  if (named && (named.group || !COMMON.has(plain(named.label)))) return named;
  const telling = every.filter((w) => !COMMON.has(w));
  if (telling.join(" ").length < 4 || telling.every((w) => VAGUE.has(w))) return null;
  const all = places(permissions).filter((p) => p.group);
  return theOne(all, every.join(" "), true) ?? theOne(all, telling.join(" "), false);
}

/** The best match, when one of the words is in its name; byName false: only in the other names people use for a page ("restore a deleted candidate" is the Bin). */
function theOne(all: Place[], words: string, byName: boolean): Place | null {
  const found = searchSettings(all.map((p) => ({ label: p.label, href: p.href, group: p.group ?? "", words: p.words })), words)[0];
  const place = found && all.find((p) => p.href === found.href);
  if (!place) return null;
  const label = plain(`${byName ? place.label : ""} ${place.heading ? "" : (ALSO[place.section] ?? "").replaceAll("|", " ")}`).split(" ");
  return words.split(" ").some((w) => w.length > 3 && !COMMON.has(w) && label.some((l) => l.startsWith(w) || w.startsWith(l) && l.length > 3)) ? place : null;
}

/** A walk along the top bar: every page this person has, one after another. */
export function aroundTour(permissions: readonly Permission[]): Tour {
  const main = menu("main", permissions);
  const tools = places(permissions).filter((p) => TOOLS.some((t) => t.section === p.section));
  return {
    id: "around", title: "A look around HyPlug",
    steps: [
      { say: "Hi, I'm Bola, and I look after HyPlug. Let me show you around. Press Next to go on, or Stop whenever you like." },
      PHONE,
      ...main.filter((r) => !r.menu?.more).map((r): Step => ({ at: { role: "link", name: r.menu?.label ?? "", near: TOP }, maybe: true, say: PAGE_SAYS[r.section] ?? "" })),
      ...(main.some((r) => r.menu?.more) ? [{ at: { role: "fold", name: "More pages", near: TOP }, maybe: true,
        say: `Under More: ${main.filter((r) => r.menu?.more).map((r) => r.menu?.label ?? "").join(", ")}.` } satisfies Step] : []),
      { at: { role: "list", name: "Search everything", near: ".topbar" }, say: "Search everything: a name, a company, a job, an email or a phone. Ctrl and K brings you here from any page." },
      ...tools.map((t): Step => ({ at: { role: "link", name: t.label, near: ".topbar-tools" }, maybe: true, say: PAGE_SAYS[t.section] ?? "" })),
      { at: { role: "fold", name: "Your account", near: ".profile-menu" }, maybe: true, say: "Your name opens your account, Settings, Help and Sign out." },
      { say: "That's HyPlug. Ask me \"how do I…\" about anything, and I'll fly there and show you." },
    ],
  };
}
