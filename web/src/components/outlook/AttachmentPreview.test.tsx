// An attachment opened from an email shows beside it, as Outlook shows it:
// the file on the left, the message still there on the right; Close or Escape
// gives the message its width back. Without room beside it, the viewer opens
// over the page as before.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import * as files from "../../api/files";
import { ok, renderWithClient } from "../../test-utils";
import { WithPreviewBeside } from "./AttachmentPreview";
import { OutlookAttachments } from "./OutlookAttachments";
import { OutlookMessageFrame } from "./OutlookMessageFrame";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function mail() {
  vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [
    { id: "att1", fileName: "Pre-employment Medical Check.pdf", sizeBytes: 168000, downloadable: true, savable: false },
  ], more: false }));
  vi.spyOn(files, "fetchFile").mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:file", revokeObjectURL: vi.fn() }));
  if (typeof HTMLDialogElement.prototype.showModal !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
  }
}

const message = <article aria-label="The message"><p>Please find the attached.</p><OutlookAttachments messageId="omg_1" /></article>;

it("opens an attachment beside the message, and Close or Escape gives the message back its width", async () => {
  mail();
  const download = vi.spyOn(files, "downloadFrom").mockResolvedValue(undefined);
  const showing = vi.fn();
  renderWithClient(<WithPreviewBeside enabled onShowing={showing}>{message}</WithPreviewBeside>);
  fireEvent.click(await screen.findByRole("button", { name: "Pre-employment Medical Check.pdf" }));

  const preview = await screen.findByRole("region", { name: "Preview of Pre-employment Medical Check.pdf" });
  await waitFor(() => { expect(preview.querySelector("iframe")?.getAttribute("src")).toMatch(/^blob:file/); }); // the PDF itself
  expect(screen.queryByRole("dialog")).toBeNull(); // not over the page
  expect(screen.getByRole("article", { name: "The message" })).toBeTruthy(); // still there, beside it
  expect(preview.compareDocumentPosition(screen.getByRole("article")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // the file on the left
  await waitFor(() => { expect(showing).toHaveBeenLastCalledWith(true); });
  expect(document.activeElement).toBe(preview);

  fireEvent.click(within(preview).getByRole("button", { name: "Download Pre-employment Medical Check.pdf" }));
  await waitFor(() => { expect(download).toHaveBeenCalledWith("/v1/outlook/messages/omg_1/attachments/att1/file", "Pre-employment Medical Check.pdf", "application/octet-stream"); });

  fireEvent.keyDown(preview, { key: "Escape" });
  expect(screen.queryByRole("region", { name: /Preview of/ })).toBeNull();
  await waitFor(() => { expect(showing).toHaveBeenLastCalledWith(false); });

  fireEvent.click(screen.getByRole("button", { name: "Pre-employment Medical Check.pdf" }));
  fireEvent.click(await screen.findByRole("button", { name: "Close the preview" }));
  expect(screen.queryByRole("region", { name: /Preview of/ })).toBeNull();
});

it("opens it in the viewer over the page where there is no room beside the message", async () => {
  mail();
  renderWithClient(<WithPreviewBeside enabled={false}>{message}</WithPreviewBeside>);
  fireEvent.click(await screen.findByRole("button", { name: "Pre-employment Medical Check.pdf" }));
  expect(await screen.findByRole("dialog", { name: "Pre-employment Medical Check.pdf" })).toBeTruthy();
  expect(screen.queryByRole("region", { name: /Preview of/ })).toBeNull();
});

it("keeps the message as it is when the window is docked or undocked (nothing typed is lost)", () => {
  let mounted = 0;
  function Message() {
    const [typed, setTyped] = useState("");
    useEffect(() => { mounted++; }, []);
    return <textarea aria-label="Message" value={typed} onChange={(e) => { setTyped(e.target.value); }} />;
  }
  const { rerender } = renderWithClient(<WithPreviewBeside enabled><Message /></WithPreviewBeside>);
  fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: "Dear Jordan," } });
  rerender(<WithPreviewBeside enabled={false}><Message /></WithPreviewBeside>);
  rerender(<WithPreviewBeside enabled><Message /></WithPreviewBeside>);
  expect(mounted).toBe(1);
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message" }).value).toBe("Dear Jordan,");
});

it("opens a Word file beside the message as the PDF the server makes of it, and only files it can show", async () => {
  vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [
    { id: "att2", fileName: "Offer letter.docx", sizeBytes: 42000, downloadable: true, savable: true },
    { id: "att3", fileName: "Portfolio.zip", sizeBytes: 42000, downloadable: true, savable: true },
    { id: "att4", fileName: "Large CV.doc", sizeBytes: 30 << 20, downloadable: false, savable: false },
    { id: "att5", fileName: "Scanned contract.docx", sizeBytes: 15 << 20, downloadable: true, savable: false },
  ], more: false }));
  const made = vi.spyOn(files, "fetchMadeFile").mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:word", revokeObjectURL: vi.fn() }));
  renderWithClient(<WithPreviewBeside enabled>{message}</WithPreviewBeside>);
  fireEvent.click(await screen.findByRole("button", { name: "Offer letter.docx" }));
  const preview = await screen.findByRole("region", { name: "Preview of Offer letter.docx" });
  await waitFor(() => { expect(preview.querySelector("iframe")?.getAttribute("src")).toMatch(/^blob:word/); });
  expect(made).toHaveBeenCalledWith("/v1/outlook/messages/omg_1/attachments/att2/pdf", "application/pdf", expect.any(AbortSignal));
  expect(screen.queryByRole("button", { name: "Portfolio.zip" })).toBeNull(); // nothing to preview
  expect(screen.queryByRole("button", { name: "Large CV.doc" })).toBeNull(); // too large to fetch: open it in Outlook
  expect(screen.queryByRole("button", { name: "Scanned contract.docx" })).toBeNull(); // more than the AI worker takes: download it
});

