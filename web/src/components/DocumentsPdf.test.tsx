// A formatted CV (a Word file) downloaded as PDF from the CV list's menu, once
// its PDF copy is made, under the Word file's name ending .pdf.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type Document } from "../api/client";
import { ok, renderWithClient, testCandidate } from "../test-utils";
import { Documents } from "./Documents";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const formatted = (id: string, fileName: string, pdfStatus: Document["pdfStatus"]): Document => ({
  id, candidateId: "cand_1", source: "formatted", uploadedAs: "formatted", main: false, fileName, contentType: WORD, sizeBytes: 1000, sha256: "0".repeat(64),
  status: "extracted", pageCount: 1, extractor: "docx", errorMessage: null, extractionWarnings: [], parseStatus: "parsed",
  parseError: null, pdfStatus, createdAt: "2026-11-03T00:00:00Z", updatedAt: "2026-11-03T00:00:00Z",
});

it("offers a formatted CV as PDF from its menu once its PDF copy is made, named after the Word file", async () => {
  const items = [formatted("doc_f", "Contoh CV - Siti.docx", "ready"), formatted("doc_g", "Contoh CV - Candidate C-7.docx", "queued")];
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { path?: { documentId?: string } } }) => Promise.resolve(ok(
    path === "/v1/documents/{documentId}" ? items.find((d) => d.id === init?.params?.path?.documentId) ?? items[0] : { items },
  ))) as never);
  const fetched = vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.resolve(new Response("pdf", { status: 200 })));
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:pdf", revokeObjectURL: vi.fn() }));
  const saved: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download); });
  renderWithClient(<Documents candidate={testCandidate()} canUpload canEdit permissions={["cvformats:create"]} />);
  const library = await screen.findByRole("navigation", { name: "Candidate files" });
  fireEvent.click(within(library).getByRole("button", { name: /Contoh CV - Siti\.docx/ }));
  fireEvent.click(await screen.findByLabelText("More for Contoh CV - Siti.docx"));
  fireEvent.click(screen.getByRole("menuitem", { name: "Download as PDF" }));
  await waitFor(() => { expect(saved).toEqual(["Contoh CV - Siti.pdf"]); });
  expect(fetched.mock.calls.map(([input]) => input as string)).toContain("/v1/documents/doc_f/pdf");
  // Its PDF copy still being made: only the Word file for now.
  fireEvent.click(within(library).getByRole("button", { name: /Candidate C-7\.docx/ }));
  fireEvent.click(await screen.findByLabelText("More for Contoh CV - Candidate C-7.docx"));
  expect(screen.getByRole("menuitem", { name: "Download the Word file" })).toBeTruthy();
  expect(screen.queryByRole("menuitem", { name: "Download as PDF" })).toBeNull();
});
