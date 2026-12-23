// What is read beside a call stays put: a failed or later read in the
// background, a newer file, a long list of results (the tabs themselves and
// which job is chosen: CallCv.test.tsx).
import { focusManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import * as files from "../api/files";
import { clearToken, setToken } from "../auth";
import { failure, ok, renderWithClient } from "../test-utils";
import { CallCv } from "./CallCv";

const MAY: Permission[] = ["candidates:read", "documents:read", "jobs:read", "pipeline:read"];
const COMPANY = "Northwind Trading Sdn Bhd";
const TEXT = "Close the books of two companies.";
const APPS = "/v1/candidates/{candidateId}/applications", DOCS = "/v1/candidates/{candidateId}/documents";
const cv = { id: "doc_1", candidateId: "cand_1", source: "original", fileName: "Dana Lim CV.doc", contentType: "application/msword", status: "extracted", extractedText: "Dana Lim, Finance Manager", pdfStatus: null, createdAt: "2026-11-01T00:00:00Z" };
const jd = (id: string, over: Partial<Schemas["JdFile"]> = {}): Schemas["JdFile"] => ({
  id, jobId: "jo_a", fileName: `${id}.pdf`, contentType: "application/pdf", sizeBytes: 10, status: "read", error: null, details: null, pdfStatus: null, createdAt: "2026-12-01T00:00:00Z", ...over,
});
const on = (jobId: string, jobTitle: string, createdAt = "2026-12-01T00:00:00Z") => ({ id: `app_${jobId}`, jobId, jobTitle, companyName: COMPANY, jobStatus: "open", stage: "screening", stageChangedAt: createdAt, createdAt });

/** What the server has, and which of its answers fail ("*": all of them). */
let server: { apps: unknown[]; title: string; text: string | null; jdFiles: unknown[]; ads: unknown[]; down: string[]; nextCursor: string | null };

beforeEach(() => {
  setToken(`h.${btoa(JSON.stringify({ tid: "tnt_1", sub: "usr_1", jti: "sess_1", exp: 4_000_000_000 })).replace(/=+$/, "")}.s`);
  server = { apps: [on("jo_a", "Senior Accountant")], title: "Senior Accountant", text: TEXT, jdFiles: [], ads: [], down: [], nextCursor: null };
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    // A failed answer takes a moment, as a real one does: what shows while it is waited for counts too.
    if (server.down.includes(path) || server.down.includes("*")) return new Promise((r) => { setTimeout(() => { r(failure("INTERNAL", "Unexpected response 502", {}, 502)); }, 20); });
    if (path === APPS) return Promise.resolve(ok({ items: server.apps }));
    if (path === DOCS) return Promise.resolve(ok({ items: [cv] }));
    if (path === "/v1/documents/{documentId}") return Promise.resolve(ok(cv));
    const job = { id: "jo_a", title: server.title, companyName: COMPANY, status: "open", location: "Shah Alam", createdAt: "2026-12-01T00:00:00Z", description: server.text };
    if (path === "/v1/jobs/{jobId}") return Promise.resolve(ok(job));
    if (path === "/v1/jobs") return Promise.resolve(ok({ items: [job], nextCursor: server.nextCursor }));
    if (path === "/v1/jobs/{jobId}/jd-files") return Promise.resolve(ok({ items: server.jdFiles }));
    if (path === "/v1/jobs/{jobId}/ads") return Promise.resolve(ok({ items: server.ads }));
    return Promise.resolve(ok({ items: [] }));
  }) as never);
  vi.spyOn(files, "fetchFile").mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
  globalThis.URL.createObjectURL = vi.fn(() => "blob:jd");
  globalThis.URL.revokeObjectURL = vi.fn();
});
afterEach(() => { cleanup(); clearToken(); vi.restoreAllMocks(); sessionStorage.clear(); focusManager.setFocused(undefined); });

