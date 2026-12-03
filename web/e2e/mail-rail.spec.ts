// The docked mail panel's folders as a rail of icons, in a real browser: the
// mail beside the rail, each folder named on hover beside its icon (the
// panel's last action too); with no folders yet, no rail and the mail across
// the whole panel. The mailbox is invented (the demo company has none).
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

const lines = readFileSync(process.env.HP_E2E_TOKENS_FILE ?? "", "utf8").split("\n");
const token = lines[lines.findIndex((l) => l.startsWith("owner ")) + 1]?.trim();
if (!token) throw new Error("HP_E2E_TOKENS_FILE needs the demo owner's token");

const folder = (id: string, name: string, kind: string | null, unread: number) => ({ id, name, kind, parentId: null, unread, total: unread + 40 });
const FOLDERS = [folder("in", "Inbox", "inbox", 12), folder("js", "Jobstreet", null, 127), folder("se", "Sent Items", "sentitems", 0)];

async function dockMail(page: Page, folders: typeof FOLDERS) {
  await page.route(/\/v1\/outlook\/mail(\?|$)/, (r) => r.fulfill({ json: { connected: true, enabled: true, syncing: false, error: null, nextOffset: null, folders, items: [] } }));
  await page.addInitScript((t) => { if (window === window.top) sessionStorage.setItem("hiringplug.token", t); }, token);
  await page.goto("/#/candidates");
  await page.locator(".bell").waitFor(); // the bar has its last icon: nothing moves under the pointer
  await page.getByRole("link", { name: "Outlook" }).hover(); // its dock button shows under it
  await page.getByRole("group", { name: "Outlook options" }).getByRole("button", { name: "Dock" }).click();
  return page.getByRole("complementary", { name: "Mail dock" });
}

test("the mail sits beside the rail, and each name shows beside its icon", async ({ page }) => {
  const dock = await dockMail(page, FOLDERS);
  const rail = dock.getByRole("navigation", { name: "Outlook folders" });
  await expect(rail.getByRole("button", { name: "Jobstreet, 127 unread" })).toBeVisible();
  const railBox = await rail.boundingBox();
  const mailBox = await dock.locator(".outlook-content").boundingBox();
  if (!railBox || !mailBox) throw new Error("not drawn");
  expect(mailBox.x).toBeGreaterThanOrEqual(railBox.x + railBox.width - 1);
  // Every name on hover, the panel's actions' too, to the right of its icon and level with it.
  const tips = await rail.locator("[data-tip]").evaluateAll((buttons) => buttons.map((b) => {
    const tip = getComputedStyle(b, "::after");
    return { name: b.getAttribute("data-tip"), right: tip.right === "auto" || parseFloat(tip.left) > b.getBoundingClientRect().width, transform: tip.transform };
  }));
  expect(tips.length).toBeGreaterThan(3);
  for (const t of tips) {
    expect(t.right, `${t.name ?? ""} to the right`).toBe(true);
    expect(t.transform, `${t.name ?? ""} level with its icon`).not.toBe("none");
  }
});

test("with no folders yet, there is no rail and the mail takes the whole panel", async ({ page }) => {
  const dock = await dockMail(page, []);
  const workspace = dock.locator(".outlook-workspace");
  await expect(workspace).toBeVisible();
  await expect(dock.getByRole("navigation", { name: "Outlook folders" })).toHaveCount(0);
  // One column, not the rail's grid (whose first column would take the mail, as wide as its content).
  expect(await workspace.evaluate((el) => getComputedStyle(el).display)).toBe("block");
  const box = await workspace.boundingBox();
  const mail = await dock.locator(".outlook-content").boundingBox();
  if (!box || !mail) throw new Error("not drawn");
  expect(mail.width).toBeGreaterThanOrEqual(box.width - 2); // the whole panel (inside its border), not a column of it
});
