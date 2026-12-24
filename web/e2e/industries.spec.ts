// The Industries box in a real browser, where the list has a size and a place:
// whole in a short window and over a dialog, still under the mouse as chips
// are added, gone with its field, and never calling up a phone's keyboard.
import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

import type { Schemas } from "../src/api/client";

const lines = readFileSync(process.env.HP_E2E_TOKENS_FILE ?? "", "utf8").split("\n");
const token = lines[lines.findIndex((l) => l.startsWith("owner ")) + 1]?.trim();
if (!token) throw new Error("HP_E2E_TOKENS_FILE needs the demo owner's token");
const headers = { Authorization: `Bearer ${token}` };

async function made<T>(request: APIRequestContext, path: string, data: object) {
  const res = await request.post(path, { headers, data });
  expect(res.ok(), await res.text()).toBe(true);
  return await res.json() as T;
}
const signIn = (page: Page) => page.addInitScript((t) => { if (window === window.top) sessionStorage.setItem("hiringplug.token", t); }, token);
const list = (page: Page) => page.getByRole("listbox", { name: "Industries" });
const option = (page: Page, name: string | RegExp) => list(page).getByRole("option", { name }).last(); // not the one among the favourites
const place = async (page: Page, selector: string) => page.locator(selector).evaluate((el) => { const { top, bottom, left, right } = el.getBoundingClientRect(); return { top, bottom, left, right }; });

/** All of the list can be seen: inside the window, and nothing over its corners. */
async function whole(page: Page) {
  await expect(list(page)).toBeVisible();
  const missing = await page.locator(".industry-menu").evaluate((menu) => {
    const b = menu.getBoundingClientRect();
    return [[b.left + 8, b.top + 8], [b.right - 8, b.top + 8], [b.left + 8, b.bottom - 8], [b.right - 8, b.bottom - 8]]
      .filter(([x = 0, y = 0]) => !menu.contains(document.elementFromPoint(x, y))).map((at) => at.join(","));
  });
  expect(missing, "corners of the list that cannot be seen").toEqual([]);
}
const violations = async (page: Page) => (await new AxeBuilder({ page }).include(".industry-whole").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze())
  .violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join("; ")}`);

test("a client's industries, chosen in one box and shown by their short names", async ({ page, request }) => {
  // Added with one, or the AI picks it and nobody can edit meanwhile.
  const { version, items } = await (await request.get("/v1/industries", { headers })).json() as Schemas["IndustryCatalogue"];
  const education = items.find((i) => i.label === "Education")?.id;
  const company = await made<Schemas["Company"]>(request, "/v1/companies", { name: `Northwind Trading ${String(Date.now())}`, type: "client", industry: "Education",
    industrySelections: { catalogueVersion: version, ids: [education], primaryId: education } });
  await signIn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/#/companies/${company.id}`);
  await page.getByRole("button", { name: "Edit company" }).click();
  const box = page.getByRole("combobox", { name: /^Industries/ });
  const heights = () => page.locator(".industry-box").evaluate((el) => [el, el.closest("form")?.querySelector("select")].map((e) => Math.round(e?.getBoundingClientRect().height ?? 0)));
  await expect(box).toBeVisible();
  const [own, neighbour] = await heights();
  expect(own, "as high as the fields beside it").toBe(neighbour);

  await page.getByRole("button", { name: "Remove Education" }).click();
  await box.click();
  await page.keyboard.type("banking");
  await page.keyboard.press("Enter");
  await page.keyboard.type("f&b");
  await page.keyboard.press("Enter");
  await expect(page.locator(".industry-chip")).toHaveText([/^Banking ?Current/, /^Food & Beverage/]);
  await whole(page);
  expect(await violations(page)).toEqual([]);

  // Chosen with the mouse, one more line of chips each time or not: the row stays under it, so a second press takes the same one out.
  await option(page, /^Financial Services/).click();
  for (const name of ["Insurance", "Investment Bank", "Whole industry"]) {
    const row = option(page, name);
    await row.scrollIntoViewIfNeeded();
    const before = await row.boundingBox();
    await row.click();
    await expect(row).toHaveAttribute("aria-selected", "true");
    expect(Math.abs(((await row.boundingBox())?.y ?? 0) - (before?.y ?? 0)), `${name} stays where it is`).toBeLessThan(1.5);
    await whole(page);
  }

  // The list goes with its field, also when something above it comes or goes.
  const gap = async () => { const [menu, field] = [await place(page, ".industry-menu"), await place(page, ".industry-box")]; return Math.round(Math.max(menu.top - field.bottom, field.top - menu.bottom)); };
  expect(await gap()).toBe(5);
  await page.locator("form[aria-label='Edit company']").evaluate((form) => { form.style.marginTop = "37px"; });
  await expect.poll(gap).toBe(5);

  // Pressed with the list open: the button does its work, though the box gets lower.
  const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes(`/v1/companies/${company.id}`));
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const body = (await saved).request().postDataJSON() as Schemas["CompanyUpdate"];
  expect(body.industry).toBe("Financial Services");
  expect(body.industrySelections?.ids).toHaveLength(5);
  expect(body.industrySelections?.primaryId).toBe(body.industrySelections?.ids[0]);
  const shown = page.locator(".industry-selections");
  await expect(shown).toContainText("Banking · Current");
  await expect(shown, "the full name is the tip").not.toContainText("FSI");
});

