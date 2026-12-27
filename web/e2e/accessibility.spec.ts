// Accessibility and visual checks: every page and every part of Settings,
// scanned with axe (WCAG 2.1 A and AA) at desktop and phone width, and at
// phone width nothing may make the page scroll sideways. Runs with the smoke
// tests (see playwright.config.ts); the tokens come from `hp dev-setup`.
import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

function ownerToken(): string {
  const file = process.env.HP_E2E_TOKENS_FILE;
  if (!file) throw new Error("HP_E2E_TOKENS_FILE must name hp dev-setup's output (it lists each role's email and token)");
  const lines = readFileSync(file, "utf8").split("\n");
  const t = lines[lines.findIndex((l) => l.startsWith("owner ")) + 1]?.trim();
  if (!t) throw new Error(`no owner token in ${file}`);
  return t;
}

const TOKEN = ownerToken();
const auth = { Authorization: `Bearer ${TOKEN}` };

const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } } as const;

/** One record of each kind, so their pages can be checked too. */
async function records(page: Page): Promise<string[]> {
  const post = async (path: string, data: object) => {
    const res = await page.request.post(path, { headers: auth, data });
    expect(res.status(), `${path}: ${await res.text()}`).toBe(201);
    return ((await res.json()) as { id: string }).id;
  };
  const stamp = Date.now();
  const company = await post("/v1/companies", { name: `Accessible Company ${stamp}`, type: "client" });
  const contact = await post("/v1/contacts", { companyId: company, firstName: "Aida", lastName: `Rahman ${stamp}`, email: `aida.${stamp}@example.com` });
  const candidate = await post("/v1/candidates", { firstName: "Ben", lastName: `Tan ${stamp}`, email: `ben.${stamp}@example.com` });
  const job = await post("/v1/jobs", { companyId: company, title: `Accessible Analyst ${stamp}` });
  return [`#/companies/${company}`, `#/contacts/${contact}`, `#/candidates/${candidate}`, `#/jobs/${job}`];
}

async function signIn(page: Page) {
  await page.goto("/");
  await page.evaluate((t) => { sessionStorage.setItem("hiringplug.token", t); }, TOKEN);
  await page.reload();
  await expect(page.locator(".profile-button").or(page.getByRole("button", { name: /Menu/ })).first()).toBeVisible();
}

/** Every part of Settings the owner has, as listed by the Settings menu. */
async function settingsPaths(page: Page): Promise<string[]> {
  await page.goto("/#/account");
  const menu = page.getByRole("navigation", { name: "Settings" });
  await expect(menu).toBeAttached();
  return menu.locator("a").evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
}

/** What axe finds wrong on the page as it is now, one line per rule and element. */
async function problems(page: Page): Promise<string[]> {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations.flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact ?? "?"}): ${n.target.join(" ")} — ${v.help}`));
}

/** How far the page reaches past the screen's right edge, in pixels (0: it fits). */
async function sideways(page: Page): Promise<string> {
  return page.evaluate(() => {
    const over = document.documentElement.scrollWidth - window.innerWidth;
    if (over <= 1) return "";
    // The outermost elements reaching past the edge outside any scroll box: what to fix.
    const culprits: string[] = [];
    for (const el of document.querySelectorAll("body *")) {
      if (el.getBoundingClientRect().right <= window.innerWidth + 1) continue;
      let up = el.parentElement, inBox = false;
      while (up && !inBox) { inBox = /auto|scroll|hidden|clip/.test(getComputedStyle(up).overflowX); up = up.parentElement; }
      const parent = el.parentElement;
      if (!inBox && parent && parent.getBoundingClientRect().right <= window.innerWidth + 1) {
        culprits.push(`${el.tagName.toLowerCase()}.${(el.getAttribute("class") ?? "").replace(/ /g, ".")}`);
      }
    }
    return `the page scrolls sideways by ${over}px at phone width (${culprits.slice(0, 3).join(", ")})`;
  });
}

async function settle(page: Page, hash: string) {
  await page.goto("/" + hash);
  await expect(page.locator("main h2, main h1").first()).toBeVisible();
  await expect(page.getByText("This page could not be shown")).toHaveCount(0);
  await page.waitForLoadState("networkidle");
}

for (const [size, viewport] of Object.entries(SIZES)) {
  test(`every page passes the accessibility checks (${size})`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(viewport);
    await signIn(page);
    const pages = ["#/", "#/jobs", "#/candidates", "#/companies", "#/contacts", "#/placements", "#/import",
      ...await records(page), ...await settingsPaths(page)];
    const found: string[] = [];
    const check = async (what: string) => {
      for (const p of await problems(page)) found.push(`${what}  ${p}`);
      if (size === "phone") {
        const over = await sideways(page);
        if (over) found.push(`${what}  ${over}`);
      }
    };
    for (const hash of pages) {
      await settle(page, hash);
      await check(hash);
    }
    // Candidates with the CVs beside the list (kept on the computer); on a phone the CV takes the list's place.
    await page.evaluate(() => { localStorage.setItem("hiringplug.candidates.openAs", "resume"); });
    await settle(page, "#/candidates");
    await check("#/candidates, CVs");
    await page.getByRole("list", { name: "Candidates" }).getByRole("button", { name: /^Ben Tan/ }).first().click();
    await expect(page.getByRole("region", { name: /^Resume of Ben Tan/ })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await check("#/candidates, a CV");
    // Contacts and Companies with the details of one beside the list.
    for (const list of ["contacts", "companies"]) {
      await page.evaluate((l) => { localStorage.setItem(`hiringplug.${l}.look`, "details"); }, list);
      await settle(page, `#/${list}`);
      await check(`#/${list}, Details`);
      await page.locator(".cvs-people-card .cvs-who").first().click();
      await expect(page.getByRole("region", { name: /^Details of / })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await check(`#/${list}, one open`);
    }
    expect(found, found.join("\n")).toEqual([]);
  });
}

test("a source's logo is called by its name, read aloud once (its hover label left out)", async ({ page }) => {
  await signIn(page);
  await settle(page, "#/import");
  const sources = page.getByRole("group", { name: "Source" });
  await expect(sources.getByRole("button", { name: "Referral", exact: true })).toBeVisible();
  await expect(sources.getByRole("button", { name: "LinkedIn", exact: true })).toBeVisible();
});
