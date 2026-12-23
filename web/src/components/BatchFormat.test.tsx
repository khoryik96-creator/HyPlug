import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { BatchFormat } from "./BatchFormat";

// How they were formatted is kept for the person (cvFormatChoices.test.tsx).
beforeEach(() => { vi.spyOn(api, "PUT").mockResolvedValue(ok({})); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const people = [{ candidateId: "cand_1", name: "Siti Aminah" }, { candidateId: "cand_2", name: "Wei Ming" }, { candidateId: "cand_3", name: "Nur Huda" }];
const run = (candidateId: string) => ({ id: `scv_${candidateId}`, candidateId, sourceDocumentId: "doc_1", status: "queued", blind: true, correctLanguage: true,
  alignment: "left", documentId: null, fileName: null, error: null, warning: null, payStatementsRemoved: 0, createdAt: "2026-11-23T00:00:00Z" });

/** Each candidate's documents: those named have a formatted CV already. Nothing is kept yet of how the person formats CVs. */
function documents(formatted: string[] = []) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string, init: { params: { path: { candidateId: string } } }) => Promise.resolve(ok(path === "/v1/me/preferences" ? {} : {
    items: formatted.includes(init.params.path.candidateId)
      ? [{ id: `doc_f_${init.params.path.candidateId}`, source: "formatted", fileName: "CV (formatted).docx", contentType: "application/pdf" }] : [],
  }))) as never);
}
const ready = async (name: string) => {
  await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled).toBe(false); });
  return screen.getByRole("button", { name });
};

describe("BatchFormat", () => {
  it("formats everyone chosen with the same options, then says who was left out and why", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ items: [
      { candidateId: "cand_1", started: true, studioCv: run("cand_1") },
      { candidateId: "cand_2", started: true, studioCv: run("cand_2") },
      { candidateId: "cand_3", started: false, reason: "has no PDF or Word CV they sent" },
    ] }));
    documents();
    renderWithClient(<BatchFormat people={people} onClose={vi.fn()} />);
    expect(screen.getByText("Siti Aminah, Wei Ming, Nur Huda")).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Blind CVs/));
    fireEvent.click(screen.getByLabelText(/instead of he or she/));
    fireEvent.change(await screen.findByLabelText("Summary length"), { target: { value: "short" } });
    fireEvent.click(await ready("Format 3 CVs"));
    await screen.findByRole("heading", { name: "2 CVs are being formatted" });
    expect(post.mock.calls[0]?.[0]).toBe("/v1/studio-cvs/batch");
    expect(sentBody(post)).toEqual({ candidateIds: ["cand_1", "cand_2", "cand_3"], blind: true, neutralGender: true, correctLanguage: true,
      alignment: "left", summary: "short", summaryFocus: "general" });
    const skipped = screen.getByRole("link", { name: "Nur Huda" });
    expect(skipped.getAttribute("href")).toBe("#/candidates/cand_3");
    expect(skipped.closest("li")?.textContent).toContain("has no PDF or Word CV they sent");
  });

  it("says when the AI is not set up, and never sends more than 20", async () => {
    vi.spyOn(api, "POST").mockResolvedValue(failure("STUDIO_CV_OFF", "CV Studio formatting needs the AI: set up an AI provider in Settings.", undefined, 409));
    documents();
    renderWithClient(<BatchFormat people={people} onClose={vi.fn()} />);
    fireEvent.click(await ready("Format 3 CVs"));
    expect(await screen.findByText(/needs the AI/)).toBeTruthy();
    cleanup();

    const many = Array.from({ length: 21 }, (_, i) => ({ candidateId: `cand_${String(i)}`, name: `Person ${String(i)}` }));
    const reads = documents();
    reads.mockClear(); // the first form's reads
    renderWithClient(<BatchFormat people={many} onClose={vi.fn()} />);
    expect((reads.mock.calls as unknown[][]).map((c) => c[0]), "more than 20 cannot be sent: nobody's files are read").toEqual(["/v1/me/preferences"]);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Format 21 CVs" }).disabled).toBe(true);
    expect(screen.getByText("At most 20 at a time.")).toBeTruthy();
  });
});

describe("BatchFormat when some have a formatted CV already", () => {
  it("asks first: all of them, only those without one, or not yet", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ items: [] }));
    documents(["cand_2"]);
    renderWithClient(<BatchFormat people={people} onClose={vi.fn()} />);
    fireEvent.click(await ready("Format 3 CVs"));
    const ask = screen.getByRole("alertdialog", { name: "Some have a formatted CV already" });
    expect(ask.textContent).toContain("1 of them has a formatted CV already: Wei Ming");
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();

    // Only those without one: Wei Ming is left out, and can be put back.
    fireEvent.click(screen.getByRole("button", { name: "Format 3 CVs" }));
    fireEvent.click(screen.getByRole("button", { name: "Only the 2 without one" }));
    expect(screen.getByText(/Leaving out 1 with a formatted CV already/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Format 2 CVs" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect((sentBody(post) as { candidateIds: string[] }).candidateIds).toEqual(["cand_1", "cand_3"]);
  });

  it("formats all of them again when asked to", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ items: [] }));
    documents(["cand_1", "cand_2", "cand_3"]);
    renderWithClient(<BatchFormat people={people} onClose={vi.fn()} />);
    fireEvent.click(await ready("Format 3 CVs"));
    expect(screen.getByRole("alertdialog").textContent).toContain("They all have a formatted CV already");
    expect(screen.queryByRole("button", { name: /without one/ }), "nobody is without one").toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Format all 3" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect((sentBody(post) as { candidateIds: string[] }).candidateIds).toEqual(["cand_1", "cand_2", "cand_3"]);
  });
});

describe("BatchFormat with nobody chosen", () => {
  it("cannot be sent", () => {
    const post = vi.spyOn(api, "POST");
    renderWithClient(<BatchFormat people={[]} onClose={vi.fn()} />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Format 0 CVs" }).disabled).toBe(true);
    expect(screen.getByText("Choose the candidates again: none are chosen now.")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });
});