test("over the job form's Add company, whole in a short window; Escape closes only the list", async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 1024, height: 560 });
  await page.goto("/#/jobs");
  await page.getByRole("button", { name: "Add job" }).first().click();
  await page.getByPlaceholder("Search companies").fill(`Contoh Logistik ${String(Date.now())}`);
  await page.getByRole("button", { name: /Add company “/ }).click();
  const dialog = page.getByRole("dialog", { name: "Add company" });
  const box = dialog.getByRole("combobox", { name: /^Industries/ });
  if (!await box.isVisible()) await dialog.getByText("More details").click();
  await box.click();
  await whole(page);
  await page.keyboard.press("Enter");
  await page.keyboard.type("packaging");
  await page.keyboard.press("Enter");
  await whole(page);
  await expect(dialog.locator(".industry-chip")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  await expect(dialog, "still open, nothing sent").toBeVisible();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(box, "the cursor stayed").toBeFocused();
});

test("+ Add in a candidate's Details above its row: the box typed in stays where it is, and the row's arrow opens an industry", async ({ page, request }) => {
  const candidate = await made<Schemas["Candidate"]>(request, "/v1/candidates", { firstName: "Mei", lastName: `Tan ${String(Date.now())}` });
  await signIn(page);
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto(`/#/candidates/${candidate.id}`);
  const add = page.getByRole("button", { name: "Add an industry" });
  // At the lower edge of the window wherever the page has it, and opened with the keyboard: a click may scroll the page first.
  await add.focus();
  const low = await add.boundingBox();
  await page.setViewportSize({ width: 1440, height: Math.ceil((low?.y ?? 0) + (low?.height ?? 0)) + 60 });
  await page.keyboard.press("Enter");
  await whole(page);
  const box = page.getByLabel("Find industries"), top = async () => (await box.boundingBox())?.y ?? 0, before = await top();
  expect(before, "it opens upwards here").toBeLessThan((await add.boundingBox())?.y ?? 0);
  for (const typed of ["insur", "insurzzz", ""]) {
    await box.fill(typed);
    expect(Math.abs(await top() - before), `“${typed}” typed`).toBeLessThan(1);
  }
  await whole(page);
  await page.keyboard.press("ArrowDown"); // what the keys do is shown now
  expect(Math.abs(await top() - before)).toBeLessThan(1);
  const row = page.locator(".industry-row.head").filter({ hasText: "Digital & E-Commerce" });
  await row.scrollIntoViewIfNeeded();
  const at = await row.boundingBox();
  await page.mouse.click((at?.x ?? 0) + (at?.width ?? 0) - 6, (at?.y ?? 0) + 15);
  await expect(option(page, "Whole industry")).toBeVisible();
});

test.describe("with a finger", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 700 } });
  test("a chip with its industry beside it can be read when that needs a second line", async ({ page }) => {
    await page.route("**/v1/industries*", async (route) => { // an agency with "Others" in every industry
      const response = await route.fetch(), list = await response.json() as Schemas["IndustryCatalogue"];
      const others = list.items.filter((i) => !i.parentId).map((i) => ({ ...i, id: `${i.id}_others`, parentId: i.id, label: "Others", aliases: [] }));
      await route.fulfill({ response, json: { ...list, items: [...list.items, ...others] } });
    });
    await signIn(page);
    await page.goto("/#/companies");
    await page.getByRole("button", { name: "Add company" }).first().click();
    const box = page.getByRole("combobox", { name: /^Industries/ });
    for (const typed of ["others property", "others information"]) { await box.fill(typed); await box.press("Enter"); }
    const chip = page.locator("button.industry-chip-name");
    await expect(chip).toHaveText("Others Information Technology & Services");
    const lines = (part: string) => chip.locator(part).evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return [...new Set([...range.getClientRects()].map((r) => Math.round(r.top)))];
    });
    expect(await lines("span"), "no word is broken").toHaveLength(1);
    const [first = 0, second = 0] = await lines("small");
    expect(second - first, "one line under the other").toBeGreaterThan(10);
  });
  test("+ Add in a candidate's Details opens the same list, without the keyboard", async ({ page, request }) => {
    const candidate = await made<Schemas["Candidate"]>(request, "/v1/candidates", { firstName: "Dana", lastName: `Lim ${String(Date.now())}` });
    await signIn(page);
    await page.goto(`/#/candidates/${candidate.id}`);
    await page.getByRole("button", { name: "Add an industry" }).tap();
    await whole(page);
    await expect(page.getByLabel("Find industries"), "tapped itself, it calls the keyboard").not.toBeFocused();
    await option(page, "Education").tap();
    await expect(page.getByRole("button", { name: "Remove Education" })).toBeVisible();
    await option(page, /^Financial Services/).tap();
    await option(page, "Banking").tap();
    await expect(page.getByRole("button", { name: "Make Banking the current industry" })).toBeVisible();
    await whole(page);
    await page.locator("h1, h2").first().tap();
    await expect(list(page)).toHaveCount(0);
    await expect.poll(async () => (await (await request.get(`/v1/candidates/${candidate.id}`, { headers })).json() as Schemas["Candidate"]).industrySelections?.ids.length).toBe(2);
  });
});
