// What was typed and not saved is kept when you go elsewhere (1.125.0): an
// update call's notes come back from the candidate's tab, a new contact's
// details from the menu. In a real browser: keeping a page redraws it, and
// the keystroke that started it must not be lost.
import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import type { Schemas } from "../src/api/client";

const lines = readFileSync(process.env.HP_E2E_TOKENS_FILE ?? "", "utf8").split("\n");
const token = lines[lines.findIndex((l) => l.startsWith("owner ")) + 1]?.trim();
if (!token) throw new Error("HP_E2E_TOKENS_FILE needs the demo owner's token");
const headers = { Authorization: `Bearer ${token}` };

test("keeps an update call and a new contact as they were typed while you are elsewhere", async ({ page, request }) => {
  const made = await request.post("/v1/candidates", { headers, data: { firstName: "Kept", lastName: `Typing ${String(Date.now())}` } });
  expect(made.ok(), await made.text()).toBe(true);
  const candidate = await made.json() as Schemas["Candidate"];
  await page.addInitScript((t) => { if (window === window.top) sessionStorage.setItem("hiringplug.token", t); }, token);

  await page.goto(`/#/candidates/${candidate.id}`);
  await page.getByRole("link", { name: "Update call" }).first().click();
  const notes = page.locator(".page-slot:not([hidden]) form textarea").first();
  await notes.pressSequentially("Still keen");
  await expect(notes, "every keystroke kept").toHaveValue("Still keen");
  await page.getByRole("link", { name: "Contacts", exact: true }).first().click();
  const tab = page.getByRole("navigation", { name: "Open records" }).getByRole("link", { name: /Kept Typing/ });
  await expect(tab).toHaveAttribute("title", /what you typed is not saved yet/);
  await tab.click();
  await expect(page).toHaveURL(new RegExp(`#/candidates/${candidate.id}/update-call$`));
  await expect(page.locator(".page-slot:not([hidden]) form textarea").first()).toHaveValue("Still keen");

  await page.getByRole("link", { name: "Contacts", exact: true }).first().click();
  await page.getByRole("button", { name: "Add contact" }).click();
  const first = page.locator(".page-slot:not([hidden])").getByLabel(/^First name/);
  await first.pressSequentially("Aisha");
  await expect(first).toHaveValue("Aisha");
  await page.getByRole("link", { name: "Companies", exact: true }).first().click();
  await page.getByRole("link", { name: "Contacts", exact: true }).first().click();
  await expect(page.locator(".page-slot:not([hidden])").getByLabel(/^First name/)).toHaveValue("Aisha");
});
