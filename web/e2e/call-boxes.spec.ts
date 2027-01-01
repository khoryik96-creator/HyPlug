// A call's page in a real browser (jsdom lays nothing out): on a phone the
// words of a tick box stand beside it, not under it, "Other notes" is as
// wide as the call's other boxes on every screen, and a salary's figure is
// seen whole ("750" lost half of its last digit until 1.308.2).
import { readFileSync } from "node:fs";

import { type APIRequestContext, expect, type Locator, test } from "@playwright/test";

import type { Schemas } from "../src/api/client";

const lines = readFileSync(process.env.HP_E2E_TOKENS_FILE ?? "", "utf8").split("\n");
const token = lines[lines.findIndex((l) => l.startsWith("owner ")) + 1]?.trim();
if (!token) throw new Error("HP_E2E_TOKENS_FILE needs the demo owner's token");

async function add<T>(request: APIRequestContext, path: string, data: unknown): Promise<T> {
  const res = await request.post(path, { headers: { Authorization: `Bearer ${token ?? ""}` }, data });
  expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
  return await res.json() as T;
}
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on the page");
  return b;
};

for (const width of [390, 1280]) {
  test(`a call's boxes at ${String(width)} px`, async ({ page, request }) => {
    const word = `K${Date.now().toString(36)}`;
    const company = await add<Schemas["Company"]>(request, "/v1/companies", { name: `Contoh ${word}` });
    const contact = await add<Schemas["Contact"]>(request, "/v1/contacts", { companyId: company.id, firstName: "Mei", lastName: `Tan ${word}` });
    await page.addInitScript((t) => { if (window === window.top) sessionStorage.setItem("hiringplug.token", t); }, token);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/#/contacts/${contact.id}/calls/bd`);

    const tick = page.getByRole("checkbox", { name: /^Sensitive note/ });
    await expect(tick).toBeVisible();
    const words = await tick.locator("..").evaluate((label) => {
      const range = document.createRange();
      range.selectNodeContents(label.lastChild ?? label);
      const [first] = range.getClientRects();
      return first ? { x: first.x, y: first.y, height: first.height } : null;
    });
    if (!words) throw new Error("no words");
    const square = await box(tick);
    expect(words.x, "to the right of the box").toBeGreaterThan(square.x + square.width);
    expect(Math.abs(words.y + words.height / 2 - (square.y + square.height / 2)), "level with it").toBeLessThan(5);

    const first = await box(page.getByRole("textbox", { name: "Hiring needs (roles, headcount, seniority)" }));
    const other = await box(page.getByRole("textbox", { name: "Other notes" }));
    expect(Math.abs(other.width - first.width), `${String(other.width)} px beside ${String(first.width)} px`).toBeLessThan(3);
  });
}

test("a salary's figure is seen whole, typed in or left", async ({ page, request }) => {
  const person = await add<Schemas["Candidate"]>(request, "/v1/candidates", { firstName: "Dana", lastName: `Lim ${Date.now().toString(36)}` });
  await page.addInitScript((t) => { if (window === window.top) sessionStorage.setItem("hiringplug.token", t); }, token);
  await page.goto(`/#/candidates/${person.id}/screening`);
  const figure = page.getByRole("textbox", { name: "Current salary amount" });
  await expect(figure).toBeVisible();
  await page.evaluate(async () => { await document.fonts.ready; });
  const cut = () => figure.evaluate((el) => el.scrollWidth - el.clientWidth);
  for (const [typed, shown] of [["75", "75"], ["750", "750"], ["9500", "9,500"], ["10500", "10,500"], ["100000", "100,000"], ["1234567.50", "1,234,567.50"]] as const) {
    await figure.fill(typed);
    expect(await cut(), `${typed}, typed in`).toBeLessThanOrEqual(0);
    await page.getByRole("textbox", { name: "Salary notes" }).focus();
    await expect(figure).toHaveValue(shown);
    expect(await cut(), `${shown}, left`).toBeLessThanOrEqual(0);
  }
});
