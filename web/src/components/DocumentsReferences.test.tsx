// Reference files on CV and files (1.158.0): listed under References, never read as a CV.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Document } from "../api/client";
import { ok, renderWithClient, testCandidate } from "../test-utils";
import { Documents } from "./Documents";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const doc = (over: Partial<Document>): Document => ({
  id: "doc_1", candidateId: "cand_1", source: "original", uploadedAs: over.source ?? "original", main: false, fileName: "Siti CV.pdf", contentType: "application/pdf", sizeBytes: 1000,
  sha256: "0".repeat(64), status: "extracted", pageCount: 1, extractor: "pdf", errorMessage: null, extractionWarnings: [],
  parseStatus: "parsed", parseError: null, pdfStatus: null, createdAt: "2026-11-03T00:00:00Z", updatedAt: "2026-11-03T00:00:00Z", ...over,
});

describe("reference files on CV and files", () => {
  it("lists a referee's file under References, asking for it with the CVs, never offering to read it as a CV", async () => {
    const cv = doc({ id: "doc_cv", fileName: "Siti CV.txt", contentType: "text/plain", extractedText: "CV text" });
    const ref = doc({ id: "doc_ref", fileName: "Reference - Tan.txt", source: "reference", contentType: "text/plain", parseStatus: null,
      extractedText: "Reference text", createdAt: "2026-12-09T00:00:00Z" });
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string, init: { params: { path: { documentId?: string } } }) => Promise.resolve(ok(
      path === "/v1/candidates/{candidateId}/documents" ? { items: [ref, cv] } : init.params.path.documentId === ref.id ? ref : cv,
    ))) as never);
    const del = vi.spyOn(api, "DELETE").mockResolvedValue(ok(undefined));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithClient(<Documents candidate={testCandidate()} canUpload canEdit permissions={["documents:read", "documents:delete"]} />);
    const library = await screen.findByRole("navigation", { name: "Candidate files" });
    expect(await screen.findByText("CV text")).toBeTruthy(); // their CV is shown first, not the newer reference
    expect(within(library).getByRole("heading", { name: "References" })).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/v1/candidates/{candidateId}/documents", { params: { path: { candidateId: testCandidate().id }, query: { references: true } } });
    fireEvent.click(within(library).getByRole("button", { name: /Reference - Tan.txt/ }));
    expect(await screen.findByText("Reference text")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Read details" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Review details" })).toBeNull();
    fireEvent.click(screen.getByLabelText("More for Reference - Tan.txt"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete this reference file" }));
    expect(confirm).toHaveBeenCalledWith('Delete the reference file "Reference - Tan.txt"? Its reference check stays, showing the file as removed; this cannot be undone.');
    await waitFor(() => { expect(del).toHaveBeenCalledWith("/v1/documents/{documentId}", { params: { path: { documentId: "doc_ref" } } }); });
  });

  it("moving a reference file to the Bin refreshes its note, so it says the file was removed", async () => {
    const ref = doc({ id: "doc_ref", fileName: "Reference - Tan.txt", source: "reference", contentType: "text/plain", parseStatus: null,
      extractedText: "Reference text" });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/candidates/{candidateId}/documents" ? { items: [ref] } : ref,
    ))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "bin_1" }));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { client } = renderWithClient(<Documents candidate={testCandidate()} canUpload canEdit permissions={["documents:read", "bin:manage"]} />);
    const refreshed = vi.spyOn(client, "invalidateQueries");
    fireEvent.click(await screen.findByLabelText("More for Reference - Tan.txt"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Move to Bin" }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/bin", { body: { kind: "document", id: "doc_ref" } }); });
    const id = testCandidate().id;
    await waitFor(() => { expect(refreshed).toHaveBeenCalledWith({ queryKey: ["notes", "candidate", id] }); });
    expect(refreshed).toHaveBeenCalledWith({ queryKey: ["activity", "candidate", id] });
  });
});
