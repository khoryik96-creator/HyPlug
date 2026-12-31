import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Application, type Permission, type Schemas } from "../api/client";
import { ok, RECRUITER, renderWithClient, testFieldSettings, testMe } from "../test-utils";
import { JobDetail } from "./JobDetail";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = "";
  sessionStorage.clear(); // the section last open on a job (1.204.0)
});
beforeEach(() => { localStorage.setItem("hp.pipelineView", "board"); }); // the cards to tick

const JOB = "jo_01jbz6w0m0k8q9x2r3s4t5v6w7";
const job = { id: JOB, title: "Finance Manager", companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7", companyName: "Maju Foods Bhd", status: "open",
  location: "Kuala Lumpur", country: "MY", openings: 1, ownerId: null, ownerName: null, description: null, intakeDate: null, contactName: "Aisyah Rahman",
  createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z" };
const farid: Application = {
  id: "appl_01jbz6w0m0k8q9x2r3s4t5v6w1", candidateId: "cand_01jbz6w0m0k8q9x2r3s4t5v6w1", candidateName: "Farid Hassan", stage: "submitted",
  version: 1, jobId: JOB, jobTitle: "Finance Manager", companyId: job.companyId, companyName: job.companyName, candidateTitle: "Accountant",
  candidateAvailability: null, reason: null, reasonNote: null, category: null, channel: null,
  stageChangedAt: "2026-12-10T00:00:00Z", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-10T00:00:00Z",
};
const link = { id: "csl_01jbz6w0m0k8q9x2r3s4t5v6w7", jobId: JOB, status: "open", message: null, expiresAt: "2026-12-30T02:00:00Z", revokedAt: null,
  openedAt: null, lastOpenedAt: null, emailedTo: null, createdByName: "Dewi", createdAt: "2026-12-12T02:00:00Z", candidates: [] } as Schemas["ClientShortlist"];

/** The job page's requests: the job, its pipeline (Farid), one client link, the AI off. */
function mockApi() {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/jobs/{jobId}" ? ok(job)
      : path === "/v1/settings/fields" ? testFieldSettings()
        : path === "/v1/me" ? ok(testMe(RECRUITER))
          : path === "/v1/assistant" ? ok({ enabled: false, usedTokens: 0, monthlyTokens: 1000, usedPercent: 0 })
            : path === "/v1/jobs/{jobId}/client-shortlists" ? ok({ items: [link] })
              : path === "/v1/jobs/{jobId}/applications" ? ok({ items: [farid] })
                : ok({ items: [], fields: [] }),
  )) as never);
}
const tabNames = () => screen.getAllByRole("tab").map((t) => t.textContent);
const BASE: Permission[] = ["jobs:read", "pipeline:read", "assistant:use"];

describe("a job's Job brief tab (1.308.0)", () => {
  const CALLS: Permission[] = ["notes:read", "contacts:read"]; // they are calls with the client's contacts
  const used = { noteId: "note_1", kind: "bd_call", body: "Hiring needs: SAP S/4HANA", sensitive: false, authorName: "Aina", createdAt: "2026-12-02T09:00:00Z", mentions: [],
    attendees: [], contact: { id: "cont_1", name: "Mei Tan", title: null }, used: true };
  const withBriefs = (...calls: object[]) => {
    const get = mockApi(), rest = get.getMockImplementation() as unknown as (path: string) => Promise<never>;
    return get.mockImplementation(((path: string) => (path === "/v1/jobs/{jobId}/briefs" ? Promise.resolve(ok({ items: calls })) : rest(path))) as never);
  };

  it("sits beside Notes & activity and Job details, with how many calls the job uses", async () => {
    withBriefs(used, { ...used, noteId: "note_2", used: false });
    renderWithClient(<JobDetail id={JOB} permissions={[...BASE, ...CALLS]} />);
    await waitFor(() => { expect(tabNames().slice(0, 4)).toEqual(["Notes & activity", "Job details", "Job brief 1", "Job ads"]); });
    fireEvent.click(screen.getByRole("tab", { name: "Job brief 1" }));
    expect(await within(await screen.findByRole("region", { name: "Job brief" })).findByText("SAP S/4HANA")).toBeTruthy();
  });

  it("has no number while the job uses none, and opens from a link to it", async () => {
    withBriefs({ ...used, used: false });
    window.location.hash = `#/jobs/${JOB}?tab=brief`;
    renderWithClient(<JobDetail id={JOB} permissions={[...BASE, ...CALLS, "jobs:update"]} />);
    expect(await screen.findByRole("button", { name: /^Use for this job: Business development call with Mei Tan/ })).toBeTruthy();
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Job brief");
  });

  it.each(CALLS)("is not there, nor asked for, without the permission %s", async (need) => {
    const get = withBriefs(used);
    renderWithClient(<JobDetail id={JOB} permissions={[...BASE, ...CALLS.filter((p) => p !== need)]} />);
    expect(await screen.findByRole("tab", { name: "Job ads" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: /Job brief/ })).toBeNull();
    expect(get.mock.calls.some((call) => (call as unknown[])[0] === "/v1/jobs/{jobId}/briefs")).toBe(false);
  });
});

