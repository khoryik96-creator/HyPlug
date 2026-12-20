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

/** The job page's requests: the job, its pipeline (Farid), one client link, the AI assistant off. */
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

describe("a job's Client links tab", () => {
  it("sits beside the AI assistant, with the number of links, for those who may share", async () => {
    mockApi();
    renderWithClient(<JobDetail id={JOB} permissions={[...BASE, "shortlists:share"]} />);
    await waitFor(() => { expect(tabNames().slice(-2)).toEqual(["Client links 1", "AI assistant"]); });
    expect(screen.queryByRole("region", { name: "Client links" }), "in its tab, not above the tabs").toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Client links 1" }));
    const panel = await screen.findByRole("region", { name: "Client links" });
    expect(await within(panel).findByRole("article", { name: "Link of 12 Dec 2026" })).toBeTruthy();
  });

  it("goes last when the AI assistant is not shown", async () => {
    mockApi();
    renderWithClient(<JobDetail id={JOB} permissions={["jobs:read", "shortlists:share"]} />);
    await waitFor(() => { expect(tabNames().at(-1)).toBe("Client links 1"); });
  });

  it("is not there without permission to share", async () => {
    const get = mockApi();
    renderWithClient(<JobDetail id={JOB} permissions={BASE} />);
    expect(await screen.findByRole("tab", { name: "AI assistant" })).toBeTruthy();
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
