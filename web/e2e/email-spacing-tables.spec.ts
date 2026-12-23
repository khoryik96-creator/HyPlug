// Line spacing and tables in the message, in a real browser (1.260.0): what
// Chrome makes of a paste, of Bullets and of a click is not what jsdom does.
// What is written is read back as the server would send it (its preview).
// Nothing is saved or sent; the mailbox and all names are invented.
import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";

const lines = readFileSync(process.env.HP_E2E_TOKENS_FILE ?? "", "utf8").split("\n");
const token = lines[lines.findIndex((l) => l.startsWith("owner ")) + 1]?.trim();
if (!token) throw new Error("HP_E2E_TOKENS_FILE needs the demo owner's token");

test.beforeEach(async ({ page }) => {
  await page.addInitScript((t) => { if (window === window.top) sessionStorage.setItem("hiringplug.token", t); }, token);
});

/** A new template's message, empty. */
async function template(page: Page): Promise<Locator> {
  await page.goto("/#/email-templates");
  await page.getByRole("button", { name: "Add template" }).click();
  const message = page.getByRole("textbox", { name: "Message" });
  await message.click();
  return message;
}
const choose = async (page: Page, menu: string, role: "menuitem" | "menuitemradio" | "button", name: string) => {
  await page.getByRole("button", { name: menu, exact: true }).click();
  await page.getByRole(role, { name, exact: true }).click();
};
/** The message as it would be sent. */
async function sent(page: Page, message: Locator): Promise<string> {
  const res = await page.request.post("/v1/email-previews", {
    headers: { Authorization: `Bearer ${token ?? ""}` }, data: { subject: "Shortlist", bodyHtml: await message.innerHTML(), timeZone: "Asia/Kuala_Lumpur" },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { bodyHtml: string }).bodyHtml;
}

test("the space taken from lines pasted from Word, and bullets made of spaced lines, are sent as they look", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const message = await template(page);
  await page.evaluate(async () => {
    const line = (words: string) => `<p class="MsoNormal" style="margin:0in;font-size:11pt;font-family:Calibri,sans-serif">${words}</p>`;
    await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([line("Hi Mei,") + line("Dana Lim can start in June.")], { type: "text/html" }) })]);
  });
  await page.keyboard.press("Control+V");
  await expect(message).toContainText("Dana Lim");
  await page.keyboard.press("Control+A");
  await choose(page, "Line spacing", "menuitem", "Remove space after paragraph");
  expect((await sent(page, message)).match(/margin: ?0in/g), "all four sides in one margin, as Chrome writes it back").toHaveLength(2);
  await choose(page, "Line spacing", "menuitem", "Add space after paragraph");
  expect((await sent(page, message)).match(/margin: 0in 0in 12pt/g)).toHaveLength(2);

  await choose(page, "Line spacing", "menuitemradio", "2.0");
  await page.getByRole("button", { name: "Bullets" }).click();
  const list = await sent(page, message);
  expect(list.match(/<li style="[^"]*line-height: 2.4/g), "each item is spaced").toHaveLength(2);
  expect(list, "no spaced, empty paragraph left beside it").not.toMatch(/<p style="[^"]*line-height/);
  await page.getByRole("button", { name: "Bullets" }).click();
  expect((await sent(page, message)).match(/<p style="[^"]*line-height: 2.4/g), "and lines again").toHaveLength(2);
});

test("a list started on an empty line, and the line after it, are spaced as the message is", async ({ page }) => {
  const message = await template(page);
  await page.keyboard.type("Hi Mei,");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Two people fit:");
  await page.keyboard.press("Control+A");
  await choose(page, "Line spacing", "menuitemradio", "2.0");
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Bullets" }).click();
  for (const words of ["Dana Lim", "Nurul Huda"]) {
    await page.keyboard.type(words);
    await page.keyboard.press("Enter");
  }
  await page.keyboard.press("Enter"); // out of the list
  await page.keyboard.type("Shall we call?");
  const mail = await sent(page, message);
  expect(mail.match(/<li style="[^"]*line-height: 2.4[^"]*">(?:Dana Lim|Nurul Huda)</g), "each item is spaced").toHaveLength(2);
  expect(mail, "and the line under the list").toMatch(/<(?:p|div) style="[^"]*line-height: 2.4[^"]*">Shall we call\?</);
});

