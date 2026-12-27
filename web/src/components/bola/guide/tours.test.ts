import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { Permission } from "../../../api/client";
import { menu, ROUTES } from "../../../routes";
import type { Step } from "./guideTypes";
import { PAGE_SAYS } from "./pageSays";
import { aroundTour, places, placeTour } from "./places";
import { showAsk } from "./guideAsk";
import { TOURS } from "./tours";

const SRC = join(process.cwd(), "src");
const screens = (dir: string): string => readdirSync(dir, { withFileTypes: true }).map((f) => (f.isDirectory()
  ? (f.name === "guide" || f.name === "help" ? "" : screens(join(dir, f.name)))
  : /\.tsx?$/.test(f.name) && !/\.test\.|[Ff]ixture/.test(f.name) ? readFileSync(join(dir, f.name), "utf8") : "")).join("\n");
const APP = screens(SRC);
const OWNER = [...new Set(ROUTES.flatMap((r) => [r.permission, r.orPermission]).concat(TOURS.flatMap((t) => t.needs ?? [])))].filter((p): p is Permission => Boolean(p));

/** As a screen writes it: between tags, quoted, or begun and then filled in ("Move ${name} on …"). */
const written = (name: string) => {
  const words = name.replace(/^\*|\s*\*$/g, "");
  return [`>${words}`, `"${words}`, `\`${words}`, `'${words}`, ` ${words}<`, ` ${words}\n`].some((s) => APP.includes(s));
};
// Put together on the screen: a word and a field's name, or a list's ("Change" + "current salary", "Export" + "candidates").
const PUT_TOGETHER: Record<string, string[]> = {
  "Change current salary": ["`${", "current salary"], "Add current salary": ["`${", "current salary"], "Change expected salary": ["expected salary"], "Add expected salary": ["expected salary"],
  "Look up *": ["Look up ${"], "Meaning": ["Meaning"], "Export candidates": ["Export ${", '"candidates"'], "≈ Meaning": ["≈"], "Export jobs": ["Export ${"], "Export companies": ["Export ${"], "Export contacts": ["Export ${"],
  "Export placements": ["Export ${", '"placements"'], "Export reports": ["Export ${", '"reports"'], "Stages: *": ["Stages: {"],
  "Save the internal interview": ["Save the ${", "internal interview"], "Speak the note": ["Speak ${", '"the note"'], "Add a certification": ["Add ${meta.one", 'one: "certification"'],
  "Owner of this candidate": ["Owner of this ${", '"candidate"'], "Owner of this job": ["Owner of this ${", '"job"'], "Owner of this company": ["Owner of this ${", '"company"'], "Owner of this contact": ["Owner of this ${", '"contact"'],
};

describe("Bola's tutorials", () => {
  it("name only what the app still has (a button renamed: change the tutorial with it)", () => {
    const gone = TOURS.flatMap((t) => t.steps.flatMap((s) => ("at" in s && s.at && s.at.role !== "record" ? [s.at.name].flat() : [])
      .filter((n) => !(PUT_TOGETHER[n]?.every((part) => APP.includes(part)) ?? written(n))).map((n) => `${t.id}: ${n}`)));
    expect(gone).toEqual([]);
  });

  it("each answer their own title, and are sure of it", () => {
    const wrong = TOURS.flatMap((t) => {
      const asked = showAsk(`how do I ${t.title}?`, "#/", OWNER);
      return asked?.id === t.id && !asked.unsure ? [] : [`${t.title}: ${asked?.id ?? "nothing"}${asked?.unsure ? ", unsure" : ""}`];
    });
    expect(wrong).toEqual([]);
  });

  it("only open things by themselves: what sends, saves, makes or deletes is left to the person", () => {
    for (const t of TOURS) {
      const steps = t.steps.filter((s): s is Step => !("way" in s));
      for (const s of steps.filter((x) => x.press)) {
        expect(s.at?.near ?? "", `${t.id}: a form's own button`).not.toMatch(/form/);
        for (const n of [s.at?.name ?? ""].flat()) expect(n, t.id).not.toMatch(/^(?:send|save|\+ save|delete|remove|merge|invite|format cv|format again|make|add note|record|move|sign|connect|enable|turn)/i);
      }
      expect(steps.at(-1)?.press, `${t.id} ends by showing something`).toBeUndefined();
      expect(t.steps.every((s) => s.say.length > 0 && s.say.length <= 170), `${t.id}: short enough to read in passing`).toBe(true);
    }
    expect(new Set(TOURS.map((t) => t.id)).size).toBe(TOURS.length);
  });
});

describe("Bola's map of HyPlug", () => {
  it("knows every page in the menus: a new page needs its sentence in pageSays.ts", () => {
    const sections = [...new Set(ROUTES.filter((r) => r.menu).map((r) => r.section))];
    expect(sections.filter((s) => !PAGE_SAYS[s])).toEqual([]);
    expect(Object.keys(PAGE_SAYS).filter((s) => !ROUTES.some((r) => r.section === s)), "no longer a page").toEqual([]);
  });

  it("has a way to every page and every part of Settings, for whoever may open it", () => {
    const all = places(OWNER);
    expect(all.length).toBeGreaterThan(90);
    for (const p of all) expect(placeTour(p, "#/jobs/jo_1", OWNER).steps.length, p.href).toBeGreaterThan(1);
    for (const r of menu("settings", OWNER)) expect(all.some((p) => p.href === r.menu?.href), r.section).toBe(true);
    const theirs = places(["candidates:read"]).map((p) => p.section);
    expect(["audit-log", "ai-usage", "leads", "reports", "calendar", "outlook"].filter((s) => theirs.includes(s))).toEqual([]);
  });

  it("walks along the top bar with only the pages this person has", () => {
    const names = (p: Permission[]) => aroundTour(p).steps.map((s) => s.at?.name).filter(Boolean);
    expect(names(OWNER)).toEqual(expect.arrayContaining(["Dashboard", "Leads", "More pages", "Search everything", "Calendar"]));
    expect(names([])).not.toContain("Leads");
    // On a phone the pages are in a closed menu: opened first, or none of them would be shown.
    expect(names(OWNER).indexOf("Menu")).toBe(0);
  });
});
