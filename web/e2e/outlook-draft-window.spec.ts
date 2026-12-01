// The Outlook draft window in a real browser: opened wide (a little narrower
// than the screen), and never scrolling sideways, whatever is in the message:
// a signature banner wider than the window shrinks to fit, keeping its shape.
// The mailbox and the draft are invented (the demo company has none).
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const lines = readFileSync(process.env.HP_E2E_TOKENS_FILE ?? "", "utf8").split("\n");
const token = lines[lines.findIndex((l) => l.startsWith("owner ")) + 1]?.trim();
if (!token) throw new Error("HP_E2E_TOKENS_FILE needs the demo owner's token");

// A 1400 × 300 banner in a table, sized in its own style, as an Outlook signature carries one.
const banner = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="300"><rect width="1400" height="300" fill="#e9b44c"/></svg>')}`;
const signature = `<table style="width:1400px"><tr><td><img src="${banner}" width="1400" height="300" style="width:1400px;height:300px" alt="Agency banner"></td></tr></table>`;
const draft = {
  messageId: "msg_draft", version: "v1", subject: "RE: Database Engineer", body: "", bodyTruncated: false,
  bodyHtml: `<p>Hi,</p><p>Please see the CVs attached.</p><p><b>Avery</b><br>Recruitment Consultant</p>${signature}`,
  to: ["client@example.com"], cc: [], bcc: [], hasAttachments: false, webUrl: null, scheduleNeedsReview: false, schedule: null,
};

test("the draft window opens wide and never scrolls sideways, a wide signature banner shrinking to fit", async ({ page }) => {
  await page.setViewportSize({ width: 1160, height: 920 }); // a laptop's screen
  await page.route(/\/v1\/outlook\/mail(\?|$)/, (r) => r.fulfill({ json: { connected: true, enabled: true, syncing: false, error: null, nextOffset: null,
    folders: [{ id: "in", name: "Inbox", kind: "inbox", parentId: null, unread: 0, total: 0 },
      { id: "dr", name: "Drafts", kind: "drafts", parentId: null, unread: 0, total: 1 }],
    items: [{ id: "msg_draft", folderId: "dr", conversation: "c1", subject: draft.subject, sender: "avery@example.test", senderName: "Avery",
      receivedAt: "2026-11-30T02:00:00Z", isRead: true, isDraft: true, hasAttachments: false, participants: [], webUrl: null, flagged: false }] } }));
  await page.route(/\/v1\/outlook\/drafts\/msg_draft$/, (r) => r.fulfill({ json: draft }));
  await page.route(/\/v1\/outlook\/messages\/msg_draft\/attachments/, (r) => r.fulfill({ json: { items: [], more: false } }));
  await page.addInitScript((t) => { if (window === window.top) { sessionStorage.setItem("hiringplug.token", t); localStorage.removeItem("hiringplug.outlook.editorWidth"); } }, token);
  await page.goto("/#/outlook");
  await page.getByText(draft.subject).first().click();
  const dialog = page.locator("dialog.outlook-draft-dialog");
  const picture = dialog.getByRole("img", { name: "Agency banner" });
  await expect(picture).toBeVisible();
  // As wide as the screen allows (1200 at most), less a margin.
  const box = await dialog.boundingBox();
  if (!box) throw new Error("not drawn");
  expect(box.width).toBeGreaterThanOrEqual(1160 - 34);
  // Nothing in it wider than it: no sideways scroll, the banner inside the message box, its shape kept.
  const body = dialog.locator(".outlook-dialog-body");
  const [scrollWidth, clientWidth] = await body.evaluate((el) => [el.scrollWidth, el.clientWidth]);
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  const message = await dialog.locator(".rich-box").boundingBox();
  const shown = await picture.boundingBox();
  if (!message || !shown) throw new Error("not drawn");
  expect(shown.x + shown.width).toBeLessThanOrEqual(message.x + message.width);
  expect(shown.width / shown.height).toBeCloseTo(1400 / 300, 1);
});