describe("a job's Client links tab", () => {
  it("goes last, with the number of links, for those who may share; there is no AI assistant tab (Bola does it, 1.268.0)", async () => {
    mockApi();
    renderWithClient(<JobDetail id={JOB} permissions={[...BASE, "shortlists:share"]} />);
    await waitFor(() => { expect(tabNames().at(-1)).toBe("Client links 1"); });
    expect(tabNames()).not.toContain("AI assistant");
    expect(screen.queryByRole("region", { name: "Client links" }), "in its tab, not above the tabs").toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Client links 1" }));
    const panel = await screen.findByRole("region", { name: "Client links" });
    expect(await within(panel).findByRole("article", { name: "Link of 12 Dec 2026" })).toBeTruthy();
  });

  it("is not there without permission to share", async () => {
    const get = mockApi();
    renderWithClient(<JobDetail id={JOB} permissions={BASE} />);
    expect(await screen.findByRole("tab", { name: "Job ads" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: /Client links/ })).toBeNull();
    expect(get.mock.calls.some((call) => (call as unknown[])[0] === "/v1/jobs/{jobId}/client-shortlists"), "nor asked for").toBe(false);
  });

  it("gives way to Activity named in the address (a note's mention or reminder in the bell), whatever tab was last open there", async () => {
    mockApi();
    renderWithClient(<JobDetail id={JOB} permissions={[...BASE, "shortlists:share"]} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Client links 1" }));
    cleanup();
    window.location.hash = `#/jobs/${JOB}?tab=activity&note=note_01jbz6w0m0k8q9x2r3s4t5v6w7`;
    renderWithClient(<JobDetail id={JOB} permissions={[...BASE, "shortlists:share"]} />);
    await screen.findByRole("tab", { name: "Client links 1" });
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Notes & activity");
  });

  it("opens from a client's answer in the bell", async () => {
    window.location.hash = `#/jobs/${JOB}?tab=links`;
    mockApi();
    renderWithClient(<JobDetail id={JOB} permissions={[...BASE, "shortlists:share"]} />);
    expect(await screen.findByRole("region", { name: "Client links" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Client links 1" }).getAttribute("aria-selected")).toBe("true");
  });

  it("opens with a link started for the candidates chosen on the pipeline, scrolled to its tab row", async () => {
    mockApi();
    const scrolled = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    renderWithClient(<JobDetail id={JOB} permissions={[...BASE, "shortlists:share"]} />);
    const card = (await screen.findByRole("link", { name: "Farid Hassan" })).closest<HTMLElement>(".board-line");
    if (!card) throw new Error("no card");
    fireEvent.click(card);
    fireEvent.click(screen.getByRole("button", { name: "Client link for 1" }));
    expect(screen.getByRole("tab", { name: "Client links 1" }).getAttribute("aria-selected")).toBe("true");
    const form = await screen.findByRole("region", { name: "New client link" });
    expect(within(form).getByRole("heading", { name: "Client link for 1 candidate" })).toBeTruthy();
    expect(within(form).getByText("Farid Hassan")).toBeTruthy();
    await waitFor(() => { expect(scrolled).toHaveBeenCalledWith({ top: expect.any(Number) as number, behavior: "smooth" }); });
    // Kept when another tab is opened and back.
    fireEvent.click(screen.getByRole("tab", { name: "Job details" }));
    fireEvent.click(screen.getByRole("tab", { name: "Client links 1" }));
    expect(screen.getByRole("region", { name: "New client link" })).toBeTruthy();
  });
});

describe("a job's grip for Bola (1.225.0)", () => {
  it("sits beside the title, carrying the job to drag onto Bola, only for those who may use it", async () => {
    mockApi();
    renderWithClient(<JobDetail id={JOB} permissions={BASE} />);
    const title = await screen.findByRole("heading", { name: "Finance Manager" });
    const set = new Map<string, string>();
    fireEvent.dragStart(within(title).getByTitle("Drag onto Bola to ask about this job"),
      { dataTransfer: { setData: (t: string, v: string) => { set.set(t, v); }, effectAllowed: "all" } });
    expect(JSON.parse(set.get("application/x-hyplug-record") ?? "")).toEqual({ kind: "job", id: JOB, label: "Finance Manager" });
    expect(set.get("text/uri-list")).toMatch(new RegExp(`#/jobs/${JOB}$`));
    cleanup();
    mockApi();
    renderWithClient(<JobDetail id={JOB} permissions={["jobs:read", "pipeline:read"]} />);
    await screen.findByRole("heading", { name: "Finance Manager" });
    expect(screen.queryByTitle(/Drag onto Bola/)).toBeNull();
  });
});
