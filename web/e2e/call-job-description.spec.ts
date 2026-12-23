// A job's description beside the CV on a call (1.255.0), on a laptop's screen: jsdom
// lays nothing out, so this checks in a real browser that the CV and the description
// get the height there is, and that a long list of jobs found stays in the window.
import { readFileSync } from "node:fs";

import { type APIRequestContext, expect, type Locator, test } from "@playwright/test";

import type { Schemas } from "../src/api/client";

const lines = readFileSync(process.env.HP_E2E_TOKENS_FILE ?? "", "utf8").split("\n");
const token = lines[lines.findIndex((l) => l.startsWith("owner ")) + 1]?.trim();
if (!token) throw new Error("HP_E2E_TOKENS_FILE needs the demo owner's token");
const headers = { Authorization: `Bearer ${token}` };
const HEIGHT = 650; // a 1366 x 768 laptop, less the browser's own bars
test.use({ viewport: { width: 1366, height: HEIGHT } });

async function add<T>(request: APIRequestContext, path: string, data: unknown): Promise<T> {
  const res = await request.post(path, { headers, data });
  expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
  return await res.json() as T;
}
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on the page");
  return { ...b, bottom: b.y + b.height, right: b.x + b.width };
};

test("a call's CV and job description use the window's height, and the jobs found stay inside it", async ({ page, request }) => {
  const word = `K${Date.now().toString(36)}`;
  const candidate = await add<Schemas["Candidate"]>(request, "/v1/candidates", { firstName: "Dana", lastName: `Lim ${word}` });
  const company = await add<Schemas["Company"]>(request, "/v1/companies", { name: `Contoh ${word}` });
  const description = Array.from({ length: 60 }, (_, i) => `${String(i + 1)}. Close the books of two companies every month.`).join("\n");
  for (let i = 1; i <= 14; i++) await add(request, "/v1/jobs", { companyId: company.id, title: `Warehouse ${word} ${String(i)}`, description });
  const job = await add<Schemas["JobOrder"]>(request, "/v1/jobs", { companyId: company.id, title: "Finance Manager", description });
  await add(request, `/v1/jobs/${job.id}/applications`, { candidateId: candidate.id });
  await page.addInitScript((t) => { if (window === window.top) sessionStorage.setItem("hiringplug.token", t); }, token);

  await page.goto(`/#/candidates/${candidate.id}/screening`);
  const tabs = page.getByRole("tablist", { name: "Beside the call" });
  const none = page.getByText("No CV yet.");
  await expect(none).toBeVisible();
  const words = await none.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().x; });
  expect(words, "what a tab says is beside the tabs, not under them").toBeGreaterThan((await box(page.getByRole("tab", { name: "Job description" }))).right);

  const cv = Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\ntrailer<</Root 1 0 R>>\n% ${word}`);
  const sent = await request.post(`/v1/candidates/${candidate.id}/documents`, { headers, multipart: { source: "original", file: { name: "Dana Lim CV.pdf", mimeType: "application/pdf", buffer: cv } } });
  expect(sent.ok(), await sent.text()).toBe(true);
  await page.reload();
  const viewer = page.locator("iframe.cv-frame");
  await expect(viewer).toBeVisible();
  const scrollTo = (y: number) => page.evaluate((to) => { window.scrollTo(0, to); }, y);
  await scrollTo(700); // to the notes: the CV stays, under the bars
  await expect.poll(async () => (await box(viewer)).bottom, "down to the bottom of the window").toBeGreaterThan(HEIGHT - 30);
  expect((await box(viewer)).bottom).toBeLessThanOrEqual(HEIGHT);
  expect((await box(viewer)).height, "about two thirds of the window at least").toBeGreaterThan(430);

  await page.getByRole("tab", { name: "Job description" }).click();
  const text = page.locator(".call-tabs .job-description");
  await expect(text).toBeVisible();
  const before = await box(text);
  expect(before.height).toBeGreaterThan(430);

  await page.getByLabel("Search any job").fill(word);
  const found = page.locator(".picker-results button");
  await expect(found).toHaveCount(15); // the company's name has the word too
  expect((await box(page.locator(".picker-results"))).bottom, "inside the window").toBeLessThanOrEqual(HEIGHT);
  await found.last().scrollIntoViewIfNeeded();
  expect((await box(found.last())).bottom, "the last one within reach").toBeLessThanOrEqual(HEIGHT);
  expect(await box(text), "the description keeps its size and place").toEqual(before);
  await page.getByLabel("Search any job").press("Escape");
  await expect(found).toHaveCount(0);

  await scrollTo(1_000_000); // at the end of the page the tabs are not pushed up behind the bars
  const bars = await box(page.locator(".open-tabs"));
  expect((await box(tabs)).y).toBeGreaterThanOrEqual(bars.bottom);
});
