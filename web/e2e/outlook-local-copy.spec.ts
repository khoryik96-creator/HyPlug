// An email opened once opens from this browser's copy after the page is
// reloaded, without asking the server; the newest emails of the list are
// saved ahead of a click. The mailbox is invented (the demo company has none).
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const lines = readFileSync(process.env.HP_E2E_TOKENS_FILE ?? "", "utf8").split("\n");
const token = lines[lines.findIndex((l) => l.startsWith("owner ")) + 1]?.trim();
if (!token) throw new Error("HP_E2E_TOKENS_FILE needs the demo owner's token");

const mail = (id: string, subject: string) => ({ id, folderId: "in", conversation: id, subject, sender: "nadia@example.test", senderName: "Nadia Lim",
  participants: [], receivedAt: "2026-12-01T08:00:00Z", isRead: true, isDraft: false, hasAttachments: false, webUrl: null, flagged: false });

test("an email opened once opens from this browser's copy after a reload", async ({ page }) => {
  const asked: string[] = [];
  await page.route(/\/v1\/outlook\/mail(\?|$)/, (r) => r.fulfill({ json: { connected: true, enabled: true, syncing: false, lastSyncAt: null, error: null, nextOffset: null,
    folders: [{ id: "in", name: "Inbox", kind: "inbox", parentId: null, unread: 0, total: 2 }],
    items: [mail("omg_1", "Interview on Tuesday"), mail("omg_2", "Shortlist for the DBA role")] } }));
  await page.route(/\/v1\/outlook\/messages\/omg_\d$/, (r) => {
    const id = new URL(r.request().url()).pathname.split("/").pop() ?? "";
    asked.push(id);
    return r.fulfill({ json: { text: "", truncated: false, blockedImages: 0, importance: "normal", sentAt: "2026-12-01T08:00:00Z", cc: [], messageKey: null,
      html: `<p>The body of ${id}</p>`, from: { name: "Nadia Lim", address: "nadia@example.test" }, to: [] } });
  });
  await page.addInitScript((t) => { if (window === window.top) sessionStorage.setItem("hiringplug.token", t); }, token);
  await page.goto("/#/outlook");
  await expect.poll(() => [...asked].sort()).toEqual(["omg_1", "omg_2"]); // the newest saved ahead of a click

  await page.reload();
  await page.getByText("Shortlist for the DBA role").click();
  await expect(page.frameLocator("iframe").getByText("The body of omg_2")).toBeVisible();
  expect(asked.filter((id) => id === "omg_2")).toHaveLength(1); // from this browser's copy, not the server
});
