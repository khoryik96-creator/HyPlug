import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Document } from "../api/client";
import { ok, renderWithClient, testCandidate } from "../test-utils";
import { Documents } from "./Documents";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const doc = (i: number, source: Document["source"] = "original"): Document => ({
  id: `doc_${String(i)}`, candidateId: "cand_1", source, uploadedAs: source, main: false, fileName: `File ${String(i)}.pdf`, sizeBytes: 1000, contentType: "application/pdf",
  sha256: "0".repeat(64), status: "extracted", pageCount: 1, extractor: "pdf", errorMessage: null, extractionWarnings: [],
  parseStatus: "parsed", parseError: null, pdfStatus: null, createdAt: "2026-11-03T00:00:00Z", updatedAt: "2026-11-03T00:00:00Z",
});

function show(docs: Document[]) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/candidates/{candidateId}/studio-cvs" ? { items: [] } : path === "/v1/documents/{documentId}" ? docs[0] : { items: docs },
  ))) as never);
  renderWithClient(<Documents candidate={testCandidate()} canUpload canEdit permissions={[]} />);
}

describe("a profile's 8 files (1.161.0)", () => {
  it("says how many of the 8 it has, and lets more be uploaded while there is room", async () => {
    show([doc(1), doc(2), doc(3, "reference")]);
    expect(await screen.findByText("3 of 8 files")).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Upload" }).disabled).toBe(false);
  });

  it("greys Upload out once it has 8, reference files counted, and says why", async () => {
    show([1, 2, 3, 4].map((i) => doc(i)).concat([5, 6, 7].map((i) => doc(i, "formatted")), [doc(8, "reference")]));
    const count = await screen.findByText("8 of 8 files");
    expect(count.className).toContain("full");
    const upload = screen.getByRole<HTMLButtonElement>("button", { name: /^Upload: this profile has 8 files, the most it keeps/ });
    expect(upload.disabled).toBe(true);
  });
});
