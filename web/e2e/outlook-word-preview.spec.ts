// A Word file attached to an email opens beside it, as Outlook previews it:
// "Making the preview…" while the server makes its PDF, then the PDF. The
// mailbox and the file are invented (the demo company has none).
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const lines = readFileSync(process.env.HP_E2E_TOKENS_FILE ?? "", "utf8").split("\n");
const token = lines[lines.findIndex((l) => l.startsWith("owner ")) + 1]?.trim();
if (!token) throw new Error("HP_E2E_TOKENS_FILE needs the demo owner's token");

/** A one-page PDF with a few lines of text (what the AI worker's LibreOffice would make). */
function pdfOf(text: string[]): Buffer {
  const content = `BT /F1 14 Tf 72 720 Td 20 TL ${text.map((t) => `(${t}) '`).join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${String(content.length)} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => { offsets.push(out.length); out += `${String(i + 1)} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF`;
  return Buffer.from(out, "latin1");
}

test("a Word file attached to an email opens beside it as the PDF the server makes of it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route(/\/v1\/outlook\/mail(\?|$)/, (r) => r.fulfill({ json: { connected: true, enabled: true, syncing: false, lastSyncAt: null, error: null, nextOffset: null,
    folders: [{ id: "in", name: "Inbox", kind: "inbox", parentId: null, unread: 0, total: 1 }],
    items: [{ id: "omg_1", folderId: "in", conversation: "c1", subject: "Offer letter for Avery Tan", sender: "hr@client.example", senderName: "Maya (HR)",
      participants: [], receivedAt: "2026-12-01T08:00:00Z", isRead: true, isDraft: false, hasAttachments: true, webUrl: null, flagged: false }] } }));
  await page.route(/\/v1\/outlook\/messages\/omg_1$/, (r) => r.fulfill({ json: { text: "", truncated: false, blockedImages: 0, missingPictures: 0,
    importance: "normal", sentAt: "2026-12-01T08:00:00Z", cc: [], html: "<p>Hi, please find the offer letter attached for Avery.</p><p>Maya</p>",
    from: { name: "Maya (HR)", address: "hr@client.example" }, to: [] } }));
  await page.route(/\/v1\/outlook\/messages\/omg_1\/attachments$/, (r) => r.fulfill({ json: { more: false, items: [
    { id: "att_word", fileName: "Offer letter - Avery Tan.docx", sizeBytes: 48_000, downloadable: true, savable: true },
  ] } }));
  let asked = 0;
  await page.route(/\/v1\/outlook\/messages\/omg_1\/attachments\/att_word\/pdf$/, (r) => {
    if (r.request().method() === "POST") {
      asked++;
      return r.fulfill({ status: 202, json: { status: asked < 2 ? "queued" : "ready", error: null } });
    }
    return r.fulfill({ body: pdfOf(["Letter of offer", "Avery Tan", "Position: Database Engineer"]), contentType: "application/octet-stream" });
  });
  await page.addInitScript((t) => { if (window === window.top) sessionStorage.setItem("hiringplug.token", t); }, token);
  await page.goto("/#/outlook");
  await page.getByText("Offer letter for Avery Tan").first().click();
  await page.getByRole("button", { name: "Offer letter - Avery Tan.docx", exact: true }).click();

  const preview = page.getByRole("region", { name: "Preview of Offer letter - Avery Tan.docx" });
  await expect(preview.getByText("Making the preview…")).toBeVisible();
  await expect(preview.locator("iframe")).toHaveAttribute("src", /^blob:/);
  expect(asked).toBe(2); // asked until it was made
  await expect(page.frameLocator("iframe.outlook-frame").getByText("please find the offer letter")).toBeVisible(); // the email still there beside it
});
