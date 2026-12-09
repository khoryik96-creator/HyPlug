// A reference check recorded from the file the referee sent (1.158.0): the
// choice on the reference check page, the form, its errors, and the file shown
// with the saved note.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import { ReferenceCheck } from "../pages/ReferenceCheck";
import { ok, renderWithClient, testCandidate, testFieldSettings } from "../test-utils";
import { latestCv } from "./CvPane";
import { NoteFile } from "./NoteFile";
import { ReferenceFileForm } from "./ReferenceFileForm";
import { Timeline } from "./Timeline";

const RECRUITER: Permission[] = ["notes:create", "notes.sensitive:read", "documents:create", "documents:read"];

afterEach(() => {
  window.location.hash = "";
  cleanup();
  vi.restoreAllMocks();
});

function page(permissions: Permission[]) {
  const c = testCandidate();
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : c))) as never);
  renderWithClient(<ReferenceCheck candidateId={c.id} permissions={permissions} />);
  return c;
}

const note = (file: Schemas["Note"]["file"]): Schemas["Note"] => ({
  id: "note_1", subjectType: "candidate", subjectId: "cand_1", kind: "reference", body: "Referee: Tan Mei Ling", sensitive: true,
  authorId: "usr_1", authorName: "Aina Recruiter", createdAt: "2026-12-09T03:00:00Z", mentions: [], attendees: [], version: 1, ...(file ? { file } : {}),
});

describe("reference check from a file", () => {
  it("offers writing it up or uploading a file instead, keeping the write-up while the file is chosen", async () => {
    page(RECRUITER);
    const write = await screen.findByRole("button", { name: "Write it up" });
    expect(write.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("form", { name: "Reference check" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Upload a file instead" }));
    expect(screen.getByRole("form", { name: "Reference check from a file" })).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Reference check" })).toBeNull(); // hidden, not gone
    fireEvent.click(write);
    expect(screen.getByRole("form", { name: "Reference check" })).toBeTruthy();
  });

  it("is not offered to a role that may not read sensitive notes (the file is one)", async () => {
    page(["notes:create", "documents:create"]);
    await screen.findByRole("form", { name: "Reference check" });
    expect(screen.queryByRole("button", { name: "Upload a file instead" })).toBeNull();
  });

  it("sends the file with who gave it and a note, in one request, then shows the record's activity", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(note(undefined)), { status: 201 }));
    renderWithClient(<ReferenceFileForm candidateId="cand_1" />);
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save the reference check" });
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Drop the referee's file here"), { target: { files: [new File(["%PDF-1.4"], "Reference - Tan Mei Ling.pdf")] } });
    expect(screen.getByText("Reference - Tan Mei Ling.pdf")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Referee's name (optional)"), { target: { value: "Tan Mei Ling" } });
    fireEvent.change(screen.getByLabelText("Their role (optional)"), { target: { value: "Former manager" } });
    fireEvent.change(screen.getByLabelText("Note (optional)"), { target: { value: "Would rehire." } });
    fireEvent.click(save);
    await waitFor(() => { expect(fetch).toHaveBeenCalledTimes(1); });
    expect(fetch.mock.calls[0]?.[0]).toBe("/v1/notes/reference-file");
    const sent = fetch.mock.calls[0]?.[1]?.body as FormData;
    expect(sent.get("candidateId")).toBe("cand_1");
    expect((sent.get("file") as File).name).toBe("Reference - Tan Mei Ling.pdf");
    expect([sent.get("refereeName"), sent.get("refereeRole"), sent.get("note")]).toEqual(["Tan Mei Ling", "Former manager", "Would rehire."]);
    await waitFor(() => { expect(window.location.hash).toBe("#/candidates/cand_1?tab=activity"); });
  });

  it("says why it was not saved, and stays on the form", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error: {
      code: "UNSUPPORTED_MEDIA_TYPE", message: "Upload a PDF, a Word file or a picture.", requestId: "r1" } }), { status: 415 }));
    window.location.hash = "#/candidates/cand_1/reference-check";
    renderWithClient(<ReferenceFileForm candidateId="cand_1" />);
    fireEvent.change(screen.getByLabelText("Drop the referee's file here"), { target: { files: [new File(["x"], "letter.pdf")] } });
    fireEvent.click(screen.getByRole("button", { name: "Save the reference check" }));
    expect(await screen.findByText(/Upload a PDF, a Word file or a picture/)).toBeTruthy();
    expect(window.location.hash).toBe("#/candidates/cand_1/reference-check");
  });

  it("says beside the note that it is too long with the referee's line, and by how much", async () => {
    const message = "is too long with the referee's name and role (10,040 characters with them; shorten it by 40)";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error: {
      code: "VALIDATION_FAILED", message: "Some fields are invalid.", requestId: "r1", details: { fields: [{ field: "note", message }] } } }), { status: 400 }));
    renderWithClient(<ReferenceFileForm candidateId="cand_1" />);
    fireEvent.change(screen.getByLabelText("Drop the referee's file here"), { target: { files: [new File(["x"], "letter.pdf")] } });
    fireEvent.click(screen.getByRole("button", { name: "Save the reference check" }));
    const box = await screen.findByLabelText("Note (optional)");
    await waitFor(() => { expect(box.getAttribute("aria-invalid")).toBe("true"); });
    expect(document.getElementById(box.getAttribute("aria-describedby") ?? "")?.textContent).toBe(message);
  });
});

