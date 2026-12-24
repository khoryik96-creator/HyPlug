// The docked mail panel's small boxes, in a real browser: each whole, though the
// panel and its message list scroll and cut off what runs out of them. The box
// under an imported CV was cut at the panel's left edge but for its last word.
// The mailbox is invented (the demo company has none).
import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";

const lines = readFileSync(process.env.HP_E2E_TOKENS_FILE ?? "", "utf8").split("\n");
const token = lines[lines.findIndex((l) => l.startsWith("owner ")) + 1]?.trim();
if (!token) throw new Error("HP_E2E_TOKENS_FILE needs the demo owner's token");
const userId = (JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()) as { sub: string }).sub;

const folder = (id: string, name: string, kind: string | null) => ({ id, name, kind, parentId: null, unread: 0, total: 40 });
const FOLDERS = [folder("in", "Inbox", "inbox"), folder("ar", "Archive", "archive"), folder("cl", "Northwind Trading Sdn Bhd, Shah Alam", null),
  ...["Job alerts", "Clients", "Interviews", "Offers sent", "Payroll", "Suppliers", "Visas", "CVs to read"].map((name) => folder(name, name, null))];
const MESSAGE = { id: "omg_1", folderId: "in", conversation: "c", subject: "Two candidates", sender: "farah.aziz@example.test", senderName: "Farah Aziz", participants: [],
  receivedAt: "2026-12-24T01:40:00Z", isRead: true, isDraft: false, hasAttachments: true, webUrl: null, flagged: false };
// Names this long put a file's buttons under it, at the panel's left.
const FILES = ["Dana Lim - Senior Logistics Executive - Resume December 2026.pdf", "Arif Rahman - Warehouse and Transport Supervisor - CV.pdf"]
  .map((fileName, i) => ({ id: `f${String(i)}`, fileName, sizeBytes: 214_000, downloadable: true, savable: true }));
const NAME = "Nur Farah Aziz binti Arif Rahman (Warehouse and Transport Supervisor)";

async function openDockedMail(page: Page) {
  const at = new Date().toISOString();
  const kept = FILES.map((f, i) => ({ userId, messageId: MESSAGE.id, attachmentId: f.id, fileName: f.fileName, status: "created", importId: "cvi_1", itemId: `i${String(i)}`, candidateId: `cand_${String(i)}`, at, doneAt: at, seen: true }));
  await page.addInitScript(([t, imports]) => {
    if (window !== window.top) return;
    sessionStorage.setItem("hiringplug.token", t ?? "");
    localStorage.setItem("hiringplug.outlook.cvImports", imports ?? "");
  }, [token, JSON.stringify(kept)]);
  await page.route(/\/v1\/cv-imports(\?|$)/, (r) => r.fulfill({ json: { items: [{ id: "cvi_1", source: "direct", createdAt: at, counts: { reading: 0, created: 2, added: 0, unread: 0, failed: 0, duplicate: 0 },
    items: kept.map((k) => ({ id: k.itemId, fileName: k.fileName, status: k.status, candidateId: k.candidateId, candidateName: NAME, error: null, updatedAt: at })) }] } }));
  await page.route(/\/v1\/outlook\/mail(\?|$)/, (r) => r.fulfill({ json: { connected: true, enabled: true, syncing: false, error: null, nextOffset: null, folders: FOLDERS, items: [MESSAGE] } }));
  await page.route(/\/v1\/outlook\/messages\/omg_1$/, (r) => r.fulfill({ json: { text: "Two CVs for you.", truncated: false, html: null, blockedImages: 0, missingPictures: 0, importance: "normal",
    from: { name: "Farah Aziz", address: "farah.aziz@example.test" }, to: [], cc: [], sentAt: MESSAGE.receivedAt } }));
  await page.route(/\/v1\/outlook\/messages\/omg_1\/attachments$/, (r) => r.fulfill({ json: { items: FILES, more: false } }));
  await page.goto("/#/candidates");
  await page.locator(".bell").waitFor(); // the bar has its last icon: nothing moves under the pointer
  await page.getByRole("link", { name: "Outlook" }).hover();
  await page.getByRole("group", { name: "Outlook options" }).getByRole("button", { name: "Dock" }).click();
  const dock = page.getByRole("complementary", { name: "Mail dock" });
  await dock.getByRole("button", { name: /Two candidates/ }).click();
  return dock;
}

/** The box is inside the panel, and a press at each of its corners reaches it: nothing cuts it off or lies over it. */
async function expectWhole(box: Locator, dock: Locator) {
  await expect(box).toBeVisible();
  const [b, d] = [await box.boundingBox(), await dock.boundingBox()];
  if (!b || !d) throw new Error("not drawn");
  expect(b.x).toBeGreaterThanOrEqual(d.x);
  expect(b.x + b.width).toBeLessThanOrEqual(d.x + d.width);
  expect(await box.evaluate((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return [[left + 6, top + 6], [right - 6, top + 6], [left + 6, bottom - 6], [right - 6, bottom - 6]].map(([x = 0, y = 0]) => el.contains(document.elementFromPoint(x, y)));
  })).toEqual([true, true, true, true]);
}

for (const [width, height] of [[1060, 900], [1361, 640]] as const) {
  test(`an imported CV's box and Move to are whole in the docked panel of a ${String(width)} by ${String(height)} window`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const dock = await openDockedMail(page);
    const ticks = dock.getByLabel(/^Uploaded: /), boxes = dock.locator(".outlook-import-panel");
    for (const i of [0, 1]) {
      await ticks.nth(i).click();
      await expect(boxes.nth(i).getByRole("link", { name: NAME })).toBeVisible();
      await expectWhole(boxes.nth(i), dock);
      await page.keyboard.press("Escape");
      await expect(boxes.nth(i)).toBeHidden();
    }
    await expect(dock, "Escape closed the box alone").toBeVisible();
    await dock.getByLabel("Move to", { exact: true }).click(); // its list ends just under the button
    await expectWhole(dock.getByRole("menu", { name: "Move to folder" }), dock);
  });
}

test("a Move to list with more folders than there is room for is whole each time it opens, down to its last folder", async ({ page }) => {
  await page.setViewportSize({ width: 1361, height: 560 });
  const dock = await openDockedMail(page);
  const button = dock.getByLabel("Move to", { exact: true }), list = dock.getByRole("menu", { name: "Move to folder" });
  await button.click();
  await expectWhole(list, dock);
  await page.keyboard.press("Escape");
  await dock.evaluate((el) => { el.scrollTop = 20; }); // a little more room under the button than it had
  await button.click();
  await expectWhole(list, dock);
  await list.hover();
  await page.mouse.wheel(0, 1000);
  await expect(list.getByRole("menuitem").last()).toBeInViewport({ ratio: 1 });
});
