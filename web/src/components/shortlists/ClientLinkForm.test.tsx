import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { cvOption, cvWarnings } from "./clientCvs";
import { ClientLinkForm } from "./ClientLinkForm";
import { clientCv, cvList } from "./testCvs";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const DANA = { applicationId: "appl_1", candidateId: "cand_1", name: "Dana Lim", stage: "submitted" as const };
const ARIF = { applicationId: "appl_2", candidateId: "cand_2", name: "Arif Rahman", stage: "submitted" as const };

const blind = clientCv("doc_blind", { fileName: "CV - Candidate (Blinded).docx", kind: "blind", hidesName: true });
const named = clientCv("doc_named", { fileName: "Agency CV - Dana Lim.docx", kind: "formatted", shows: { name: true } });
const edited = clientCv("doc_edited", { fileName: "Northwind profile.docx", kind: "edited", shows: { name: true, salary: true } });
const own = clientCv("doc_own", { fileName: "Dana Lim CV.pdf", main: true, shows: { name: true, email: true, phone: true } });
const scan = clientCv("doc_scan", { fileName: "scan.pdf", source: "jobstreet", checked: false, hidesName: true, createdAt: "2026-11-20T02:00:00Z" });

/** The form with each candidate's CVs; the body it sends. */
function form(lists: Record<string, Schemas["ClientCvList"]>, people = [DANA]) {
  vi.spyOn(api, "GET").mockImplementation(((path: string, init: { params: { path: { candidateId?: string } } }) => Promise.resolve(ok(
    path === "/v1/candidates/{candidateId}/client-cvs" ? lists[init.params.path.candidateId ?? ""]
      : path === "/v1/email-templates" ? { items: [], fields: [{ token: "[Current company]", key: "candidate.currentCompany", label: "Current company", salary: false }], placeholders: [] }
        : { items: [], steps: [] }))) as never);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ url: "https://ats.test/shortlist/abc", shortlist: { emailedTo: null, expiresAt: "2027-01-05T02:00:00Z" } }));
  renderWithClient(<ClientLinkForm jobId="jo_1" canEmail={false} onClose={() => undefined} people={people} />);
  return async () => {
    fireEvent.click(screen.getByRole("button", { name: "Make the link" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    return (post.mock.calls[0] as unknown as [string, { body: { candidates: unknown[] } }])[1].body.candidates;
  };
}

describe("choosing the CV for a client link", () => {
  it("offers every CV of theirs in groups, the suggested one chosen", async () => {
    const send = form({ cand_1: cvList([blind, named, edited, own, scan]) });
    const cv = await screen.findByRole("combobox", { name: "CV for Dana Lim" });
    expect(within(cv).getAllByRole("group").map((g) => (g as HTMLOptGroupElement).label))
      .toEqual(["Blind, made by HyPlug", "With their name, made by HyPlug", "Edited in HyPlug", "Uploaded"]);
    expect(within(cv).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "CV - Candidate (Blinded).docx · 3 Dec 2026", "Agency CV - Dana Lim.docx · 3 Dec 2026", "Northwind profile.docx · 3 Dec 2026",
      "Dana Lim CV.pdf · Their CV (main), 3 Dec 2026", "scan.pdf · JobStreet, 20 Nov 2026",
    ]);
    expect((cv as HTMLSelectElement).value).toBe("doc_blind");
    expect(screen.queryByRole("checkbox", { name: /Hide their name/ }), "a blind CV always has the reference").toBeNull();
    expect(screen.getByText("The client sees Candidate C-4F2K9Q, not their name.")).toBeTruthy();
    expect(await send()).toEqual([{ applicationId: "appl_1", documentId: "doc_blind" }]);
  });

  it("starts with their own CV when none is formatted, and says what it shows at once", async () => {
    const send = form({ cand_1: cvList([own, scan]) });
    const cv = await screen.findByRole("combobox", { name: "CV for Dana Lim" });
    expect((cv as HTMLSelectElement).value).toBe("doc_own");
    expect(screen.getByText("Shows their email and phone: the client could contact them directly.")).toBeTruthy();
    const make = screen.getByRole("button", { name: "Make the link" });
    expect(make, "a warning, not a refusal").toHaveProperty("disabled", false);
    expect(await send()).toEqual([{ applicationId: "appl_1", documentId: "doc_own", hideName: false }]);
  });

  it("hides the name when ticked, saying when the CV itself shows it; another CV starts afresh", async () => {
    const send = form({ cand_1: cvList([named, own, scan]) });
    const cv = await screen.findByRole("combobox", { name: "CV for Dana Lim" });
    const hide = () => screen.getByRole<HTMLInputElement>("checkbox", { name: /Hide their name/ });
    expect(hide().checked, "the CV shows the name").toBe(false);
    await waitFor(() => { expect(screen.getByRole("option", { name: "Current company" })).toBeTruthy(); });
    fireEvent.click(hide());
    expect(hide().checked).toBe(true);
    expect(screen.getByText("The CV itself shows their name.")).toBeTruthy();
    expect(screen.getByText("(the client sees Candidate C-4F2K9Q)")).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Current company" }), "nor their employer in the note").toBeNull();

    fireEvent.change(cv, { target: { value: "doc_own" } });
    expect(hide().checked, "as suggested for this CV").toBe(false);
    fireEvent.change(cv, { target: { value: "doc_scan" } });
    expect(hide().checked, "a name could not be looked for").toBe(true);
    expect(screen.getByText("It could not be checked for their name, contact details or salary: look at it first.")).toBeTruthy();
    expect(await send()).toEqual([{ applicationId: "appl_1", documentId: "doc_scan", hideName: true }]);
  });

  it("only stops for a candidate with no CV at all", async () => {
    form({ cand_1: cvList([own]), cand_2: cvList([]) }, [DANA, ARIF]);
    expect(await screen.findByText(/No CV to send yet: add one on/)).toBeTruthy();
    expect(screen.getByText("Leave out Arif Rahman or add their CV first.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Make the link" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Leave out Arif Rahman" }));
    await waitFor(() => { expect(screen.getByRole("button", { name: "Make the link" })).toHaveProperty("disabled", false); });
  });

  it("opens the chosen CV to look at before it is sent", async () => {
    form({ cand_1: cvList([clientCv("doc_word", { fileName: "Dana.docx", contentType: "application/msword", pdfStatus: "ready" })]) });
    const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("%PDF-1.4"));
    fireEvent.click(await screen.findByRole("button", { name: "Look at the CV for Dana Lim" }));
    expect(await screen.findByRole("dialog", { name: "Dana.docx" })).toBeTruthy();
    expect(fetched.mock.calls[0]?.[0], "a Word file's PDF copy, as the client gets it").toBe("/v1/documents/doc_word/pdf");
  });

  it("downloads a picture browsers cannot draw (an iPhone's HEIC, a TIFF scan) instead of opening it broken", async () => {
    for (const contentType of ["image/heic", "image/tiff"]) {
      form({ cand_1: cvList([clientCv("doc_photo", { fileName: "photo of my CV", contentType })]) });
      const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("picture"));
      URL.createObjectURL = () => "blob:photo";
      URL.revokeObjectURL = () => undefined;
      const look = await screen.findByRole("button", { name: "Look at the CV for Dana Lim" });
      expect(look.textContent).toBe("Download");
      expect(look.title).toMatch(/browsers cannot show it here/);
      fireEvent.click(look);
      await waitFor(() => { expect(fetched).toHaveBeenCalled(); });
      expect(screen.queryByRole("dialog", { name: "photo of my CV" })).toBeNull();
      cleanup();
      vi.restoreAllMocks();
    }
  });
});

describe("what a CV shows, in words", () => {
  it("names each contact detail, the salary, and what could not be checked", () => {
    expect(cvWarnings(named, false)).toEqual([]);
    expect(cvWarnings(clientCv("d", { shows: { phone: true } }), false)).toEqual(["Shows their phone: the client could contact them directly."]);
    expect(cvWarnings(clientCv("d", { shows: { email: true, phone: true, linkedIn: true, salary: true } }), false))
      .toEqual(["Shows their email, phone and LinkedIn profile: the client could contact them directly.", "Shows their salary."]);
    expect(cvWarnings(clientCv("d", { checked: false, shows: { email: true } }), false)[1])
      .toBe("Part of it could not be checked for their name, contact details or salary: look at it first.");
  });

  it("tells two CVs of the same name apart", () => {
    const a = clientCv("a", { fileName: "CV.pdf", source: "linkedin" });
    const b = clientCv("b", { fileName: "CV.pdf", source: "formatted" });
    expect([a, b].map((c) => cvOption(c, [a, b]))).toEqual(["CV.pdf · LinkedIn, 3 Dec 2026", "CV.pdf · Formatted CV, 3 Dec 2026"]);
  });

  it("tells two made on the same day apart: by the time, and by what each shows", () => {
    const made = (id: string, createdAt: string, shows = {}) => clientCv(id, { fileName: "Agency CV - Dana Lim.docx", kind: "formatted", createdAt, shows });
    const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    const plain = made("a", "2026-12-03T02:00:00Z");
    const paid = made("b", "2026-12-03T02:07:00Z", { salary: true, email: true, phone: true });
    const other = made("c", "2026-12-04T02:00:00Z");
    const all = [plain, paid, other];
    expect(all.map((c) => cvOption(c, all))).toEqual([
      `Agency CV - Dana Lim.docx · 3 Dec 2026, ${time(plain.createdAt)}`,
      `Agency CV - Dana Lim.docx · 3 Dec 2026, ${time(paid.createdAt)} · with salary, email and phone`,
      "Agency CV - Dana Lim.docx · 4 Dec 2026",
    ]);
    const twins = [made("d", "2026-12-03T02:00:05Z"), made("e", "2026-12-03T02:00:41Z")];
    expect(new Set(twins.map((c) => cvOption(c, twins))).size, "within a minute: to the second").toBe(2);
  });
});
