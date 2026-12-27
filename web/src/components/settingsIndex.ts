// What Settings search can find inside each settings page: every heading the
// page shows, with the words of the fields under it (1.143.0). A result jumps
// to its heading by name (useSettingsAnchor's findSetting), opening the fold it
// is in, so a part needs no id of its own. Dropdown lists come from the
// company's own lists instead (settingsNavigation's listEntries).
//
// A new heading on a settings page belongs here too:
// settingsIndex.test.ts checks that every heading those pages write is listed.

import type { Permission } from "../api/client";

/** A part of a settings page: its heading as shown, other words people may search for, and what is needed to see it on a page others open too. */
export type SettingsPart = { label: string; words: string; anchor?: string; needs?: Permission };

const part = (label: string, words = "", anchor?: string): SettingsPart => ({ label, words, ...(anchor ? { anchor } : {}) });

export const settingsParts: Record<string, SettingsPart[]> = {
  account: [
    part("Notifications", "alerts notify bell email me reminders"),
    part("Booking hours", "time zone gap around meetings earliest booking bookable days ahead availability working hours"),
    part("Your calendar", "calendar address ics subscribe feed outlook google apple"),
    part("Calendar feed: where to find it", "calendar ics subscribe outlook google apple add", "where-to-find-it"),
    part("Email signature", "signature sign off banner upload logo"),
    part("Your password", "password change current new reset"),
    part("Two-step sign-in", "2FA two factor MFA OTP authenticator code security"),
  ],
  "my-dropdowns": [
    part("Countries", "favourite favorite countries always on top pinned"),
    part("Specialization", "favourite specialisation always on top pinned"),
    part("IT skills", "favourite skills always on top pinned"),
    part("Professional certifications", "favourite certificates always on top pinned"),
    part("Industries", "favourite industry always on top pinned"),
  ],
  "settings-stages": [
    part("Categories", "pipeline stage categories groups kinds"),
    part("Standard stages", "default stages screening interview offer placed rejected"),
  ],
  "settings-lists": [
    part("Dropdowns", "all dropdown lists options choices"),
    part("Company categories", "signed client prospect VIP colour"),
    part("Contact roles", "hiring manager HR contact colour categories"),
    part("Company benefits template", "benefit client perks pre offer process steps"),
    part("Expense claims", "receipt and claim types dropdown options"),
  ],
  industries: [
    part("Your taxonomy", "search catalogue industry subindustry groups"),
  ],
  "settings-salary": [
    part("Salary in emails", "see salary compensation visibility sent email roles"),
    part("Salary calculation", "salary formula fixed bonus basis rounding allowances monthly equivalent screening breakdown"),
  ],
  "email-connection": [
    part("Your mailbox", "connected mailbox account disconnect"),
    part("Connect email", "outlook gmail microsoft google sign in"),
    part("Microsoft and Google apps", "app registration client id secret Entra Azure Google Cloud OAuth"),
  ],
  automations: [
    part("Automation rules", "when if then trigger condition action emails of new automations", "when-if-then"),
    part("Automations to approve", "approve waiting pending review", "to-approve"),
    part("Log", "automation runs history results"),
  ],
  settings: [
    part("Agency", "agency name company branding CV file names"),
    part("New candidates", "new candidate defaults owner"),
    part("Mandatory fields", "require required candidate job contact company fields information candidates jobs contacts companies"),
  ],
  team: [
    part("Teams", "team groups members"),
    part("Invite someone", "invite add user email name role new recruiter"),
  ],
  access: [
    part("Two-step sign-in", "2FA two factor MFA require remember browser days"),
    part("Which candidates they see", "candidate visibility own all candidates roles"),
  ],
  privacy: [
    part("Open requests", "PDPA data subject access deletion correction request"),
    part("Withdrew consent", "consent withdrawn do not contact"),
    part("Recently closed", "closed done requests PDPA"),
  ],
  invoicing: [
    part("The invoice", "bank details number prefix next invoice number tax fee line footer"),
    part("The email", "invoice email subject message sent PDF attachment"),
    part("Fields", "invoice placeholders merge fields"),
    part("Preview", "invoice preview sample"),
  ],
  "settings-targets": [
    part("Activity targets", "KPI goals calls CVs sent interviews placements recruiter"),
    part("Revenue forecast", "forecast pipeline weights probability revenue"),
  ],
  "settings-claims-storage": [
    part("Account", "storage account connect OneDrive Google Drive Dropbox"),
    part("Folders", "top folder receipts location"),
    part("Uploads", "receipt uploads waiting failed retry"),
    part("Setting up the apps", "app registration client id secret"),
  ],
  integrations: [
    part("Apollo", "enrich contacts emails phone numbers"),
    part("API keys", "API key token acts as"),
    part("Webhooks", "webhook address URL"),
    part("Events", "webhook events"),
  ],
  "ai-provider": [
    part("In use", "current active AI provider"),
    part("DeepSeek", "model API key"),
    part("Claude", "Anthropic model API key"),
    part("ChatGPT", "OpenAI GPT model API key"),
    part("Qwen", "Alibaba model API key"),
  ],
  "ai-usage": [
    part("Limit and prices", "monthly limit tokens warn at currency price per 1M tokens in out"),
    part("Daily and per-feature limits", "daily limit all features tokens"),
  ],
  companion: [
    part("Install it", "install Chrome Edge extension store add"),
    part("Or load it by hand", "load unpacked zip download developer mode"),
  ],
  system: [
    part("Backups", "backup status last backup"),
    part("Paid AI", "AI spend paid providers"),
    part("Background jobs", "jobs queue retries failed"),
    part("Failed jobs", "failed background jobs errors", "failed"),
  ],
  "settings-bola": [
    part("How Bola looks", "Bola ball orb look colour color design theme trail aurora northern lights silk liquid pearl classic"),
    part("Bola's size", "Bola ball orb size large larger big bigger small smaller slider gauge"),
    { ...part("What Bola learned", "Bola corrections thumbs up down feedback ratings delete teach learns"), needs: "assistant.lessons:manage" },
  ],
  problems: [
    part("New since", "new problems errors crashes since this version update copy for the helper"),
    part("Seen before", "older problems errors earlier versions"),
  ],
};
