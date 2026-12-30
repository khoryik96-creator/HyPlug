import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Document } from "../api/client";
import { ok, renderWithClient, testCandidate } from "../test-utils";
import { latestCv } from "./CvPane";
import { Documents } from "./Documents";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const doc = (over: Partial<Document>): Document => ({
  id: "doc_1", candidateId: "cand_1", source: "original", uploadedAs: over.source ?? "original", main: false, fileName: "Siti CV.txt",
  contentType: "text/plain", sizeBytes: 1000, sha256: "0".repeat(64), status: "extracted", pageCount: 1, extractor: "txt", errorMessage: null,
  extractionWarnings: [], parseStatus: null, parseError: null, pdfStatus: null, createdAt: "2026-11-03T00:00:00Z", updatedAt: "2026-11-03T00:00:00Z",
  ...over,
});

function setup(items: Document[]) {
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { path?: { documentId?: string } } }) => Promise.resolve(ok(
    path === "/v1/documents/{documentId}" ? { ...items.find((d) => d.id === init?.params?.path?.documentId), extractedText: `text of ${init?.params?.path?.documentId ?? ""}` } : { items },
  ))) as never);
  const patch = vi.spyOn(api, "PATCH").mockImplementation((() => Promise.resolve(ok(items[0]))) as never);
  renderWithClient(<Documents candidate={testCandidate()} canUpload canEdit permissions={["documents:read", "documents:create", "documents:delete"]} />);
  return { patch };
}

describe("tagging CVs (1.228.0)", () => {
  it("opens the main CV, first in its list and marked, not the newest", async () => {
    const newest = doc({ id: "doc_new", fileName: "Siti CV 2026.txt", createdAt: "2026-12-01T00:00:00Z" });
    const main = doc({ id: "doc_main", fileName: "Siti CV.txt", main: true });
    setup([newest, main]);
    expect(await screen.findByText("text of doc_main")).toBeTruthy();
    const library = screen.getByRole("navigation", { name: "Candidate files" });
    const files = within(library).getAllByRole("button");
    expect(files[0]?.textContent).toContain("Main CV");
    expect(files[0]?.textContent).toContain("Siti CV.txt");
    expect(latestCv([newest, main])?.id).toBe("doc_main");
    expect(latestCv([newest, doc({ id: "doc_old" })])?.id, "no main CV: the newest they sent").toBe("doc_new");
  });

  it("opens the CV just added, beside a main CV too, and that one again next time (1.303.0)", async () => {
    const main = doc({ id: "doc_main", main: true });
    const added = doc({ id: "doc_new", fileName: "Siti CV 2026.txt", createdAt: "2026-12-01T00:00:00Z" });
    const items = [main];
    setup(items);
    expect(await screen.findByText("text of doc_main")).toBeTruthy();
    vi.spyOn(api, "POST").mockResolvedValue(ok({ items: [] }) as never); // no CV like it yet
    vi.spyOn(globalThis, "fetch").mockImplementation(() => { items.push(added); return Promise.resolve(Response.json(added, { status: 201 })); });
    fireEvent.click(screen.getByRole("button", { name: "Upload" }));
    fireEvent.change(screen.getByLabelText("Drop the file here"), { target: { files: [new File(["Siti"], "Siti CV 2026.txt")] } });
    expect(await screen.findByText("text of doc_new")).toBeTruthy();
    expect(within(screen.getByRole("navigation", { name: "Candidate files" })).getAllByRole("button")[0]?.textContent).toContain("Main CV");
    cleanup();
    setup(items);
    expect(await screen.findByText("text of doc_main")).toBeTruthy();
  });

  it("makes a CV the main one, and tags one as formatted, from its menu", async () => {
    const { patch } = setup([doc({ id: "doc_cv" })]);
    fireEvent.click(await screen.findByLabelText("More for Siti CV.txt"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Make this the main CV" }));
    await waitFor(() => { expect(patch).toHaveBeenCalledWith("/v1/documents/{documentId}", { params: { path: { documentId: "doc_cv" } }, body: { main: true } }); });
    fireEvent.click(screen.getByLabelText("More for Siti CV.txt"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Tag as a formatted CV" }));
    await waitFor(() => { expect(patch).toHaveBeenCalledWith("/v1/documents/{documentId}", { params: { path: { documentId: "doc_cv" } }, body: { source: "formatted" } }); });
  });

  it("tags a formatted CV back as what it was, and never deletes one the candidate sent", async () => {
    const { patch } = setup([doc({ id: "doc_f", fileName: "Agency CV.txt", source: "formatted", uploadedAs: "linkedin", main: true })]);
    fireEvent.click(await screen.findByLabelText("More for Agency CV.txt"));
    expect(screen.getByRole("menuitem", { name: "No longer the main CV" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Delete this formatted CV" }), "sent by the candidate: theirs to keep").toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Tag as the candidate's own CV" }));
    await waitFor(() => { expect(patch).toHaveBeenCalledWith("/v1/documents/{documentId}", { params: { path: { documentId: "doc_f" } }, body: { source: "linkedin" } }); });
  });
});
