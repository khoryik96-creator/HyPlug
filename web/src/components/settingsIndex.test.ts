import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { Permission } from "../api/client";
import { menu } from "../routes";
import { settingsParts } from "./settingsIndex";
import { groupSettings, searchSettings, settingsSearchEntries } from "./settingsNavigation";
import { settingSlug } from "./useSettingsAnchor";

// The files that draw the settings pages' parts. A heading added to one of
// them must be findable in Settings search (settingsIndex.ts), else this fails.
const SETTINGS_FILES = [
  "components/Notifications.tsx", "components/BookingHours.tsx", "components/EmailSignature.tsx", "components/TwoStep.tsx",
  "pages/MyDropdowns.tsx", "pages/StageTemplates.tsx", "pages/Settings.tsx", "pages/Industries.tsx",
  "components/SalaryCalculationSettings.tsx", "pages/EmailConnection.tsx", "components/MailApps.tsx", "pages/Automations.tsx",
  "pages/Team.tsx", "pages/Access.tsx", "pages/Privacy.tsx", "pages/Invoicing.tsx", "pages/TargetSettings.tsx",
  "pages/ClaimsStorage.tsx", "pages/Integrations.tsx", "components/ApolloIntegration.tsx", "components/ApiKeys.tsx",
  "components/Webhooks.tsx", "pages/AiProvider.tsx", "pages/aiUsage/LimitForm.tsx", "pages/aiUsage/ExtraLimits.tsx",
  "pages/Companion.tsx", "pages/System.tsx", "components/PaidAi.tsx", "pages/Problems.tsx", "pages/BolaSettings.tsx", "components/bola/look/BolaLookPicker.tsx",
];

/** Headings of questions asked on the page, not parts of it. */
const DIALOGS = new Set(["Delete"]);

/** The headings a file writes as plain text: <h3>Booking hours</h3>, <summary>Dropdowns</summary>. */
function headingsIn(file: string): string[] {
  const source = readFileSync(join(__dirname, "..", file), "utf8");
  return [...source.matchAll(/<(h3|h4|summary|legend)(?:\s[^>{]*)?>\s*([^<{]*[A-Za-z][^<{]*?)\s*[<{]/g)].map((m) => (m[2] ?? "").trim());
}

const everyone: Permission[] = ["settings:manage", "settings.backups:manage", "emails:send", "emails.apps:manage", "automations:read",
  "identity.team:manage", "identity.roles:manage", "privacy:manage", "auditlog:read", "placements:read", "reports.settings:manage",
  "claims.storage:manage", "integrations:manage", "aiproviders:manage", "aiusage:read", "pipeline.templates:manage",
  "cvformats:create", "scheduling.team:read", "bin:manage", "notifications:read", "problems:read", "assistant:use", "assistant.lessons:manage"];
const entries = settingsSearchEntries(groupSettings(menu("settings", everyone)), everyone);

describe("Settings search index", () => {
  it("lists every heading the settings pages write, so each can be searched for", () => {
    // As a link finds its heading: the same words, or the start of them ("Or load it by hand" for "... from the download").
    const anchors = entries.map((e) => e.href.split("#")[2]).filter(Boolean);
    const found = (heading: string) => anchors.some((a) => settingSlug(heading) === a || settingSlug(heading).startsWith(`${a}-`));
    const missing = SETTINGS_FILES.flatMap((file) => headingsIn(file).filter((h) => !DIALOGS.has(h) && !found(h)).map((h) => `${file}: ${h}`));
    expect(missing).toEqual([]);
  });

  it("finds each part by its own heading, linking to it on its page", () => {
    for (const [section, parts] of Object.entries(settingsParts)) {
      const page = entries.find((e) => !e.href.slice(1).includes("#") && searchSettings(entries, e.label).length && e.href === menu("settings", everyone).find((r) => r.section === section)?.menu?.href);
      for (const { label } of parts) {
        const hits = searchSettings(entries, label).map((e) => e.href);
        expect(hits.some((href) => page && href.startsWith(`${page.href}#`)), `${section}: ${label}`).toBe(true);
      }
    }
  });
});