describe("the file with its note", () => {
  it("opens on CV and files, or downloads", () => {
    renderWithClient(<NoteFile note={note({ documentId: "doc_1", fileName: "Reference.pdf", available: true })} canOpen />);
    expect(screen.getByText("Reference.pdf")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open in CV and files" }).getAttribute("href")).toBe("#/candidates/cand_1?tab=cv&doc=doc_1");
    expect(screen.getByRole("button", { name: "Download" })).toBeTruthy();
  });

  it("names the file alone to a role that may read sensitive notes but not documents", async () => {
    const file = { documentId: "doc_1", fileName: "Reference.pdf", available: true };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/notes" ? { items: [note(file)], hiddenSensitive: 0 } : { items: [] },
    ))) as never);
    renderWithClient(<Timeline subjectType="candidate" subjectId="cand_1" permissions={["notes:read", "notes.sensitive:read"]} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    expect(await within(reader).findByText("Reference.pdf")).toBeTruthy();
    expect(within(reader).queryByRole("link", { name: "Open in CV and files" }), "no CV and files tab for them").toBeNull();
    expect(within(reader).queryByRole("button", { name: "Download" }), "the download would be refused").toBeNull();
  });

  it("says the file was removed once it was deleted from CV and files", () => {
    renderWithClient(<NoteFile note={note({ documentId: "doc_1", fileName: "Reference.pdf", available: false })} />);
    expect(screen.getByText("File removed from CV and files")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows nothing for a note without one", () => {
    renderWithClient(<NoteFile note={note(undefined)} />);
    expect(screen.queryByLabelText("The referee's file")).toBeNull();
  });
});

describe("a reference file is not a CV", () => {
  it("is never the CV shown first", () => {
    const doc = (id: string, source: Schemas["DocumentSource"], createdAt: string) => ({ id, source, createdAt }) as Schemas["Document"];
    const cv = doc("doc_cv", "original", "2026-12-01T00:00:00Z");
    const ref = doc("doc_ref", "reference", "2026-12-09T00:00:00Z");
    expect(latestCv([ref, cv])?.id).toBe("doc_cv");
    expect(latestCv([ref, doc("doc_f", "formatted", "2026-12-02T00:00:00Z")])?.id).toBe("doc_f");
    expect(latestCv([ref])?.id).toBe("doc_ref"); // only on CV and files, when it is all there is
  });
});
