import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import * as files from "../api/files";
import { handJd } from "../components/jdHandover";
import { attention, attentionOf, goodNews } from "../components/JobProgressTable";
import { ok, RECRUITER, renderWithClient, testFieldSettings, testMe } from "../test-utils";
import { JobList } from "./JobList";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
const job = (id: string, title: string, openDays: number, ownerName: string | null = "Demo Recruiter") => ({
  id, title, companyId: "comp_1", companyName: "Contoh Capital", status: "open" as const, location: "Kuala Lumpur", openings: 1,
  ownerId: ownerName ? "usr_1" : null, ownerName, createdAt: ago(openDays), updatedAt: ago(1),
});
const counts = (c: Partial<Record<"applied" | "screening" | "submitted" | "interview" | "offer" | "placed", number>>) =>
  ({ applied: 0, screening: 0, submitted: 0, interview: 0, offer: 0, placed: 0, ...c });

describe("the jobs list", () => {
  it("says why an open job needs attention", () => {
    const p = (c: ReturnType<typeof counts>, lastMovedAt: string | null, waiting = 0) => ({ jobId: "j", stageCounts: c, lastMovedAt, waiting, waitingCounts: counts({}) });
    expect(attention(job("j", "A", 21), p(counts({}), null))).toBe("No candidates in 3 weeks");
    expect(attention(job("j", "A", 5), p(counts({}), null))).toBeNull();
    expect(attention(job("j", "A", 30), p(counts({ submitted: 3 }), ago(9), 3))).toBe("3 waiting over 7 days");
    expect(attention(job("j", "A", 30), p(counts({ placed: 1 }), ago(10)))).toBe("Nothing moved in 10 days");
    expect(attention(job("j", "A", 30), p(counts({ applied: 2 }), ago(1)))).toBeNull();
    expect(attentionOf(job("j", "A", 30), p(counts({ submitted: 3 }), ago(9), 3))?.level, "amber: someone waiting").toBe("waiting");
    expect(attentionOf(job("j", "A", 30), p(counts({ placed: 1 }), ago(10)))?.level, "red: stalled").toBe("stalled");
    expect(goodNews(p(counts({ submitted: 2, offer: 1 }), null))).toBe("1 offer out");
    expect(goodNews(p(counts({ submitted: 2 }), null))).toBe("2 with the client");
    expect(goodNews(p(counts({ applied: 2 }), null))).toBeNull();
    expect(attention({ ...job("j", "A", 30), status: "on_hold" }, p(counts({}), null))).toBeNull();
  });

  it("shows each job's candidates per stage as a heat map, the numbers on top, and the ones needing attention on their own", async () => {
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/me" ? ok(testMe(RECRUITER)) : ok(path === "/v1/jobs"
      ? { items: [job("jo_1", "Risk Analyst", 34), job("jo_2", "Senior Accountant", 5, "Mei Kee")], nextCursor: null }
      : { items: [
        { jobId: "jo_1", stageCounts: counts({ applied: 1, screening: 2, submitted: 3 }), lastMovedAt: ago(9.5), waiting: 3, waitingCounts: counts({ submitted: 3 }) },
        { jobId: "jo_2", stageCounts: counts({ applied: 7 }), lastMovedAt: ago(0), waiting: 0, waitingCounts: counts({}) },
      ] }))) as never);
    renderWithClient(<JobList canCreate={false} />);
    const risk = (await screen.findByRole("link", { name: "Risk Analyst" })).closest("tr") as HTMLElement;
    const submitted = await within(risk).findByRole("link", { name: "3 in Submitted for Risk Analyst" });
    expect(submitted.getAttribute("href"), "a number opens the job at that stage").toBe("#/jobs/jo_1?stage=submitted");
    expect(submitted.className, "an amber ring: someone waiting over 7 days").toContain("stall");
    expect(within(risk).getByRole("link", { name: "2 in Screening for Risk Analyst" }).className).toContain("h2");
    expect(risk.className).toContain("needs-attention");
    expect(within(risk).getByText("3 waiting over 7 days").className).toContain("amber");
    expect(risk.textContent).toContain("34 days");
    expect(risk.textContent).toContain("9 days ago");
    const accountant = screen.getByRole("link", { name: "Senior Accountant" }).closest("tr") as HTMLElement;
    expect(within(accountant).getByRole("link", { name: "7 in Applied for Senior Accountant" }).className).toContain("h3");
    expect(accountant.textContent).toContain("today");

    const numbers = screen.getByRole("group", { name: "Job numbers" });
    const kpi = (label: string) => within(numbers).getByText(label).closest(".kpi")?.querySelector("strong")?.textContent;
    expect(kpi("Open jobs")).toBe("2");
    expect(kpi("Candidates in play")).toBe("13");
    expect(kpi("Waiting over 7 days")).toBe("3");
    expect(kpi("Average time open")).toBe("20 days");
    expect(within(numbers).getByText(/1 new this week/)).toBeTruthy();
    expect(screen.getByRole("row", { name: /^All shown/ }).textContent).toBe("All shown823000");
    expect(within(risk).getByLabelText("Demo Recruiter").textContent).toBe("DR");
    expect((get.mock.calls as unknown[][]).find((c) => c[0] === "/v1/pipeline/jobs")?.[1]).toEqual({ params: { query: { jobId: ["jo_1", "jo_2"] } } });

    fireEvent.click(screen.getByRole("button", { name: "Needs attention 1" }));
    expect(screen.queryByRole("link", { name: "Senior Accountant" })).toBeNull();
    expect(kpi("Open jobs"), "the numbers follow the jobs shown").toBe("1");
    expect(kpi("Candidates in play")).toBe("6");
  });
});

