// Help names places as the app's menus do (1.242.0): Bola gives these names
// to recruiters word for word, so "Settings › X" must be a page in the
// Settings menu and "Settings › X › Y" a heading on that page.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { settingsParts } from "../components/settingsIndex";
import { ROUTES } from "../routes";
import { HELP_TOPICS } from "./topics";

const SETTINGS = ROUTES.flatMap((r) => (r.menu?.in === "settings" ? [{ label: r.menu.label, section: r.section }] : []));

/** The longest of the labels that the text starts with, as a whole name (not "Bin" of "Binder"). */
const named = <T extends { label: string }>(text: string, choices: readonly T[]) =>
  choices.filter((c) => text.startsWith(c.label) && !/^[\p{L}\d]/u.test(text.slice(c.label.length)))
    .sort((a, b) => b.label.length - a.label.length)[0];

/** Every menu path in a sentence that names no real place, with why. */
function wrongPlaces(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/Settings › /g)) {
    const rest = text.slice((m.index) + m[0].length);
    const page = named(rest, SETTINGS);
    if (!page) { out.push(`"Settings › ${rest.slice(0, 30)}": no such page in the Settings menu`); continue; }
    const after = rest.slice(page.label.length);
    if (!after.startsWith(" › ")) continue;
    const parts = settingsParts[page.section] ?? [];
    if (!named(after.slice(3), parts)) out.push(`"Settings › ${page.label} › ${after.slice(3, 33)}": no such heading on ${page.label}`);
  }
  return out;
}

const sentences = HELP_TOPICS.flatMap((t) => t.sections.flatMap((s) => [s.heading, ...s.points].map((text) => ({ where: `${t.id}: ${s.heading}`, text }))));

describe("Help's menu paths", () => {
  it("knows a right path from a wrong one", () => {
    expect(wrongPlaces("Settings › Your account › Email signature: write it.")).toEqual([]);
    expect(wrongPlaces("Settings › Roles and access can change this.")).toEqual([]);
    expect(wrongPlaces("Settings › Team › invite: their name")).toHaveLength(1);
    expect(wrongPlaces("Settings › System › Problems lists")).toHaveLength(1);
    expect(wrongPlaces("Settings › Billing")).toHaveLength(1);
  });

  it("names only pages of the Settings menu, and headings on them", () => {
    const wrong = sentences.flatMap(({ where, text }) => wrongPlaces(text).map((w) => `${where}: ${w}`));
    expect(wrong).toEqual([]);
  });
});

describe("Help's text, as Bola is given it", () => {
  it("fits what the chat may send", () => {
    for (const t of HELP_TOPICS) {
      expect(t.id).toMatch(/^[a-z0-9][a-z0-9-]{0,39}$/);
      expect(t.title.length, t.id).toBeLessThanOrEqual(80);
      for (const s of t.sections) {
        expect(s.heading.length, `${t.id}: ${s.heading}`).toBeLessThanOrEqual(80);
        expect(s.points.length, `${t.id}: ${s.heading}`).toBeLessThanOrEqual(8);
        for (const p of s.points) expect(p.length, p.slice(0, 60)).toBeLessThanOrEqual(600);
      }
    }
  });

  it("has no amounts of money", () => {
    for (const { where, text } of sentences) expect(text, where).not.toMatch(/(?:\brm|\bmyr|\bsgd|\busd|s\$|\$)\s?\d/i);
  });

  it("says Bola never exports, and that Help is in the menu under your name", () => {
    const bola = HELP_TOPICS.find((t) => t.id === "bola");
    expect(bola?.sections.flatMap((s) => s.points).join(" ")).toContain("Bola never exports or makes files");
    const menu = readFileSync(join(process.cwd(), "src", "components", "ProfileMenu.tsx"), "utf8");
    expect(menu).toContain(`item("help", "Help"`); // Bola tells people Help is there
  });
});
