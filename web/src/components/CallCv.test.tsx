import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import * as files from "../api/files";
import { clearToken, setToken } from "../auth";
import { CandidateCall } from "../pages/ReferenceCheck";
import { ScreeningCall } from "../pages/ScreeningCall";
import { failure, ok, renderWithClient, testCandidate, testFieldSettings, testMe } from "../test-utils";
import { CallCv } from "./CallCv";

const dana = testCandidate({ fullName: "Dana Lim" });
const MAY: Permission[] = ["candidates:read", "candidates:update", "documents:read", "jobs:read", "pipeline:read", "notes:create"];

type Job = Pick<Schemas["JobOrder"], "id" | "title" | "companyName" | "status" | "description" | "location" | "createdAt"> & Record<string, unknown>;
const job = (id: string, title: string, over: Partial<Job> = {}): Job =>
  ({ id, title, companyName: "Northwind Trading Sdn Bhd", status: "open", description: null, location: null, createdAt: "2026-12-01T00:00:00Z", ...over });
const on = (j: Job, over: Partial<Schemas["Application"]> = {}) => ({
  id: `app_${j.id}`, jobId: j.id, jobTitle: j.title, companyName: j.companyName, jobStatus: j.status, stage: "screening",
  stageChangedAt: "2026-12-01T00:00:00Z", createdAt: "2026-12-01T00:00:00Z", ...over,
});
const jd = (id: string, over: Partial<Schemas["JdFile"]> = {}): Schemas["JdFile"] => ({
  id, jobId: "jo_pdf", fileName: `${id}.pdf`, contentType: "application/pdf", sizeBytes: 10, status: "read", error: null, details: null, pdfStatus: null, createdAt: "2026-12-01T00:00:00Z", ...over,
});
const cv = { id: "doc_1", candidateId: dana.id, source: "original", fileName: "Dana Lim CV.docx", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  sizeBytes: 10, sha256: "0".repeat(64), status: "extracted", pageCount: 1, extractor: "x", errorMessage: null, extractionWarnings: [], parseStatus: null, parseError: null,
  extractedText: "Dana Lim, Finance Manager at Contoh Logistik", parsedProfile: null, pdfStatus: null, createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z" };

const text = job("jo_text", "Senior Accountant", { description: "Close the books of two companies." });
const pdf = job("jo_pdf", "Finance Manager", { description: "Pasted, older than the file.", salaryMin: 12345, salaryMax: 15678, salaryCurrency: "MYR", feePercent: 23 });
const ad = job("jo_ad", "Finance Business Partner", { companyName: "Contoh Logistik" });
const none = job("jo_none", "Warehouse Supervisor", { companyName: "Contoh Logistik" });
const filled = job("jo_filled", "Finance Analyst", { companyName: "Contoh Logistik", status: "filled", description: "Weekly reports." });
const ALL = [text, pdf, ad, none, filled];

/** What the server has: the test changes it before rendering. */
let server: { apps: unknown[] | "refused"; ads: Record<string, unknown[]>; jdFiles: Record<string, Schemas["JdFile"][]> };
const asked = () => vi.mocked(api.GET).mock.calls.map((c) => c[0] as string);

beforeEach(() => {
  setToken(`h.${btoa(JSON.stringify({ tid: "tnt_1", sub: "usr_1", jti: "sess_1", exp: 4_000_000_000 })).replace(/=+$/, "")}.s`);
  server = {
    apps: [on(text), on(pdf, { createdAt: "2026-12-10T00:00:00Z" }), on(filled, { createdAt: "2026-12-20T00:00:00Z" })],
    ads: { jo_ad: [{ id: "ad_1", title: "Draft ad", status: "draft", description: "Not out yet." }, { id: "ad_2", title: "Finance partner, Shah Alam", status: "published", description: "The role\n- Six years in finance" }] },
    jdFiles: { jo_pdf: [jd("revised"), jd("first")] },
  };
  vi.spyOn(api, "GET").mockImplementation(((path: string, o?: { params?: { path?: { jobId?: string }; query?: { q?: string; status?: string } } }) => {
    const jobId = o?.params?.path?.jobId ?? "";
    const q = o?.params?.query;
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/me") return Promise.resolve(ok(testMe(MAY)));
    if (path === "/v1/candidates/{candidateId}") return Promise.resolve(ok(dana));
    if (path === "/v1/candidates/{candidateId}/documents") return Promise.resolve(ok({ items: [cv] }));
    if (path === "/v1/documents/{documentId}") return Promise.resolve(ok(cv));
    if (path === "/v1/candidates/{candidateId}/applications") return Promise.resolve(server.apps === "refused" ? failure("INTERNAL", "The jobs could not be read") : ok({ items: server.apps }));
    if (path === "/v1/jobs") return Promise.resolve(ok({ items: ALL.filter((j) => `${j.title} ${j.companyName}`.toLowerCase().includes(q?.q ?? "") && (!q?.status || j.status === q.status)), nextCursor: null }));
    if (path === "/v1/jobs/{jobId}") return Promise.resolve(ok(ALL.find((j) => j.id === jobId)));
    if (path === "/v1/jobs/{jobId}/jd-files") return Promise.resolve(ok({ items: server.jdFiles[jobId] ?? [] }));
    if (path === "/v1/jobs/{jobId}/ads") return Promise.resolve(ok({ items: server.ads[jobId] ?? [] }));
    return Promise.resolve(ok({ items: [] }));
  }) as never);
  vi.spyOn(files, "fetchFile").mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
  globalThis.URL.createObjectURL = vi.fn(() => "blob:jd");
  globalThis.URL.revokeObjectURL = vi.fn();
});
afterEach(() => { cleanup(); clearToken(); vi.restoreAllMocks(); sessionStorage.clear(); window.location.hash = ""; });

const beside = (permissions = MAY, candidateId = dana.id) => renderWithClient(<CallCv candidateId={candidateId} permissions={permissions} />);
const openJobTab = () => { fireEvent.click(screen.getByRole("tab", { name: "Job description" })); };
const jobChoice = () => screen.findByRole<HTMLSelectElement>("combobox", { name: "Job" });
const chosen = async () => (await jobChoice()).selectedOptions[0]?.textContent;
const pick = async (id: string) => { fireEvent.change(await jobChoice(), { target: { value: id } }); };
const search = (words: string) => { fireEvent.change(screen.getByLabelText("Search any job"), { target: { value: words } }); };

describe("the tabs beside a call", () => {
  it("shows the CV first, as before, and reads nothing about jobs until the other tab is opened", async () => {
    beside();
    expect(await screen.findByText(cv.extractedText)).toBeTruthy();
    const tabs = within(screen.getByRole("tablist", { name: "Beside the call" })).getAllByRole("tab");
    expect(tabs.map((t) => [t.textContent, t.getAttribute("aria-selected")])).toEqual([["CV", "true"], ["Job description", "false"]]);
    expect(asked().filter((p) => p.includes("jobs") || p.includes("applications"))).toEqual([]);
  });

  it("has no tabs without the right to see jobs", async () => {
    beside(MAY.filter((p) => p !== "jobs:read"));
    expect(await screen.findByText(cv.extractedText)).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("still has the description for a role that may not see CVs", async () => {
    beside(MAY.filter((p) => p !== "documents:read"));
    expect(screen.getByText("Your role may not see CVs.")).toBeTruthy();
    openJobTab();
    expect(await chosen()).toBe("Finance Manager · Northwind Trading Sdn Bhd");
  });

  it("keeps the CV, the description and where they were scrolled to when you switch between them", async () => {
    beside();
    const page = await screen.findByText(cv.extractedText);
    openJobTab();
    await pick("jo_text");
    const description = await screen.findByText("Close the books of two companies.");
    search("contoh");
    description.scrollTop = 222;
    fireEvent.click(screen.getByRole("tab", { name: "CV" }));
    expect(screen.getByText(cv.extractedText), "the same viewer, not one opened again").toBe(page);
    openJobTab();
    expect(screen.getByText("Close the books of two companies.")).toBe(description);
    expect(description.scrollTop).toBe(222);
    expect(screen.getByLabelText<HTMLInputElement>("Search any job").value).toBe("contoh");
  });

  it.each([
    ["the screening call", <ScreeningCall key="s" candidateId={dana.id} permissions={MAY} />, "Other notes"],
    ["the update call", <CandidateCall key="u" candidateId={dana.id} type="update" permissions={MAY} />, "Next steps"],
  ])("is on %s, and what was typed there stays", async (_, page, box) => {
    renderWithClient(page);
    fireEvent.change(await screen.findByLabelText(box), { target: { value: "Starts in March" } });
    openJobTab();
    expect(await chosen()).toBe("Finance Manager · Northwind Trading Sdn Bhd");
    fireEvent.click(screen.getByRole("tab", { name: "CV" }));
    expect(screen.getByLabelText<HTMLTextAreaElement>(box).value).toBe("Starts in March");
  });
});

describe("which job's description", () => {
  it("offers the jobs they are on first, the latest open one chosen, and earlier ones after", async () => {
    beside();
    openJobTab();
    const choice = await jobChoice();
    expect([...choice.querySelectorAll("optgroup")].map((g) => [g.label, ...[...g.children].map((o) => o.textContent)])).toEqual([
      ["Jobs they are on", "Finance Manager · Northwind Trading Sdn Bhd", "Senior Accountant · Northwind Trading Sdn Bhd"],
      ["Earlier jobs", "Finance Analyst · Contoh Logistik (filled)"],
    ]);
    expect(choice.value).toBe("jo_pdf");
  });

  it("finds any other job by its title or company, closed ones after the open ones", async () => {
    beside();
    openJobTab();
    await jobChoice();
    search("contoh");
    const results = await waitFor(() => {
      const found = [...document.querySelectorAll(".picker-results button")];
      expect(found.length).toBe(3);
      return found;
    });
    expect(results.map((r) => r.textContent)).toEqual(["Finance Business Partner · Contoh Logistik", "Warehouse Supervisor · Contoh Logistik", "Finance Analyst · Contoh Logistik · Filled"]);
    fireEvent.click(screen.getByRole("button", { name: /^Warehouse Supervisor/ }));
    expect(await screen.findByText("This job has no description yet.")).toBeTruthy();
    expect(await chosen()).toBe("Warehouse Supervisor · Contoh Logistik");
    await pick("jo_text"); // back to theirs: the one found stays on offer
    expect(await screen.findByRole("option", { name: "Warehouse Supervisor · Contoh Logistik" })).toBeTruthy();
  });

  it("says so in a line when they are on no job, with the search", async () => {
    server.apps = [];
    beside();
    openJobTab();
    expect(await screen.findByText("Not on a job yet. Search for any job to read its description here.")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Job" })).toBeNull();
    expect(screen.queryByRole("link", { name: /Open job/ })).toBeNull();
    search("senior");
    fireEvent.click(await screen.findByRole("button", { name: /^Senior Accountant/ }));
    expect(await screen.findByText("Close the books of two companies.")).toBeTruthy();
  });

  it("chooses none by itself when only earlier jobs are left", async () => {
    server.apps = [on(filled), on(text, { stage: "rejected" })];
    beside();
    openJobTab();
    expect(await screen.findByText(/^Not on an open job now\./)).toBeTruthy();
    expect(await chosen()).toBe("Choose a job");
    await pick("jo_filled");
    expect(await screen.findByText("Weekly reports.")).toBeTruthy();
  });

  it("still searches when their jobs may not be seen, or could not be read", async () => {
    beside(MAY.filter((p) => p !== "pipeline:read"));
    openJobTab();
    expect(screen.getByText("Search for any job to read its description here.")).toBeTruthy();
    expect(asked()).not.toContain("/v1/candidates/{candidateId}/applications");
    cleanup();
    server.apps = "refused";
    beside();
    openJobTab();
    expect(await screen.findByText(/The jobs could not be read/)).toBeTruthy();
    expect(screen.getByLabelText("Search any job")).toBeTruthy();
    expect(screen.queryByText(/Not on a job yet/), "not known, so not said").toBeNull();
  });

  it("keeps the job chosen for this candidate after a reload, and for them alone", async () => {
    beside();
    openJobTab();
    await jobChoice();
    search("warehouse");
    fireEvent.click(await screen.findByRole("button", { name: /^Warehouse Supervisor/ }));
    cleanup();
    beside();
    openJobTab();
    await waitFor(async () => { expect(await chosen()).toBe("Warehouse Supervisor · Contoh Logistik"); });
    cleanup();
    beside(MAY, "cand_other");
    openJobTab();
    expect(await chosen()).toBe("Finance Manager · Northwind Trading Sdn Bhd");
  });

  it("opens the job in a tab of its own, so the call is never left", async () => {
    beside();
    openJobTab();
    const link = await screen.findByRole("link", { name: /Open job/ });
    expect(link.getAttribute("href")).toBe("#/jobs/jo_pdf");
    expect(link.getAttribute("target")).toBe("_blank");
  });
});

describe("what is shown of the job", () => {
  it("shows its newest file, with a choice when there are several", async () => {
    beside();
    openJobTab();
    expect(await screen.findByTitle("revised.pdf")).toBeTruthy();
    expect(screen.queryByText("Pasted, older than the file.")).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Job description file" }), { target: { value: "first" } });
    expect(await screen.findByTitle("first.pdf")).toBeTruthy();
    expect(vi.mocked(files.fetchFile).mock.calls.map((c) => c[0])).toEqual(["/v1/jd-files/revised/file", "/v1/jd-files/first/file"]);
  });

  it("offers no choice of files when there is one", async () => {
    server.jdFiles = { jo_pdf: [jd("only")] };
    beside();
    openJobTab();
    expect(await screen.findByTitle("only.pdf")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Job description file" })).toBeNull();
    expect(screen.getByText("only.pdf").tagName).toBe("STRONG");
  });

  it("shows the text on the job when it has no file", async () => {
    beside();
    openJobTab();
    await pick("jo_text");
    expect(await screen.findByText("Close the books of two companies.")).toBeTruthy();
    expect(asked()).not.toContain("/v1/jobs/{jobId}/ads");
  });

  it("shows the text of its ad when it has neither, the published one first", async () => {
    server.apps = [on(ad)];
    beside();
    openJobTab();
    expect(await screen.findByText("Six years in finance")).toBeTruthy();
    expect(screen.getByText("Finance partner, Shah Alam")).toBeTruthy();
    expect(screen.queryByText("Not out yet.")).toBeNull();
  });

  it("says there is none, with the job a click away", async () => {
    server.apps = [on(none)];
    beside();
    openJobTab();
    expect(await screen.findByText("This job has no description yet.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Open job/ }).getAttribute("href")).toBe("#/jobs/jo_none");
  });

  it("never shows the job's budget or fee", async () => {
    beside();
    openJobTab();
    await screen.findByTitle("revised.pdf");
    expect(document.body.innerHTML).not.toMatch(/12[,.]?345|15[,.]?678|\b23\b/);
  });
});
