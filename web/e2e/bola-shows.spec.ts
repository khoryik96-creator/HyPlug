// Bola's tutorials in a real browser (1.266.0): the ball flies to the real
// buttons, opens what leads on through the menus, and never saves anything.
// Without the AI: the end-to-end company has none.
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

/** Opens a page, asks Bola, and collects what is sent to be kept meanwhile. */
async function ask(page: Page, hash: string, question: string): Promise<{ saved: string[]; errors: string[] }> {
  const saved: string[] = [], errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript((t) => { sessionStorage.setItem("hiringplug.token", t); }, TOKEN);
  await page.goto("/" + hash);
  await page.getByRole("button", { name: "Bola", exact: true }).dblclick();
  await page.getByLabel("Ask Bola").fill(question);
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path.endsWith("/counts")) return; // how many each view finds: asked, nothing is kept
    if (r.method() !== "GET" && /^\/v1\/(?:candidates|calendar|appointments|account|me|assistant)/.test(path)) saved.push(`${r.method()} ${path}`);
  });
  await page.keyboard.press("Enter");
  return { saved, errors };
}
const says = (page: Page, words: string | RegExp) => expect(page.locator(".bola-guide-words.shown .bola-guide-say")).toHaveText(words, { timeout: 10_000 });
const press = (page: Page, name: string) => page.locator(".bola-guide").getByRole("button", { name }).click();

/** The ball stands at the lower right of what the light is on. */
async function pointsAt(page: Page, target: ReturnType<Page["locator"]>) {
  const [ball, thing] = [await page.locator(".bola-guide-ball").boundingBox(), await target.boundingBox()];
  if (!ball || !thing) throw new Error("not on screen");
  expect(Math.abs(ball.x + ball.width / 2 - (thing.x + thing.width))).toBeLessThan(24);
  expect(Math.abs(ball.y + ball.height / 2 - (thing.y + thing.height))).toBeLessThan(24);
}

test("flies to the calendar, opens a new appointment, and leaves the saving to the person", async ({ page }) => {
  const { saved, errors } = await ask(page, "#/jobs", "how do I add an appointment in the calendar?");
  await says(page, /Calendar is up here/);
  await pointsAt(page, page.locator(".topbar-tools a[href='#/calendar']"));
  await expect(page).toHaveURL(/#\/calendar$/, { timeout: 10_000 }); // opened by Bola itself
  await says(page, /by month, week or day/);
  await press(page, "Next");
  await says(page, /New appointment adds one/);
  await press(page, "Go on");
  await says(page, /Give it a title/);
  await page.getByLabel("Title").first().fill("Coffee with Dana"); // the page underneath works as always
  await press(page, "Next");
  await says(page, /Then press this/);
  await press(page, "Got it");
  await expect(page.locator(".bola-guide")).toHaveCount(0);
  await expect(page.getByLabel("Title").first()).toHaveValue("Coffee with Dana");
  expect(saved).toEqual([]);
  expect(errors).toEqual([]);
});

test("waits for the person to open a candidate, then shows how to edit them", async ({ page, request }) => {
  const lastName = `Tutorial ${String(Date.now())}`;
  const made = await request.post("/v1/candidates", { headers: { Authorization: `Bearer ${TOKEN}` }, data: { firstName: "Dana", lastName } });
  expect(made.status()).toBe(201);
  const { saved, errors } = await ask(page, "#/candidates", "how do I edit a candidate?");
  await says(page, /Open the candidate you want/);
  await page.getByRole("link", { name: `Dana ${lastName}` }).first().click();
  await says(page, /Edit profile opens their details/);
  await page.getByRole("button", { name: "Edit profile" }).click(); // pressed by the person, not again by Bola
  await says(page, /in these boxes/);
  await press(page, "Next");
  await says(page, /press Save/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".bola-guide")).toHaveCount(0);
  await expect(page.getByLabel(/^First name/).first()).toHaveValue("Dana"); // still open
  expect(saved).toEqual([]);
  expect(errors).toEqual([]);
});

test("finds its way through the person's menu and Settings to one part of a page", async ({ page }) => {
  const { errors } = await ask(page, "#/", "where is my email signature?");
  await says(page, /Your name opens your own menu/);
  await page.getByText("Your name opens your own menu").click(); // a press on its words shuts no menu
  await press(page, "Go on");
  await says(page, /Settings is in here/);
  await press(page, "Go on");
  await says(page, "Here it is: Email signature.");
  await expect(page).toHaveURL(/#\/account#email-signature$/);
  await pointsAt(page, page.locator(".bola-guide-light"));
  await press(page, "Got it");
  await expect(page.locator(".bola-ball")).toBeVisible(); // home again
  expect(errors).toEqual([]);
});

// Review of 1.266.0: with the form open already, its own "Add job" was the only one there, and Bola pressed it.
test("with the form open already, goes on into it and never makes the job; Enter goes on from the first step", async ({ page }) => {
  const made: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST" && /\/v1\/jobs$/.test(new URL(r.url()).pathname)) made.push(r.url()); });
  const { errors } = await ask(page, "#/jobs", "how do I add a job?");
  await says(page, /Add job opens the form/);
  await expect(page.locator(".bola-guide").getByRole("button", { name: "Go on" })).toBeFocused();
  await page.keyboard.press("Enter");
  await says(page, /all it needs/);
  await page.getByLabel(/^Job title/).first().fill("Typed before asking again");
  await press(page, "Next");
  await says(page, /Press Add job when it is right/);
  await press(page, "Got it");
  await expect(page.locator(".bola-guide")).toHaveCount(0);
  await page.getByRole("button", { name: "Open the chat" }).click();
  await page.getByRole("button", { name: "Show me again" }).click(); // the form is still open
  await says(page, /all it needs/);
  await press(page, "Next");
  await says(page, /Press Add job when it is right/);
  await page.keyboard.press("Escape");
  await expect(page.getByLabel(/^Job title/).first()).toHaveValue("Typed before asking again");
  expect(made).toEqual([]);
  expect(errors).toEqual([]);
});
