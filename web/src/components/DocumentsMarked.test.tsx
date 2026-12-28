// A candidate opened from a search: CV & files shows the CV's text with the
// words marked. Stop marking shows the files as they look again, and holds.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type Document } from "../api/client";
import { ok, renderWithClient, testCandidate } from "../test-utils";
import { Documents } from "./Documents";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.location.hash = ""; });

const pdf = (id: string, fileName: string, source: Document["source"]): Document => ({
  id, candidateId: "cand_1", source, uploadedAs: source, main: source === "original", fileName, contentType: "application/pdf", sizeBytes: 1000, sha256: "0".repeat(64),
  status: "extracted", pageCount: 1, extractor: "pdf", errorMessage: null, extractionWarnings: [], parseStatus: "parsed", extractedText: `text of ${fileName}`,
  parseError: null, pdfStatus: null, createdAt: "2026-11-03T00:00:00Z", updatedAt: "2026-11-03T00:00:00Z",
});

it("shows the files themselves after Stop marking, also another one and on coming back", async () => {
  const items = [pdf("doc_cv", "Dana CV.pdf", "original"), pdf("doc_in", "Dana LinkedIn.pdf", "linkedin")];
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { path?: { documentId?: string } } }) => Promise.resolve(ok(
    path === "/v1/documents/{documentId}/highlights" ? { parts: [{ text: "Led ", match: false }, { text: "SAP", match: true }], matches: 1 }
      : path === "/v1/documents/{documentId}" ? items.find((d) => d.id === init?.params?.path?.documentId) : { items },
  ))) as never);
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("pdf"))));
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:pdf", revokeObjectURL: vi.fn() }));
  window.location.hash = "#/candidates/cand_1?tab=cv&hl=SAP";
  const open = () => renderWithClient(<Documents candidate={testCandidate()} canUpload canEdit permissions={["documents:read"]} />);
  open();
  expect(await screen.findByText("SAP", { selector: "pre mark" })).toBeTruthy();
  expect(document.querySelector("iframe")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Stop marking" }));
  expect(await screen.findByTitle("Dana CV.pdf")).toBeTruthy();
  fireEvent.click(within(screen.getByRole("navigation", { name: "Candidate files" })).getByRole("button", { name: /Dana LinkedIn\.pdf/ }));
  expect(await screen.findByTitle("Dana LinkedIn.pdf")).toBeTruthy();
  expect(window.location.hash, "the page and its section stay in the address").toBe("#/candidates/cand_1?tab=cv");
  cleanup(); // another section, then this one again
  open();
  expect(await screen.findByTitle("Dana CV.pdf")).toBeTruthy();
  expect(document.querySelector("pre.extracted, .marking")).toBeNull();
});
