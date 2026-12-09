import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { fakeCompanion, ok, renderWithClient, sentBody } from "../test-utils";
import type { JobRow } from "./linkedin/linkedinJobSearch";
import { LinkedInJobSearch } from "./LinkedInJobSearch";

let stopCompanion: () => void = () => undefined;
afterEach(() => {
  stopCompanion();
  cleanup();
  vi.restoreAllMocks();
});

// Made-up jobs at made-up companies, as the companion reads them from a results page.
const job = (id: string, company: string, role: string, over: Partial<JobRow> = {}): JobRow => ({
  url: `https://www.linkedin.com/jobs/view/${id}`, company, role, location: "Kuala Lumpur, Malaysia",
  date_posted: "2026-12-01", date_posted_estimate: "", summary: `${role} for ${company}.`, ...over,
});
const known = job("4100000001", "Contoh Logistik Sdn Bhd", "Finance Manager");
const fresh = job("4100000002", "Maju Foods Bhd", "Finance Manager", { date_posted: "", date_posted_estimate: "2026-12-07" });
const later = job("4100000003", "Sinar Retail Sdn Bhd", "Senior Finance Manager");
const snapshot = (page: number, jobs: JobRow[], hasNext: boolean) => ({
  jobs, page, signature: jobs.map((j) => j.url).join(","), empty: false, loading: false, has_next: hasNext, at_bottom: true,
});

/** A companion that reads a two-page search: page 1 then (after Next) page 2. Next waits for nextLater, when asked. */
function twoPages({ nextLater = false } = {}) {
  let page = 1;
  const fake = fakeCompanion((action, args) => {
    if (action === "jobSearchBegin") return { result: { tab_id: 7 } };
    if (action === "jobSearchEnd" || action === "cancel") return { result: {} };
    if (action === "jobSearchRead" && args.method === "readJobSearch") {
      return { result: page === 1 ? snapshot(1, [known, fresh], true) : snapshot(2, [later], false) };
    }
    if (action === "jobSearchRead" && args.method === "nextJobSearch") {
      if (nextLater) return null;
      page = 2;
      return { result: true };
    }
    return { error: `unexpected ${action}` };
  }, "1.17.0");
  stopCompanion = fake.stop;
  return { ...fake, next: () => { page = 2; } };
}

/** Leads knows the first job's ad already; then saves what is picked. */
function leads() {
  return vi.spyOn(api, "POST").mockImplementation(((path: string, init: { body: { items: { url: string }[] } }) => Promise.resolve(ok(
    path === "/v1/job-leads/known"
      ? { items: init.body.items.map((i) => (i.url === known.url ? { jobLeadId: "lead_9", by: "url" } : { jobLeadId: null, by: null })) }
      : { items: init.body.items.map((_, n) => ({ jobLeadId: `lead_new_${String(n)}`, created: true, already: null })), created: init.body.items.length, already: 0 },
  ))) as never);
}

const show = (onOpenLead = vi.fn()) => {
  renderWithClient(<LinkedInJobSearch canSeeCompanies={false} onClose={vi.fn()} onOpenLead={onOpenLead} />);
  return onOpenLead;
};