describe("whose jobs", () => {
  afterEach(() => { window.location.hash = ""; });
  const answers = (mine: object[], all: object[]) => vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { mine?: boolean; jobId?: string[] } } }) => Promise.resolve(
    path === "/v1/me" ? ok(testMe(RECRUITER))
      : path === "/v1/jobs" ? ok({ items: init?.params?.query?.mine ? mine : all, nextCursor: null })
        : ok({ items: (init?.params?.query?.jobId ?? []).map((jobId) => ({ jobId, stageCounts: counts({}), lastMovedAt: null, waiting: 0, waitingCounts: counts({}) })) }),
  )) as never);
  const asked = (get: ReturnType<typeof answers>) => (get.mock.calls as unknown[][]).filter((c) => c[0] === "/v1/jobs").map((c) => (c[1] as { params: { query: unknown } }).params.query);
  const titles = () => screen.getAllByRole("row").flatMap((r) => within(r).queryAllByRole("link").map((l) => l.textContent)).filter((t) => /^(Mine|Theirs)/.test(t));
  const MINE = [job("jo_1", "Mine, new", 2), job("jo_2", "Mine, empty for weeks", 30)];
  const ALL = [...MINE, job("jo_3", "Theirs, empty for weeks", 30, "Mei Kee"), job("jo_4", "Theirs, empty too", 40, "Mei Kee")];

  it("opens on the person's own, every time, with everyone's a click away", async () => {
    const get = answers(MINE, ALL);
    renderWithClient(<JobList canCreate={false} />);
    await screen.findByRole("link", { name: "Mine, new" });
    expect(screen.getByRole("button", { name: "Mine" }).getAttribute("aria-pressed")).toBe("true");
    expect(asked(get)).toEqual([{ limit: 100, status: "open", mine: true }]);
    fireEvent.click(screen.getByRole("button", { name: "All open" }));
    await screen.findByRole("link", { name: "Theirs, empty too" });
    expect(asked(get)[1]).toEqual({ limit: 100, status: "open" });
    cleanup(); // away, and back to Jobs
    renderWithClient(<JobList canCreate={false} />);
    await screen.findByRole("link", { name: "Mine, new" });
    expect(screen.queryByRole("link", { name: "Theirs, empty too" })).toBeNull();
  });

  it("counts and shows those needing attention among the jobs picked: the number is what a click shows", async () => {
    answers(MINE, ALL);
    renderWithClient(<JobList canCreate={false} />);
    const needy = await screen.findByRole("button", { name: "Needs attention 1" });
    fireEvent.click(needy);
    expect(titles()).toEqual(["Mine, empty for weeks"]);
    expect(needy.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "All open" }));
    await screen.findByRole("button", { name: "Needs attention 3" });
    expect(titles()).toEqual(["Mine, empty for weeks", "Theirs, empty for weeks", "Theirs, empty too"]);
    fireEvent.click(needy);
    expect(titles()).toHaveLength(4);
  });

  it("exports what it shows: one's own, and with the switch on only those needing attention", async () => {
    answers(MINE, ALL);
    const exported = vi.spyOn(files, "downloadExport").mockResolvedValue(undefined);
    renderWithClient(<JobList canCreate={false} canExport />);
    const needy = await screen.findByRole("button", { name: "Needs attention 1" });
    const csv = async () => {
      exported.mockClear();
      fireEvent.click(screen.getByRole("menuitem", { name: "CSV", hidden: true }));
      await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("menuitem", { name: "CSV", hidden: true }).disabled).toBe(false); });
      return exported.mock.calls.map(([path]) => path);
    };
    expect(await csv()).toEqual(["/v1/jobs/export?format=csv&status=open&mine=true"]);
    fireEvent.click(needy);
    expect(await csv()).toEqual(["/v1/jobs/export?format=csv&status=open&mine=true&ids=jo_2"]);
    fireEvent.click(screen.getByRole("button", { name: "All open" }));
    await screen.findByRole("button", { name: "Needs attention 3" });
    expect(await csv()).toEqual(["/v1/jobs/export?format=csv&status=open&ids=jo_2&ids=jo_3&ids=jo_4"]);
  });

  it("says when none is theirs, and leads to everyone's", async () => {
    answers([], ALL);
    renderWithClient(<JobList canCreate={false} />);
    expect((await screen.findByText(/You have no open jobs\./)).textContent).toBe("You have no open jobs. See all open jobs");
    fireEvent.change(screen.getByLabelText("Search jobs"), { target: { value: "tax" } });
    fireEvent.click(await screen.findByRole("button", { name: "Look in all jobs" }));
    expect(await screen.findByRole("link", { name: "Theirs, empty too" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "All open" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("looks at every job for a search handed over by the search box", async () => {
    window.location.hash = "#/jobs?q=audit";
    const get = answers(MINE, ALL);
    renderWithClient(<JobList canCreate={false} />);
    await screen.findByRole("link", { name: "Theirs, empty too" });
    expect(asked(get)).toEqual([{ limit: 100, q: "audit" }]);
  });
});

it("has a button beside the job views for the company's whole careers page", async () => {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/me" ? ok(testMe(RECRUITER))
    : path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok({ items: [], nextCursor: null }))) as never);
  renderWithClient(<JobList canCreate={false} />);
  const link = await screen.findByRole("link", { name: "Careers page" });
  expect(link.getAttribute("href")).toBe(`${window.location.origin}/careers/demo-company`);
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.parentElement?.querySelector('[aria-label="Which jobs"]'), "beside Mine / All open").toBeTruthy();
});

