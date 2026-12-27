// Bola's dance in a real browser (1.268.0): the ball leaves its place, is a
// disco ball in the middle of the page, and goes home; the page works on
// underneath. Without the AI: the end-to-end company has none.
import { readFileSync } from "node:fs";

import { expect, type Page, test } from "@playwright/test";

function recruiter(): string {
  const file = process.env.HP_E2E_TOKENS_FILE;
  if (!file) throw new Error("HP_E2E_TOKENS_FILE must name hp dev-setup's output");
  const lines = readFileSync(file, "utf8").split("\n");
  const token = lines[lines.findIndex((l) => l.startsWith("recruiter ")) + 1]?.trim();
  if (!token) throw new Error("no recruiter token");
  return token;
}
const TOKEN = recruiter();

async function dance(page: Page) {
  const asked: string[] = [], errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => { if (r.method() !== "GET" && r.url().includes("/v1/assistant")) asked.push(r.url()); });
  await page.addInitScript((t) => { sessionStorage.setItem("hiringplug.token", t); }, TOKEN);
  await page.goto("/#/jobs");
  await page.getByRole("button", { name: "Bola", exact: true }).dblclick();
  await page.getByLabel("Ask Bola").fill("Bola, dance");
  await page.keyboard.press("Enter");
  await expect(page.locator(".bola-dance-says.on")).toHaveText("Bola is dancing. Press anywhere to stop.", { timeout: 5000 });
  return { asked, errors };
}

test("dances in the middle of the page, and the page still works under it", async ({ page }) => {
  const { asked, errors } = await dance(page);
  const ball = await page.locator(".bola-dance-ball").boundingBox(), size = page.viewportSize();
  if (!ball || !size) throw new Error("not on screen");
  expect(ball.width).toBeGreaterThan(100); // grown, in the middle, whole on the screen
  expect(Math.abs(ball.x + ball.width / 2 - size.width / 2)).toBeLessThan(ball.width);
  expect(ball.y).toBeGreaterThan(0);
  await page.getByRole("link", { name: "Candidates", exact: true }).first().click(); // a press does what it always does, and ends it
  await expect(page).toHaveURL(/#\/candidates/);
  await expect(page.locator(".bola-dance")).toHaveCount(0, { timeout: 5000 });
  expect(asked).toEqual([]);
  expect(errors).toEqual([]);
});

test("ends on Escape, with the chat back as it was", async ({ page }) => {
  await dance(page);
  await page.keyboard.press("Escape");
  await expect(page.locator(".bola-dance")).toHaveCount(0, { timeout: 5000 });
  await expect(page.getByLabel("Ask Bola")).toBeVisible();
});
