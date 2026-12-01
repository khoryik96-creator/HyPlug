// A CV attached to an Outlook draft from HyPlug (Candidate details & CVs) is
// seen in the draft's attachment list, a Word CV too: HyPlug's own copy, its
// PDF, opens in the viewer. Any other Word file opens as the PDF the server
// makes of it.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type Document } from "../../api/client";
import * as files from "../../api/files";
import { ok, renderWithClient } from "../../test-utils";
import { attachedCv } from "./AttachCv";
import { OutlookAttachments } from "./OutlookAttachments";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const doc = (over: Partial<Document>) => ({ id: "doc_1", fileName: "Hyppies CV - Siti.docx", contentType: WORD, pdfStatus: "ready", ...over }) as Document;

it("knows where each CV attached from HyPlug is seen: its PDF, as it is or as its Word file's PDF copy", () => {
  expect(attachedCv(doc({}), true)).toEqual({ fileName: "Hyppies CV - Siti.pdf", view: "/v1/documents/doc_1/pdf" });
  expect(attachedCv(doc({}), false)).toEqual({ fileName: "Hyppies CV - Siti.docx", view: "/v1/documents/doc_1/pdf" });
  expect(attachedCv(doc({ pdfStatus: "queued" }), false)).toEqual({ fileName: "Hyppies CV - Siti.docx", view: null }); // no PDF copy yet
  expect(attachedCv(doc({ fileName: "Siti.pdf", contentType: "application/pdf", pdfStatus: null }), false))
    .toEqual({ fileName: "Siti.pdf", view: "/v1/documents/doc_1/file" });
});

it("opens a Word CV attached from HyPlug in the viewer, from HyPlug's PDF copy; other Word files as the PDF made of them", async () => {
  vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [
    { id: "att1", fileName: "Hyppies CV - Siti.docx", sizeBytes: 40000, downloadable: true, savable: true },
    { id: "att2", fileName: "Terms.docx", sizeBytes: 9000, downloadable: true, savable: true },
  ], more: false }));
  const fetched = vi.spyOn(files, "fetchFile").mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
  const made = vi.spyOn(files, "fetchMadeFile").mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:cv", revokeObjectURL: vi.fn() }));
  if (typeof HTMLDialogElement.prototype.showModal !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
  }
  renderWithClient(<OutlookAttachments messageId="omg_draft" views={{ "Hyppies CV - Siti.docx": "/v1/documents/doc_1/pdf" }} remove={{ disabled: false, onPick: vi.fn() }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Hyppies CV - Siti.docx" }));
  const viewer = await screen.findByRole("dialog", { name: "Hyppies CV - Siti.docx" });
  await waitFor(() => { expect(fetched).toHaveBeenCalledWith("/v1/documents/doc_1/pdf", "application/pdf", expect.any(AbortSignal)); });
  expect(await within(viewer).findByTitle("Hyppies CV - Siti.docx")).toBeTruthy();
  expect(made).not.toHaveBeenCalled(); // HyPlug's copy needs nothing made
  fireEvent.click(within(viewer).getByRole("button", { name: "Close" }));

  fireEvent.click(screen.getByRole("button", { name: "Terms.docx" })); // not from HyPlug: the server makes its PDF
  await screen.findByRole("dialog", { name: "Terms.docx" });
  await waitFor(() => { expect(made).toHaveBeenCalledWith("/v1/outlook/messages/omg_draft/attachments/att2/pdf", "application/pdf", expect.any(AbortSignal)); });
});