const beside = () => renderWithClient(<CallCv candidateId="cand_1" permissions={MAY} />);
const description = () => { const view = beside(); fireEvent.click(screen.getByRole("tab", { name: "Job description" })); return view; };
const searchBox = () => screen.getByLabelText<HTMLInputElement>("Search any job");
/** The PDF open in the browser's viewer: its frame once the zoom that fits is worked out (a new one before that). */
const opened = async (name: string) => { await waitFor(() => { expect(screen.getByTitle(name).getAttribute("src")).toMatch(/^blob:/); }); return screen.getByTitle(name); };
/** Back in the browser window from another one: everything on the page is read again. */
const backInWindow = async () => { await act(async () => { focusManager.setFocused(false); focusManager.setFocused(true); await new Promise((r) => setTimeout(r, 50)); }); };

describe("reading again in the background", () => {
  it("keeps the job's text, and where it was scrolled to, when it fails", async () => {
    description();
    const text = await screen.findByText(TEXT);
    text.scrollTop = 222;
    server.down = ["*"];
    await backInWindow();
    expect(screen.queryByText(TEXT)).toBe(text);
    expect(screen.queryByRole("alert"), "nothing to say while all of it is there").toBeNull();
    server.down = [];
    await backInWindow();
    expect(screen.getByText(TEXT), "the same text, not one opened again at its top").toBe(text);
    expect(text.scrollTop).toBe(222);
  });

  it("keeps the text of the job's ad when it fails", async () => {
    server.text = null;
    server.ads = [{ id: "ad_1", title: "Accountant, Shah Alam", status: "published", description: "Six years in finance" }];
    description();
    const text = await screen.findByText("Six years in finance");
    server.down = ["*"];
    await backInWindow();
    expect(screen.queryByText("Six years in finance")).toBe(text);
  });

  it("keeps the CV when it fails", async () => {
    beside();
    const text = await screen.findByText(cv.extractedText);
    server.down = [DOCS];
    await backInWindow();
    expect(screen.queryByText(cv.extractedText)).toBe(text);
  });

  it("says what went wrong when there is nothing to show yet, and shows it once it can be read", async () => {
    server.down = ["/v1/jobs/{jobId}/jd-files"];
    description();
    expect(await screen.findByRole("alert")).toBeTruthy();
    server.down = [];
    await backInWindow();
    expect(await screen.findByText(TEXT)).toBeTruthy();
  });

  it("keeps the file open and the words typed while the candidate's jobs, never read yet, are tried again", async () => {
    server.jdFiles = [jd("brief")];
    server.down = [APPS];
    description();
    await screen.findByRole("alert");
    fireEvent.change(searchBox(), { target: { value: "senior" } });
    fireEvent.click(await screen.findByRole("button", { name: /^Senior Accountant/ }));
    const frame = await opened("brief.pdf");
    fireEvent.change(searchBox(), { target: { value: "typed" } });
    await backInWindow();
    expect(screen.queryByTitle("brief.pdf")).toBe(frame);
    expect(searchBox().value).toBe("typed");
    expect(screen.queryByText(/^Not on a job yet/)).toBeNull();
  });
});

describe("the job's files", () => {
  it("keeps the one being read when a newer one comes, which is then on offer", async () => {
    server.jdFiles = [jd("old")];
    description();
    const frame = await opened("old.pdf");
    server.jdFiles = [jd("new", { createdAt: "2026-12-10T00:00:00Z" }), jd("old")];
    await backInWindow();
    expect(screen.queryByTitle("old.pdf")).toBe(frame);
    fireEvent.change(screen.getByRole("combobox", { name: "Job description file" }), { target: { value: "new" } });
    expect(await screen.findByTitle("new.pdf")).toBeTruthy();
  });

  it("tells two of one name apart by when they were added", async () => {
    server.jdFiles = [jd("b", { fileName: "JD.pdf", createdAt: "2026-12-10T00:00:00Z" }), jd("a", { fileName: "JD.pdf" })];
    description();
    const choice = await screen.findByRole<HTMLSelectElement>("combobox", { name: "Job description file" });
    const names = [...choice.options].map((o) => o.textContent);
    expect(names[0]).toMatch(/^JD\.pdf · added .*10 Dec 2026/);
    expect(names[1]).toMatch(/^JD\.pdf · added .*1 Dec 2026/);
  });

  it("shows a picture at its full width, to scroll in, as the CV side does: not squeezed to the height left", async () => {
    server.jdFiles = [jd("scan", { fileName: "JD photo.png", contentType: "image/png" })];
    description();
    const picture = await screen.findByAltText("JD photo.png");
    expect(picture.parentElement?.className).toBe("cv-picture");
    expect(picture.className).not.toContain("jd-preview-body");
  });
});