it("opens Add job with a JD handed over while Jobs is already open (Create job from Outlook or WhatsApp)", async () => {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/me" ? ok(testMe(RECRUITER)) : path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok({ items: [], nextCursor: null }))) as never);
  const sent = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
    id: "jdf_1", jobId: null, fileName: "JD.docx", status: "read", error: null, details: { title: "Finance Manager" }, createdAt: "2026-12-03T00:00:00Z",
  }), { status: 201 }));
  renderWithClient(<JobList canCreate />);
  await screen.findByRole("button", { name: "Add job" });
  expect(screen.queryByLabelText("Job title")).toBeNull();
  act(() => { handJd(new File(["Position: Finance Manager"], "JD.docx")); });
  await waitFor(() => { expect(screen.getByLabelText<HTMLInputElement>("Job title").value).toBe("Finance Manager"); });
  expect(sent.mock.calls[0]?.[0]).toBe("/v1/jd-files");
});

it("opens Add job from a JD dropped anywhere on Jobs (from the computer or the WhatsApp app), and names a file that is not one", async () => {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/me" ? ok(testMe(RECRUITER)) : path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok({ items: [], nextCursor: null }))) as never);
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
    id: "jdf_2", jobId: null, fileName: "JD.pdf", status: "read", error: null, details: { title: "Tax Manager" }, createdAt: "2026-12-03T00:00:00Z",
  }), { status: 201 }));
  renderWithClient(<JobList canCreate />);
  const hint = await screen.findByText(/Drop a JD anywhere to add a job/);
  // Under the + that adds a job, with the list's other tools (1.131.0).
  const tools = screen.getByRole("button", { name: "Add job" }).closest(".list-tools");
  expect(tools?.contains(hint)).toBe(true);
  expect(tools?.querySelector(".row")?.contains(hint)).toBe(false);
  const page = screen.getByRole("main");
  const dropping = (file: File) => ({ dataTransfer: { types: ["Files"], files: [file], dropEffect: "" } });
  fireEvent.drop(page, dropping(new File(["MZ"], "setup.exe")));
  expect(await screen.findByText(/Not a JD file: setup\.exe/)).toBeTruthy();
  expect(screen.queryByLabelText("Job title")).toBeNull();
  fireEvent.drop(page, dropping(new File(["Position: Tax Manager"], "Contoh - Tax Manager JD.pdf", { type: "application/pdf" })));
  await waitFor(() => { expect(screen.getByLabelText<HTMLInputElement>("Job title").value).toBe("Tax Manager"); });
});

