// A salary table HyPlug put in an earlier email, copied from the reading pane
// and pasted into a new Outlook message, stays a table in a real browser
// (1.208.1): what Chrome puts on the clipboard from the message's frame is
// cleaned, then put in. The mailbox and the email are invented (the demo
// company has none); the names and salaries are made up.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const lines = readFileSync(process.env.HP_E2E_TOKENS_FILE ?? "", "utf8").split("\n");
const token = lines[lines.findIndex((l) => l.startsWith("owner ")) + 1]?.trim();
if (!token) throw new Error("HP_E2E_TOKENS_FILE needs the demo owner's token");

const cell = "border:1px solid #c8c8d0;padding:6px 8px;text-align:left;vertical-align:top";
const head = (h: string) => `<th style="${cell}">${h}</th>`;
const row = (...cells: string[]) => `<tr>${cells.map((c) => `<td style="${cell}">${c}</td>`).join("")}</tr>`;
// The table as Outlook gives back an email HyPlug sent before 1.208.2 (its field marks, and then its header shading, taken out when it was sent).
const salaryTable = `<table style="border-collapse:collapse"><thead><tr>${["Candidate", "Current salary", "Expected salary", "Notice period"].map(head).join("")}</tr></thead>`
  + `<tbody>${row("Daniel Tan", "RM 8,500 / month", "RM 9,800 / month", "1 month")}${row("Aisyah Rahman", "RM 7,200 / month", "RM 8,000 / month", "2 weeks")}</tbody></table>`;
const sent = { id: "omg_sent", folderId: "se", conversation: "c1", subject: "Shortlist: Data Engineer", sender: "owner@example.test", senderName: "Avery",
  participants: [], receivedAt: "2026-12-15T08:00:00Z", isRead: true, isDraft: false, hasAttachments: false, webUrl: null, flagged: false };

test("a salary table copied from an earlier email pastes into a new message as a table", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route(/\/v1\/outlook\/mail(\?|$)/, (r) => r.fulfill({ json: { connected: true, enabled: true, syncing: false, lastSyncAt: null, error: null, nextOffset: null,
    folders: [{ id: "in", name: "Inbox", kind: "inbox", parentId: null, unread: 0, total: 0 },
      { id: "dr", name: "Drafts", kind: "drafts", parentId: null, unread: 0, total: 0 },
      { id: "se", name: "Sent Items", kind: "sent", parentId: null, unread: 0, total: 1 }],
    items: [sent] } }));
  await page.route(/\/v1\/outlook\/messages\/omg_sent$/, (r) => r.fulfill({ json: { text: "", truncated: false, blockedImages: 0, missingPictures: 0,
    importance: "normal", sentAt: sent.receivedAt, cc: [], messageKey: null, from: { name: "Avery", address: "owner@example.test" },
    to: [{ name: "Mei Ling", address: "meiling@example.test" }],
    html: `<p>Hi Mei Ling,</p><p>The shortlist for the Data Engineer role:</p>${salaryTable}<p>Best regards,<br>Avery</p>` } }));
  await page.route(/\/v1\/outlook\/messages\/omg_sent\/attachments/, (r) => r.fulfill({ json: { items: [], more: false } }));
  await page.addInitScript((t) => { if (window === window.top) sessionStorage.setItem("hiringplug.token", t); }, token);
  await page.goto("/#/outlook");
  await page.getByText(sent.subject).first().click();

  // Copied from the reading pane: the table selected in the message's frame, then Ctrl+C.
  const frame = page.frameLocator("iframe.outlook-frame");
  await frame.getByText("Daniel Tan").click();
  await frame.locator("table").evaluate((table) => {
    const range = table.ownerDocument.createRange();
    range.selectNode(table);
    const selection = table.ownerDocument.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
  await page.keyboard.press("Control+C");

  await page.getByRole("button", { name: "New mail" }).click();
  const dialog = page.locator("dialog.outlook-draft-dialog");
  await dialog.getByRole("combobox", { name: "To", exact: true }).fill("hr@client.example.test");
  await dialog.getByLabel("Subject", { exact: true }).fill("Shortlist: Data Engineer (updated)");
  const message = dialog.getByRole("textbox", { name: "Message" });
  await message.click();
  await page.keyboard.type("Hi, the updated shortlist:");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+V");

  const table = message.locator("table");
  await expect(table).toBeVisible();
  const cells = await table.locator("tr").evaluateAll((rows) => rows.map((r) => [...(r as HTMLTableRowElement).cells].map((c) => c.textContent.trim())));
  expect(cells).toEqual([["Candidate", "Current salary", "Expected salary", "Notice period"],
    ["Daniel Tan", "RM 8,500 / month", "RM 9,800 / month", "1 month"], ["Aisyah Rahman", "RM 7,200 / month", "RM 8,000 / month", "2 weeks"]]);
  // Its lines, spacing and alignment as written, kept on it for the email sent (not only the editor's own look).
  expect(await table.getAttribute("style")).toBe("border-collapse: collapse");
  expect(await table.locator("th").first().getAttribute("style")).toBe("border: 1px solid rgb(200, 200, 208); padding: 6px 8px; text-align: left; vertical-align: top");
  expect(await message.innerHTML()).not.toMatch(/font-family|class=|<style|<meta|data-/);
  if (process.env.HP_UI_SCREENSHOT_DIR) await dialog.screenshot({ path: `${process.env.HP_UI_SCREENSHOT_DIR}/outlook-paste-table.png` });

  // Undo takes the paste out, and only the paste.
  await page.keyboard.press("Control+Z");
  await expect(table).toHaveCount(0);
  await expect(message).toContainText("Hi, the updated shortlist:");
});
