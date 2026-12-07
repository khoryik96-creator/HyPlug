import { describe, expect, it } from "vitest";

import type { Permission } from "../api/client";
import { ROUTES, menu } from "../routes";
import { groupSettings, searchSettings, settingsGroups, settingsSearchEntries } from "./settingsNavigation";

const entriesFor = (permissions: Permission[]) => settingsSearchEntries(groupSettings(menu("settings", permissions)), permissions);

describe("Settings navigation", () => {
  it("places every Settings route in one group, including alternate routes for one section", () => {
    const expected = [...new Set(ROUTES.filter((route) => route.menu?.in === "settings").map((route) => route.section))];
    expect(settingsGroups.flatMap((group) => group.sections).sort()).toEqual(expected.sort());
  });

  it("ranks plain-language matches and links to the right subsection", () => {
    const entries = entriesFor(["settings:manage", "emails:send", "calendars:use", "intake:create"]);
    const href = (query: string) => searchSettings(entries, query)[0]?.href;
    expect(href("who can see salary?")).toBe("#/settings/salary#salary-in-emails");
    expect(href("How do I connect Outlook?")).toBe("#/email-connection#connect-email");
    expect(href("calendar")).toBe("#/calendar");
    expect(href("upload CVs")).toBe("#/import");
    expect(href("nonsense")).toBeUndefined();
  });

  it("finds the AI usage page by cost, tokens and limit, for those who may see it", () => {
    const entries = entriesFor(["aiusage:read", "aiproviders:manage"]);
    for (const query of ["AI cost", "tokens", "AI limit", "usage", "monthly AI spend"]) {
      expect(searchSettings(entries, query)[0]?.href, query).toBe("#/settings/ai-usage");
    }
    expect(groupSettings(menu("settings", ["aiusage:read"])).find((g) => g.label === "System & integrations")?.pages.map((p) => p.section)).toEqual(["ai-provider", "ai-usage", "companion"]);
    expect(searchSettings(entriesFor([]), "AI cost")).toEqual([]);
  });

  it("finds the audit log under Team & agency by history, who changed and who saw salary", () => {
    const entries = entriesFor(["auditlog:read", "settings:manage", "identity.team:manage", "identity.roles:manage", "privacy:manage"]);
    for (const query of ["audit", "history", "who changed", "log", "salary views", "who saw salary"]) {
      expect(searchSettings(entries, query)[0]?.href, query).toBe("#/settings/audit-log");
    }
    expect(searchSettings(entries, "who can see salary?")[0]?.href, "the salary settings stay first").toBe("#/settings/salary#salary-in-emails");
    expect(groupSettings(menu("settings", ["auditlog:read", "settings:manage", "identity.team:manage", "identity.roles:manage", "privacy:manage"]))
      .find((g) => g.label === "Team & agency")?.pages.map((p) => p.section)).toEqual(["settings", "team", "access", "privacy", "audit-log"]);
    expect(searchSettings(entriesFor([]), "audit")).toEqual([]);
  });

  it("finds mandatory fields for contacts and companies too", () => {
    const entries = entriesFor(["settings:manage"]);
    for (const query of ["mandatory contact fields", "required company fields"]) {
      expect(searchSettings(entries, query)[0]?.href, query).toBe("#/settings#mandatory-fields");
    }
  });

  it("only indexes permitted Settings pages and usable feature shortcuts", () => {
    const entries = entriesFor([]);
    expect(entries.filter(({ href }) => !href.slice(1).includes("#")).map(({ href }) => href)).toEqual(["#/account", "#/my-dropdowns", "#/ai-provider", "#/companion", "#/help"]);
    expect(searchSettings(entries, "who can see salary")).toEqual([]);
    expect(searchSettings(entries, "Outlook Mail")).toEqual([]);
    expect(searchSettings(entries, "upload CVs")).toEqual([]);
    expect(searchSettings(entriesFor(["emails:send"]), "Outlook Mail")[0]?.href).toBe("#/outlook");
    expect(searchSettings(entries, "help")[0]?.href, "the help, for everyone").toBe("#/help");
  });

  it("finds the company's own dropdowns by name or option, for those who may edit them (1.143.0)", () => {
    const lists = [
      { name: "screening_call", label: "Screening call", options: [{ label: "Interested" }, { label: "Not reachable" }] },
      { name: "notice_period", label: "Notice period", options: [{ label: "Immediate" }, { label: "1 month" }] },
      { name: "candidate_source", label: "Candidate source", options: [{ label: "LinkedIn" }, { label: "JobStreet" }] },
      { name: "industry", label: "Industry", options: [{ label: "FMCG" }] },
    ] as unknown as Parameters<typeof settingsSearchEntries>[2];
    const pages = (permissions: Permission[]) => groupSettings(menu("settings", permissions));
    const entries = settingsSearchEntries(pages(["settings:manage"]), ["settings:manage"], lists);
    const first = (query: string) => searchSettings(entries, query)[0];
    expect(first("screening")).toMatchObject({ label: "Screening call", href: "#/settings/lists#screening-call", group: "Dropdowns & categories" });
    expect(first("change notice period")?.href).toBe("#/settings/lists#notice-period");
    expect(first("jobstreet")?.href, "found by an option").toBe("#/settings/lists#candidate-source");
    expect(entries.some((e) => e.label === "Industry"), "industries have their own page").toBe(false);
    expect(new Set(entries.map((e) => e.href)).size, "each listed once").toBe(entries.length);
    expect(settingsSearchEntries(pages(["settings:read"]), ["settings:read"], lists).some((e) => e.label === "Screening call"), "only where the lists can be edited").toBe(false);
  });
});