describe("the job's name", () => {
  it("is written out below its choice when it is long, and on pointing at the choice", async () => {
    const title = "Group Financial Reporting and Consolidation Manager (Peninsular Malaysia)";
    server.apps = [on("jo_a", title)];
    server.title = title;
    description();
    const choice = await screen.findByRole("combobox", { name: "Job" });
    expect(choice.title).toBe(`${title} · ${COMPANY}`);
    expect(document.querySelector(".call-job-name")?.textContent).toBe(`${title} · ${COMPANY}`);
    expect(document.querySelector(".call-job-name.long")).toBeTruthy();
    cleanup();
    server.apps = [on("jo_a", "Senior Accountant")];
    server.title = "Senior Accountant";
    description();
    await screen.findByText(TEXT);
    expect(document.querySelector(".call-job-name")?.className, "a short one: on a phone only").not.toContain("long");
  });

  it("says since when they are on it when two of their jobs have the same name", async () => {
    server.apps = [on("jo_a", "Senior Accountant", "2026-12-10T00:00:00Z"), on("jo_b", "Senior Accountant"), on("jo_c", "Accountant")];
    description();
    const choice = await screen.findByRole<HTMLSelectElement>("combobox", { name: "Job" });
    expect([...choice.options].map((o) => o.textContent)).toEqual([
      `Senior Accountant · ${COMPANY}, added 10 Dec 2026`, `Senior Accountant · ${COMPANY}, added 1 Dec 2026`, `Accountant · ${COMPANY}`,
    ]);
  });
});

describe("the job search's results", () => {
  const results = () => document.querySelector<HTMLElement>(".picker-results");

  it("lie over the description, which keeps its size and place, and scroll by themselves", async () => {
    description();
    const text = await screen.findByText(TEXT);
    fireEvent.change(searchBox(), { target: { value: "senior" } });
    await screen.findByRole("button", { name: /^Senior Accountant/ });
    const style = document.createElement("style");
    style.textContent = readFileSync(join(process.cwd(), "src", "styles.css"), "utf8");
    document.head.append(style);
    const shown = getComputedStyle(results() ?? document.body);
    expect([shown.position, shown.overflow]).toEqual(["absolute", "auto"]);
    expect(style.textContent).toMatch(/\.picker-over \.picker-results \{[^}]*max-height: min\(22rem, 50vh\)/);
    style.remove();
    expect(screen.getByText(TEXT)).toBe(text);
  });

  it("say so when there are more than they show", async () => {
    server.nextCursor = "jo_next";
    description();
    fireEvent.change(searchBox(), { target: { value: "senior" } });
    expect(await screen.findByText("More match: type more words to find them.")).toBeTruthy();
    cleanup();
    server.nextCursor = null;
    description();
    fireEvent.change(searchBox(), { target: { value: "senior" } });
    await screen.findByRole("button", { name: /^Senior Accountant/ });
    expect(screen.queryByText(/^More match/)).toBeNull();
  });

  it("go away with Escape, or on going back to the description, and come back with the words typed", async () => {
    description();
    await screen.findByText(TEXT);
    fireEvent.change(searchBox(), { target: { value: "senior" } });
    const found = await screen.findByRole("button", { name: /^Senior Accountant/ });
    fireEvent.blur(searchBox(), { relatedTarget: found }); // onto a result: they stay
    expect(results()).toBeTruthy();
    fireEvent.blur(searchBox(), { relatedTarget: null });
    expect(results()).toBeNull();
    expect(searchBox().value).toBe("senior");
    fireEvent.focus(searchBox());
    await waitFor(() => { expect(results()).toBeTruthy(); });
    fireEvent.keyDown(searchBox(), { key: "Escape" });
    expect(results()).toBeNull();
    expect(searchBox().value).toBe("");
  });
});