test("a table put in between two blocks does not break the table above it", async ({ page }) => {
  const message = await template(page);
  await page.keyboard.press("Control+A"); // the empty paragraph a new template starts with, or it would be left under the table
  await page.keyboard.press("Backspace");
  await page.keyboard.type("Hi Mei,");
  await choose(page, "Insert table", "button", "2 columns, 2 rows");
  for (const words of ["Candidate", "Notice", "Dana Lim", "1 month"]) {
    await page.keyboard.type(words);
    if (words !== "1 month") await page.keyboard.press("Tab");
  }
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Backspace"); // the empty line under it goes: the caret is after the table, in no line
  expect(await message.evaluate((box) => box.lastElementChild?.tagName)).toBe("TABLE");
  await choose(page, "Insert table", "button", "2 columns, 2 rows");
  await expect(message.locator("table")).toHaveCount(2);
  await expect(message.locator("table table, tr > table")).toHaveCount(0);
  await expect(message.locator("table").first()).toHaveText("CandidateNoticeDana Lim1 month");
  // As a mail app reads it: words between rows and cells would be thrown out of their table.
  const read = await page.evaluate((html) => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    return [...doc.querySelectorAll("table")].map((t) => [...t.rows].map((r) => [...r.cells].map((c) => c.textContent.trim())));
  }, await sent(page, message));
  expect(read).toEqual([[["Candidate", "Notice"], ["Dana Lim", "1 month"]], [["", ""], ["", ""]]]);
});

test("words dragged over in a table are the ones selected: its tools do not move the message", async ({ page }) => {
  const rows = [1, 2, 3, 4].map((n) => `<tr><td style="border:1px solid black">Row ${String(n)}</td><td style="border:1px solid black">words${String(n)} here</td></tr>`).join("");
  const draft = { messageId: "msg_draft", version: "v1", subject: "RE: Senior Auditor", body: "", bodyTruncated: false,
    bodyHtml: `<p>Hi Mei,</p><table style="border-collapse:collapse"><thead><tr><th>Candidate</th><th>Notice</th></tr></thead><tbody>${rows}</tbody></table><p>Regards</p>`,
    to: ["mei@example.test"], cc: [], bcc: [], hasAttachments: false, webUrl: null, scheduleNeedsReview: false, schedule: null };
  await page.route(/\/v1\/outlook\/mail(\?|$)/, (r) => r.fulfill({ json: { connected: true, enabled: true, syncing: false, lastSyncAt: null, error: null, nextOffset: null,
    folders: [{ id: "in", name: "Inbox", kind: "inbox", parentId: null, unread: 0, total: 0 }, { id: "dr", name: "Drafts", kind: "drafts", parentId: null, unread: 0, total: 1 }],
    items: [{ id: "msg_draft", folderId: "dr", conversation: "c1", subject: draft.subject, sender: "farah@example.test", senderName: "Farah Aziz", participants: [],
      receivedAt: "2026-11-30T02:00:00Z", isRead: true, isDraft: true, hasAttachments: false, webUrl: null, flagged: false }] } }));
  await page.route(/\/v1\/outlook\/drafts\/msg_draft$/, (r) => r.fulfill({ json: draft }));
  await page.route(/\/v1\/outlook\/messages\/msg_draft\/attachments/, (r) => r.fulfill({ json: { items: [], more: false } }));
  // At the width of a laptop and of a small window, where the tools have a line of their own.
  for (const width of [1366, 800]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#/calendar");
    await page.goto("/#/outlook");
    await page.getByText(draft.subject).first().click();
    const dialog = page.locator("dialog.outlook-draft-dialog"), message = dialog.getByRole("textbox", { name: "Message" });
    const words = message.getByText("words3 here"), toolbar = dialog.getByRole("toolbar", { name: "Formatting" });
    for (const from of ["Hi Mei,", "Candidate"]) { // the caret in the text, then in the headings
      await message.getByText(from).click();
      const height = (await toolbar.boundingBox())?.height;
      const at = await words.evaluate((cell) => {
        const range = document.createRange(), text = cell.firstChild as Text;
        range.setStart(text, 0);
        range.setEnd(text, "words3".length);
        const { left, right, top, bottom } = range.getBoundingClientRect();
        return { left, right, y: (top + bottom) / 2 };
      });
      await page.mouse.move(at.left + 1, at.y);
      await page.mouse.down();
      await page.mouse.move(at.right - 1, at.y, { steps: 5 });
      await page.mouse.up();
      expect(await page.evaluate(() => getSelection()?.toString()), `${String(width)} px, from ${from}`).toBe("words3");
      expect((await toolbar.boundingBox())?.height).toBe(height);
      await expect(dialog.getByRole("button", { name: "Delete column" })).toBeVisible();
    }
    await message.getByText("Hi Mei,").click();
    await expect(dialog.getByRole("button", { name: "Delete column" })).toBeHidden();
    await page.keyboard.press("Escape");
  }
});
