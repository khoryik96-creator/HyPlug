// The grips beside record names and CVs (1.225.0): drag one onto Bola to ask about it.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Company, type Contact, type Document, type Permission } from "../../api/client";
import { ok, renderWithClient, testCandidate, testFieldSettings } from "../../test-utils";
import { CandidateBanner } from "../CandidateBanner";
import { CompanyBanner } from "../CompanyBanner";
import { ContactBanner } from "../ContactBanner";
import { Documents } from "../Documents";
import { RECORD_TYPE } from "./bolaDrop";
import { RecordGrip } from "./RecordGrip";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const ASK: Permission[] = ["assistant:use"];
/** Starts a drag on the grip and returns what it carried. */
function dragFrom(grip: HTMLElement) {
  const set = new Map<string, string>();
  fireEvent.dragStart(grip, { dataTransfer: { setData: (t: string, v: string) => { set.set(t, v); }, effectAllowed: "all" } });
  return set;
}
const carried = (grip: HTMLElement) => JSON.parse(dragFrom(grip).get(RECORD_TYPE) ?? "null") as unknown;
const serveSettings = () => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
  path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok({ items: [], tiers: [], nextCursor: null }))) as never);

describe("RecordGrip", () => {
  it("renders nothing for those who may not use the AI assistant", () => {
    const { container } = render(<RecordGrip record={{ kind: "candidate", id: "cand_7k2" }} canAsk={false} />);
    expect(container.innerHTML).toBe("");
  });

  it("is a draggable orb, beside the name, that carries the record and its link", () => {
    render(<RecordGrip record={{ kind: "candidate", id: "cand_7k2", label: "Dana Lim" }} canAsk />);
    const grip = screen.getByTitle("Drag onto Bola to ask about this candidate");
    expect(grip.getAttribute("draggable")).toBe("true");
    expect(grip.getAttribute("aria-hidden"), "a decoration: the keyboard asks by typing").toBe("true");
    const set = dragFrom(grip);
    expect(JSON.parse(set.get(RECORD_TYPE) ?? "")).toEqual({ kind: "candidate", id: "cand_7k2", label: "Dana Lim" });
    expect(set.get("text/uri-list")).toMatch(/#\/candidates\/cand_7k2$/);
  });
});

describe("grips on record pages", () => {
  it("sits beside a candidate's name, a company's and a contact's, only with assistant:use", async () => {
    serveSettings();
    const c = testCandidate({ fullName: "Dana Lim" });
    renderWithClient(<CandidateBanner candidate={c} canEdit={false} canAsk />);
    const name = screen.getByRole("heading", { name: "Dana Lim" });
    expect(carried(within(name).getByTitle("Drag onto Bola to ask about this candidate"))).toEqual({ kind: "candidate", id: c.id, label: "Dana Lim" });
    cleanup();
    renderWithClient(<CandidateBanner candidate={c} canEdit={false} />);
    expect(screen.queryByTitle(/Drag onto Bola/)).toBeNull();
    cleanup();

    const company = { id: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 1, name: "Northwind Trading Sdn Bhd", type: "client", category: null, country: "MY",
      city: null, industry: null, size: null, website: null, linkedinUrl: null } as unknown as Company;
    renderWithClient(<CompanyBanner company={company} canEdit={false} permissions={ASK} />);
    expect(carried(await screen.findByTitle("Drag onto Bola to ask about this company"))).toEqual({ kind: "company", id: company.id, label: "Northwind Trading Sdn Bhd" });
    cleanup();

    const contact = { id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 1, fullName: "Mei Tan", companyId: company.id, companyName: company.name,
      title: "HR Manager", status: "active", role: "hr", email: null, phone: null, mobile: null, linkedinUrl: null } as unknown as Contact;
    renderWithClient(<ContactBanner contact={contact} canEdit={false} canAsk />);
    expect(carried(screen.getByTitle("Drag onto Bola to ask about this contact"))).toEqual({ kind: "contact", id: contact.id, label: "Mei Tan" });
  });

  it("sits beside each CV in the candidate's files, never a referee's file or a formatted CV", async () => {
    const doc = (over: Partial<Document>): Document => ({
      id: "doc_cv", candidateId: "cand_1", source: "original", uploadedAs: "original", main: false, fileName: "Arif Rahman CV.txt", contentType: "text/plain", sizeBytes: 1000,
      sha256: "0".repeat(64), status: "extracted", pageCount: 1, extractor: "pdf", errorMessage: null, extractionWarnings: [], extractedText: "CV text",
      parseStatus: "parsed", parseError: null, pdfStatus: null, createdAt: "2026-11-03T00:00:00Z", updatedAt: "2026-11-03T00:00:00Z", ...over,
    });
    const cv = doc({});
    const items = [cv, doc({ id: "doc_ref", fileName: "Reference.txt", source: "reference", parseStatus: null }), doc({ id: "doc_fmt", fileName: "Formatted.docx", source: "formatted" })];
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/candidates/{candidateId}/documents" ? { items } : path.startsWith("/v1/documents/") ? cv : { items: [] },
    ))) as never);
    renderWithClient(<Documents candidate={testCandidate({ id: "cand_1" })} canUpload={false} canEdit={false} permissions={["documents:read", ...ASK]} />);
    const library = await screen.findByRole("navigation", { name: "Candidate files" });
    const grips = within(library).getAllByTitle("Drag onto Bola to ask about this CV");
    expect(grips).toHaveLength(1);
    expect(carried(grips[0] as HTMLElement)).toEqual({ kind: "document", id: "doc_cv", candidateId: "cand_1", label: "Arif Rahman CV.txt" });
    expect(dragFrom(grips[0] as HTMLElement).get("text/uri-list"), "anywhere else, a CV is its candidate").toMatch(/#\/candidates\/cand_1$/);
    expect(grips[0]?.nextElementSibling?.tagName, "a span beside the entry's button: Firefox drags no buttons").toBe("BUTTON");
  });
});