describe("Find on LinkedIn in Job leads", () => {
  it("asks for the companion that reads LinkedIn jobs when an older one is connected", async () => {
    stopCompanion = fakeCompanion(() => null, "1.16.1").stop;
    show();
    expect(await screen.findByText(/Update the companion to 1\.17\.0 to read LinkedIn jobs \(you have 1\.16\.1\)/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Find on LinkedIn" }).disabled).toBe(true);
  });

  it("reads the search page by page, marks the jobs already in Leads, and saves only the picked ones", async () => {
    const companion = twoPages({ nextLater: true });
    const post = leads();
    const onOpenLead = show();
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: "Find on LinkedIn" }).disabled).toBe(false); });
    fireEvent.change(screen.getByLabelText("Job keywords"), { target: { value: " finance manager " } });
    fireEvent.change(screen.getByLabelText("Location"), { target: { value: "Kuala Lumpur" } });
    fireEvent.change(screen.getByLabelText("Pages"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Find on LinkedIn" }));

    expect(await screen.findByText("Page 2 of 2, 2 jobs so far")).toBeTruthy(); // page 1 read; Next is slow
    const begin = companion.asked.find((a) => a.action === "jobSearchBegin");
    expect(begin?.args).toMatchObject({ use_open: false, query: "finance manager", location: "Kuala Lumpur", max_pages: 2 });
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    const nextCall = companion.asked.find((a) => a.args.method === "nextJobSearch");
    companion.next();
    companion.reply(nextCall?.id ?? "", { result: true });

    expect(await screen.findByText("Read 2 pages: 3 jobs.")).toBeTruthy();
    await waitFor(() => { expect(companion.asked.some((a) => a.action === "jobSearchEnd")).toBe(true); });
    const list = screen.getByRole("region", { name: "Jobs found on LinkedIn" });
    const inLeads = await within(list).findByRole("button", { name: "Already in Leads" });
    expect(within(list).getByRole<HTMLInputElement>("checkbox", { name: "Pick Finance Manager at Contoh Logistik Sdn Bhd" }).disabled).toBe(true);
    expect(within(list).getByText(/3 jobs read, 1 already in Leads/)).toBeTruthy();
    fireEvent.click(inLeads);
    expect(onOpenLead).toHaveBeenCalledWith("lead_9");

    fireEvent.click(within(list).getByRole("checkbox", { name: "Pick Finance Manager at Maju Foods Bhd" }));
    fireEvent.click(within(list).getByRole("button", { name: "Save selected (1)" }));
    expect(await within(list).findByText("Saved 1.")).toBeTruthy();
    const save = post.mock.calls.findIndex((c) => c[0] === "/v1/job-leads/capture-batch");
    expect(sentBody(post, save)).toEqual({ items: [{
      url: `${fresh.url}/`, companyName: "Maju Foods Bhd", title: "Finance Manager", location: "Kuala Lumpur, Malaysia",
      postedAt: "2026-12-07T00:00:00Z", adText: "Finance Manager for Maju Foods Bhd.",
    }] });
    expect(within(list).getAllByRole("button", { name: "Already in Leads" })).toHaveLength(2); // the saved one is in Leads now
    expect(within(list).getByRole<HTMLButtonElement>("button", { name: "Save selected" }).disabled).toBe(true);
  });

  it("picks all the new jobs shown by the filters, and none", async () => {
    twoPages();
    leads();
    show();
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: "Find on LinkedIn" }).disabled).toBe(false); });
    fireEvent.change(screen.getByLabelText("Job keywords"), { target: { value: "finance manager" } });
    fireEvent.click(screen.getByRole("button", { name: "Find on LinkedIn" }));
    const list = await screen.findByRole("region", { name: "Jobs found on LinkedIn" });
    await within(list).findByRole("button", { name: "Already in Leads" });
    await waitFor(() => { expect(within(list).getAllByText("New")).toHaveLength(2); });
    fireEvent.change(within(list).getByLabelText("Filter by job title"), { target: { value: "senior" } });
    expect(within(list).getByText(/· 1 shown/)).toBeTruthy();
    fireEvent.click(within(list).getByRole("button", { name: "Select all" }));
    expect(within(list).getByRole("button", { name: "Save selected (1)" })).toBeTruthy();
    fireEvent.change(within(list).getByLabelText("Filter by job title"), { target: { value: "" } });
    fireEvent.click(within(list).getByRole("button", { name: "Select all" }));
    expect(within(list).getByRole("button", { name: "Save selected (2)" }), "never the one in Leads").toBeTruthy();
    fireEvent.click(within(list).getByRole("button", { name: "Select none" }));
    expect(within(list).getByRole<HTMLButtonElement>("button", { name: "Save selected" }).disabled).toBe(true);
  });

  it("lists the LinkedIn job searches open in tabs and reads the one chosen", async () => {
    const companion = fakeCompanion((action) => {
      if (action === "jobSearchTabs") return { result: [{ id: 12, title: "Finance manager jobs", search: "finance manager", location: "Penang" }] };
      if (action === "jobSearchBegin") return { result: { tab_id: 12 } };
      if (action === "jobSearchRead") return { result: { ...snapshot(1, [], false), empty: true } };
      return { result: {} };
    }, "1.17.0");
    stopCompanion = companion.stop;
    show();
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: "Find on LinkedIn" }).disabled).toBe(false); });
    fireEvent.click(screen.getByLabelText("Use a search already open"));
    expect(await screen.findByRole("option", { name: "finance manager · Penang" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("LinkedIn job search"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Find on LinkedIn" }));
    expect(await screen.findByText("Read 0 pages: 0 jobs.")).toBeTruthy();
    expect(companion.asked.find((a) => a.action === "jobSearchBegin")?.args).toMatchObject({ use_open: true, source_tab_id: 12, max_pages: 3 });
  });

  it("stops when asked, keeping the jobs read so far", async () => {
    let held = "";
    const companion = fakeCompanion((action, args) => {
      if (action === "jobSearchBegin") return { result: { tab_id: 7 } };
      if (action === "jobSearchRead" && args.method === "readJobSearch") return { result: snapshot(1, [known, fresh], true) };
      if (action === "jobSearchRead") return null; // Next is slow
      if (action === "cancel") { held = "cancel"; return { result: {} }; }
      return { result: {} };
    }, "1.17.0");
    stopCompanion = companion.stop;
    leads();
    show();
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: "Find on LinkedIn" }).disabled).toBe(false); });
    fireEvent.change(screen.getByLabelText("Job keywords"), { target: { value: "finance manager" } });
    fireEvent.click(screen.getByRole("button", { name: "Find on LinkedIn" }));
    expect(await screen.findByText("Page 2 of 3, 2 jobs so far")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => { expect(held).toBe("cancel"); });
    const pending = companion.asked.find((a) => a.args.method === "nextJobSearch");
    companion.reply(pending?.id ?? "", { error: "Stopped." }); // the companion ends the read it was doing
    expect(await screen.findByText("Stopped. 2 jobs read so far are kept below.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Jobs found on LinkedIn" })).toBeTruthy();
  });

  it("says why LinkedIn could not be read", async () => {
    stopCompanion = fakeCompanion((action) => (action === "jobSearchBegin" ? { error: "Sign in to LinkedIn in this browser, then try again." } : { result: {} }), "1.17.0").stop;
    show();
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: "Find on LinkedIn" }).disabled).toBe(false); });
    fireEvent.click(screen.getByRole("button", { name: "Find on LinkedIn" }));
    expect(await screen.findByRole("alert")).toBeTruthy(); // nothing typed: asks for keywords first
    expect(screen.getByText("Type the job keywords, for example finance manager.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Job keywords"), { target: { value: "finance manager" } });
    fireEvent.click(screen.getByRole("button", { name: "Find on LinkedIn" }));
    expect(await screen.findByText("Sign in to LinkedIn in this browser, then try again.")).toBeTruthy();
  });
});
