// The top bar in a real browser (jsdom lays nothing out): on every screen wider
// than a phone each page is in sight, "More" with them. Beside a long company
// name the end of the pages was cut off on a laptop, and nothing showed it.
import { readFileSync } from "node:fs";

import { expect, type Page, test } from "@playwright/test";

import type { Schemas } from "../src/api/client";

const lines = readFileSync(process.env.HP_E2E_TOKENS_FILE ?? "", "utf8").split("\n");
const token = lines[lines.findIndex((l) => l.startsWith("owner ")) + 1]?.trim();
if (!token) throw new Error("HP_E2E_TOKENS_FILE needs the demo owner's token");

/** Signed in as the owner, with a long name at a company with a long name. */
async function open(page: Page, hash: string) {
  await page.route(/\/v1\/me$/, async (route) => {
    const response = await route.fetch();
    const me = await response.json() as Schemas["Me"];
    await route.fulfill({ response, json: { ...me, user: { ...me.user, name: "Nur Aina Farah binti Abdul Rahman" }, tenant: { ...me.tenant, name: "Agensi Pekerjaan Bintang Sdn Bhd" } } });
  });
  await page.addInitScript((t) => { if (window === window.top) sessionStorage.setItem("hiringplug.token", t); }, token);
  await page.goto(`/${hash}`);
  await page.locator(".bell").waitFor(); // the bar has its last icon
}

/** What of the bar is not whole in sight: the pages in their part of the bar, the rest in the window. */
const cutOff = (page: Page) => page.evaluate(() => {
  const whole = (part: Element, area: { left: number; right: number }) => {
    const box = part.getBoundingClientRect();
    return box.width > 0 && box.left >= area.left - 1 && box.right <= area.right + 1;
  };
  const screen = { left: 0, right: document.documentElement.clientWidth };
  const nav = document.querySelector("#topbar-menu");
  if (!nav) return ["the pages"];
  const pages = [...nav.querySelectorAll("a, summary")].filter((e) => e.checkVisibility());
  const rest = [...document.querySelectorAll(".topbar .global-search, .topbar .bola-ball, .topbar .topbar-tools > *, .topbar .avatar")].filter((e) => e.checkVisibility());
  return [
    ...(pages.length < 8 ? [`only ${String(pages.length)} pages`] : []),
    ...pages.filter((p) => !whole(p, nav.getBoundingClientRect()) || !whole(p, screen)).map((p) => p.textContent.trim() || (p.getAttribute("aria-label") ?? "a page")),
    ...rest.filter((p) => !whole(p, screen)).map((p) => p.className),
    ...(document.documentElement.scrollWidth > screen.right ? ["the page is wider than the window"] : []),
  ];
});

test("every page is in sight at every width above a phone's, beside a long company name", async ({ page }) => {
  await open(page, "#/reports"); // a page of "More": the button then says its name
  await expect(page.locator("#topbar-menu summary")).toContainText("Reports");
  await page.evaluate(() => { document.documentElement.style.setProperty("--bola-size", "56px"); }); // the largest ball one can pick
  for (const width of [1440, 1366, 1280, 1251, 1250, 1180, 1131, 1130, 1051, 1050, 960, 800, 701]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await cutOff(page), `${String(width)} px wide`).toEqual([]);
  }
});

test("the person's name gives way on a laptop, and is still read out", async ({ page }) => {
  await open(page, "#/jobs");
  const name = page.locator(".topbar .who .name");
  await page.setViewportSize({ width: 1440, height: 800 });
  expect((await name.boundingBox())?.width ?? 0, "in sight on a wide screen").toBeGreaterThan(60);
  await page.setViewportSize({ width: 1200, height: 800 });
  expect((await name.boundingBox())?.width, "the initials stand for it").toBeLessThanOrEqual(1);
  await expect(page.locator(".topbar .profile-button")).toHaveAccessibleName(/Nur Aina Farah binti Abdul Rahman/);
});