it("offers no drop to someone who cannot add jobs", async () => {
  vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [], nextCursor: null }));
  renderWithClient(<JobList canCreate={false} />);
  await screen.findByRole("heading", { name: "Jobs" });
  expect(screen.queryByText(/Drop a JD anywhere/)).toBeNull();
});

// Each upload answers with its own read JD (a Response can be read only once).
const readJds = () => vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => {
  const file = (init?.body as FormData).get("file") as File;
  return Promise.resolve(new Response(JSON.stringify({
    id: `jdf_${file.name}`, jobId: null, fileName: file.name, status: "read", error: null,
    details: { title: file.name.replace(/\..*$/u, ""), description: `What ${file.name} says.` }, createdAt: "2026-12-03T00:00:00Z",
  }), { status: 201 }));
});
const fieldsAndNoJobs = () => vi.spyOn(api, "GET").mockImplementation(((path: string) =>
  Promise.resolve(path === "/v1/me" ? ok(testMe(RECRUITER)) : path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok({ items: [], nextCursor: null }))) as never);
const dropping = (file: File) => ({ dataTransfer: { types: ["Files"], files: [file], dropEffect: "" } });

it("opens Add job blank after a dropped JD's form was cancelled (the cancelled JD is not sent or read again)", async () => {
  fieldsAndNoJobs();
  const sent = readJds();
  renderWithClient(<JobList canCreate />);
  await screen.findByRole("button", { name: "Add job" });
  fireEvent.drop(screen.getByRole("main"), dropping(new File(["Wrong client"], "Wrong client JD.pdf")));
  await waitFor(() => { expect(screen.getByLabelText<HTMLInputElement>("Job title").value).toBe("Wrong client JD"); });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(await screen.findByRole("button", { name: "Add job" }));
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); }); // time for an upload to be sent and read
  expect(sent).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText<HTMLInputElement>("Job title").value, "blank, to type a job by hand").toBe("");
});

it("fills the open Add job form from a JD dropped on the page or handed over, keeping what was typed", async () => {
  fieldsAndNoJobs();
  const sent = readJds();
  renderWithClient(<JobList canCreate />);
  fireEvent.click(await screen.findByRole("button", { name: "Add job" }));
  fireEvent.change(screen.getByLabelText("Location"), { target: { value: "Penang" } });
  fireEvent.change(screen.getByLabelText("Openings"), { target: { value: "3" } });
  // Onto the form's description, not its own drop box.
  fireEvent.drop(screen.getByLabelText("Description"), dropping(new File(["Tax"], "Tax Manager.pdf")));
  await waitFor(() => { expect(screen.getByLabelText<HTMLInputElement>("Job title").value).toBe("Tax Manager"); });
  expect(screen.getByLabelText<HTMLInputElement>("Location").value, "typed: kept").toBe("Penang");
  expect(screen.getByLabelText<HTMLInputElement>("Openings").value).toBe("3");
  expect(screen.getByLabelText<HTMLTextAreaElement>("Description").value).toBe("What Tax Manager.pdf says.");
  // Create job from WhatsApp or Outlook while it is open: the same, the last JD's words replaced.
  act(() => { handJd(new File(["Audit"], "Audit Lead.docx")); });
  await waitFor(() => { expect(screen.getByLabelText<HTMLInputElement>("Job title").value).toBe("Audit Lead"); });
  expect(screen.getByLabelText<HTMLInputElement>("Location").value).toBe("Penang");
  expect(screen.getByLabelText<HTMLInputElement>("Openings").value).toBe("3");
  expect(screen.getByLabelText<HTMLTextAreaElement>("Description").value).toBe("What Audit Lead.docx says.");
  expect(sent).toHaveBeenCalledTimes(2);
});