// Escape went nowhere once the recruiter had clicked into the PDF (to scroll it) or into the message:
// each is a frame of its own, and a key pressed in a frame never reaches the page.
it("closes the preview with Escape after a click into the PDF: the keys come back to the preview", async () => {
  mail();
  renderWithClient(<WithPreviewBeside enabled>{message}</WithPreviewBeside>);
  fireEvent.click(await screen.findByRole("button", { name: "Pre-employment Medical Check.pdf" }));
  const preview = await screen.findByRole("region", { name: "Preview of Pre-employment Medical Check.pdf" });
  await waitFor(() => { expect(preview.querySelector("iframe[src]")).toBeTruthy(); });
  const pdf = preview.querySelector("iframe") as HTMLIFrameElement;

  pdf.focus(); // a click into the browser's PDF viewer: the page loses the keys
  expect(document.activeElement).toBe(pdf);
  fireEvent.blur(window);
  await waitFor(() => { expect(document.activeElement).toBe(preview); });
  fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
  expect(screen.queryByRole("region", { name: /Preview of/ })).toBeNull();
});

// Taking the keys back on every blur trapped keyboard users: Tab from Close into the PDF jumped back to the
// preview, and the next Tab went round to Download again, never on to the message or its reply buttons.
it("leaves the keys in the PDF when Tab or Shift+Tab put them there", async () => {
  mail();
  renderWithClient(<WithPreviewBeside enabled>{message}</WithPreviewBeside>);
  fireEvent.click(await screen.findByRole("button", { name: "Pre-employment Medical Check.pdf" }));
  const preview = await screen.findByRole("region", { name: "Preview of Pre-employment Medical Check.pdf" });
  await waitFor(() => { expect(preview.querySelector("iframe[src]")).toBeTruthy(); });
  const pdf = preview.querySelector("iframe") as HTMLIFrameElement;
  const close = within(preview).getByRole("button", { name: "Close the preview" });

  fireEvent.keyDown(close, { key: "Tab" });
  pdf.focus();
  fireEvent.blur(window);
  await new Promise((done) => setTimeout(done, 10));
  expect(document.activeElement).toBe(pdf);

  const back = within(screen.getByRole("article", { name: "The message" })).getByRole("button", { name: "Download Pre-employment Medical Check.pdf" });
  back.focus();
  fireEvent.keyDown(back, { key: "Tab", shiftKey: true }); // from the message side, backwards
  pdf.focus();
  fireEvent.blur(window);
  await new Promise((done) => setTimeout(done, 10));
  expect(document.activeElement).toBe(pdf);
  expect(screen.getByRole("region", { name: /Preview of/ })).toBeTruthy();
});

it("leaves the keys where they are when the window loses them to something else", async () => {
  mail();
  renderWithClient(<WithPreviewBeside enabled>{message}<textarea aria-label="Reply" /></WithPreviewBeside>);
  fireEvent.click(await screen.findByRole("button", { name: "Pre-employment Medical Check.pdf" }));
  await screen.findByRole("region", { name: /Preview of/ });
  const reply = screen.getByRole("textbox", { name: "Reply" });
  reply.focus();
  fireEvent.blur(window); // another window or tab
  await new Promise((done) => setTimeout(done, 10));
  expect(document.activeElement).toBe(reply); // not a frame of the preview's: left alone
});

it("closes the preview with Escape pressed in the message's own frame", async () => {
  mail();
  renderWithClient(<WithPreviewBeside enabled>
    <OutlookMessageFrame html="<p>Please find the attached.</p>" blockedImages={0} title="Message: Medical check" />
    <OutlookAttachments messageId="omg_1" />
  </WithPreviewBeside>);
  fireEvent.click(await screen.findByRole("button", { name: "Pre-employment Medical Check.pdf" }));
  await screen.findByRole("region", { name: /Preview of/ });
  const frame = screen.getByTitle<HTMLIFrameElement>("Message: Medical check");
  fireEvent.load(frame);
  const inside = frame.contentDocument as Document;
  const other = new KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true });
  act(() => { inside.body.dispatchEvent(other); });
  expect(screen.getByRole("region", { name: /Preview of/ })).toBeTruthy(); // other keys stay in the message
  const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  act(() => { inside.body.dispatchEvent(escape); });
  expect(screen.queryByRole("region", { name: /Preview of/ })).toBeNull();
  expect(escape.defaultPrevented).toBe(true);
});

it("still hands Escape on from the message after its frame is drawn afresh (Show pictures)", async () => {
  mail();
  renderWithClient(<WithPreviewBeside enabled>
    <OutlookMessageFrame html={`<p>Hello</p><img data-hp-src="https://pictures.test/logo.png">`} blockedImages={1} holdPictures
      title="Message: Medical check" />
    <OutlookAttachments messageId="omg_1" />
  </WithPreviewBeside>);
  fireEvent.click(await screen.findByRole("button", { name: "Show pictures" }));
  const frame = screen.getByTitle<HTMLIFrameElement>("Message: Medical check");
  expect(frame.getAttribute("srcdoc")).toContain(`src="https://pictures.test/logo.png"`);
  fireEvent.load(frame);
  fireEvent.click(await screen.findByRole("button", { name: "Pre-employment Medical Check.pdf" }));
  await screen.findByRole("region", { name: /Preview of/ });
  act(() => { (frame.contentDocument as Document).body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
  expect(screen.queryByRole("region", { name: /Preview of/ })).toBeNull();
});
