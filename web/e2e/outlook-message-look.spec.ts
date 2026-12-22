// A received email and the reply to it, as a real browser lays them out
// (1.253.13): nothing of the email is cut off, squeezed or blown up. The
// mailbox and the email are invented; its HTML is what the server makes of it.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const lines = readFileSync(process.env.HP_E2E_TOKENS_FILE ?? "", "utf8").split("\n");
const token = lines[lines.findIndex((l) => l.startsWith("owner ")) + 1]?.trim();
if (!token) throw new Error("HP_E2E_TOKENS_FILE needs the demo owner's token");

// 128 pixels a side, sent with the email; its signature shows it 24 high.
const file = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" fill="#0b6e4f"/></svg>`)}`;
const wordTable = `<table style="margin-left: -5.4pt; border-collapse: collapse"><tbody><tr><td style="border: solid black 1.0pt; padding: 0cm 5.4pt">Time</td><td style="border: solid black 1.0pt">Who</td></tr></tbody></table>`;
const received = `<style>html, body { overflow: hidden }</style>`
  + `<div id="preview" style="max-height: 0; max-width: 0; opacity: 0; overflow: hidden">Only for the list of messages</div>`
  + `${wordTable}<p><img id="icon" src="${file}" height="24"></p><table width="1500"><tbody><tr><td>Wide</td><td id="far">Far</td></tr></tbody></table>`;
const quoted = `<p><br></p><hr><div>From: Arif Rahman</div><div style="background: #0f1420; color: #e8ecf3; font-family: Arial, sans-serif"><h1>Booked</h1><p><img src="${file}" height="24"></p>`
  + `<table style="table-layout: fixed; width: 0px"><colgroup><col width="170"><col width="100"></colgroup><tbody><tr><td>Mei Tan</td><td>Offer</td></tr></tbody></table></div>`;

const mail = (id: string, folderId: string, subject: string) => ({ id, folderId, conversation: id, subject, sender: "arif@northwind.example", senderName: "Arif Rahman",
  participants: [], receivedAt: "2026-12-21T02:00:00Z", isRead: true, isDraft: folderId === "dr", hasAttachments: false, webUrl: null, flagged: false });

test("an email, and the reply to it, are laid out as they were written", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  let folder = "in";
  await page.route(/\/v1\/outlook\/mail(\?|$)/, (r) => r.fulfill({ json: { connected: true, enabled: true, syncing: false, lastSyncAt: null, error: null, nextOffset: null,
    folders: [{ id: "in", name: "Inbox", kind: "inbox", parentId: null, unread: 0, total: 1 }, { id: "dr", name: "Drafts", kind: "drafts", parentId: null, unread: 0, total: 1 }],
    items: [folder === "in" ? mail("omg_got", "in", "The schedule") : mail("omg_reply", "dr", "RE: The schedule")] } }));
  await page.route(/\/v1\/outlook\/messages\/omg_\w+\/attachments/, (r) => r.fulfill({ json: { items: [], more: false } }));
  await page.route(/\/v1\/outlook\/messages\/omg_got$/, (r) => r.fulfill({ json: { text: "", truncated: false, blockedImages: 0, missingPictures: 0, importance: "normal",
    sentAt: "2026-12-21T02:00:00Z", cc: [], messageKey: null, from: { name: "Arif Rahman", address: "arif@northwind.example" }, to: [{ name: "Dana Lim", address: "dana.lim@agency.example" }], html: received } }));
  await page.route(/\/v1\/outlook\/drafts\/omg_reply/, (r) => r.fulfill({ json: { messageId: "omg_reply", version: "v1", subject: "RE: The schedule", body: "", bodyTruncated: false, bodyHtml: quoted,
    to: ["arif@northwind.example"], cc: [], bcc: [], hasAttachments: false, webUrl: null, scheduleNeedsReview: false, schedule: null } }));
  await page.addInitScript((t) => { if (window === window.top) sessionStorage.setItem("hiringplug.token", t); }, token);
  await page.goto("/#/outlook");
  await page.getByText("The schedule").first().click();

  const frame = page.frameLocator("iframe.outlook-frame");
  await expect(frame.getByText("Time")).toBeVisible();
  const at = await frame.locator("body").evaluate((body) => {
    const box = (pick: string) => { const b = body.querySelector(pick)?.getBoundingClientRect(); return { left: b?.left ?? -1, width: b?.width ?? -1, height: b?.height ?? -1 }; };
    const root = body.ownerDocument.documentElement;
    root.scrollLeft = 5000;
    const scrolled = root.scrollLeft;
    root.scrollLeft = 0;
    return { table: box("table"), icon: box("#icon"), preview: box("#preview"), scrolled };
  });
  expect(at.table.left, "the left line of a table Word sets to the left of the text is in view").toBeGreaterThanOrEqual(0.5);
  expect([at.icon.width, at.icon.height], "a picture given its height alone").toEqual([24, 24]);
  expect([at.preview.width, at.preview.height], "a line only for the list of messages").toEqual([0, 0]);
  expect(at.scrolled, "what is wider than the pane is scrolled to, though its page hides it").toBeGreaterThan(200);

  folder = "dr";
  await page.reload();
  await page.getByText("RE: The schedule").first().click();
  const message = page.locator("dialog.outlook-draft-dialog").getByRole("textbox", { name: "Message" });
  await expect(message.getByText("Booked")).toBeVisible();
  const reply = await message.evaluate((box) => {
    const icon = box.querySelector("img")?.getBoundingClientRect();
    return { heading: getComputedStyle(box.querySelector("h1") ?? box).color, icon: [icon?.width, icon?.height],
      columns: [...box.querySelectorAll("td")].map((td) => Math.round(td.getBoundingClientRect().width)) };
  });
  expect(reply).toEqual({ heading: "rgb(232, 236, 243)", icon: [24, 24], columns: [170, 100] });
  if (process.env.HP_UI_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.HP_UI_SCREENSHOT_DIR}/outlook-message-look.png` });
});
