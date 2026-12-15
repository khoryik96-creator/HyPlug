import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { listOf, ROWS } from "../components/today/todayFixtures";
import { ok, renderWithClient, testFieldSettings } from "../test-utils";
import { Dashboard } from "./Dashboard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear(); // a choice of whose numbers stays with its test
});

const summary = { openJobs: 0, stageCounts: { applied: 0, screening: 0, submitted: 0, interview: 0, offer: 0, placed: 0 }, placedLast30Days: 0, movedLast7Days: 0, jobs: [], stuck: [] };

describe("dashboard", () => {
  it("has the one Today list in place of the five blocks it replaced, and keeps Open jobs (1.191.0)", async () => {
    const blocks = (saved: unknown) => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/pipeline/summary" ? summary
      : path === "/v1/today" ? listOf(ROWS) : path === "/v1/me/preferences" ? { dashboardBlocks: saved } : path === "/v1/settings/fields" ? testFieldSettings() : { items: [] }))) as never);
    const perms = ["pipeline:read", "today:read", "offers:approve", "offers:read", "automations.tasks:read", "leads:read", "interviews:read", "intake:create"] as const;
    const order = () => [...document.querySelectorAll(".dash-block > :not(.drag-handle)")].map((el) => el.getAttribute("aria-label") ?? el.className);
    const get = blocks(null);
    renderWithClient(<Dashboard permissions={[...perms]} />);
    expect(await screen.findByRole("heading", { name: "Today 9" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Open jobs" }), "the open jobs table stays").toBeTruthy();
    for (const gone of ["Needs you today", "Your tasks", "Offers to approve", "Lead follow-ups", "My upcoming interviews"]) {
      expect(screen.queryByRole("region", { name: gone }), gone).toBeNull();
    }
    expect(get.mock.calls.map((c) => c[0]), "nor read what they showed").not.toContain("/v1/tasks");
    expect(order(), "first, with no numbers above it").toEqual(["td-wrap", "CV import", "Open jobs"]);
    for (const gone of ["Open jobs", "In progress", "Moved this week", "Placed in 30 days"]) {
      expect(screen.queryByText(gone, { selector: ".kpi-label" }), `no ${gone} number (1.197.1)`).toBeNull();
    }
    cleanup();

    // Saved before 1.191.0 (as the server keeps it, still naming the blocks Today replaced): Today first, the rest as saved.
    blocks(["openJobs", "needsYou", "numbers", "tasks", "import"]);
    renderWithClient(<Dashboard permissions={[...perms]} />);
    await screen.findByRole("heading", { name: "Today 9" });
    await waitFor(() => { expect(order(), "the numbers it names are gone").toEqual(["td-wrap", "Open jobs", "CV import"]); });
  });

  it("imports profiles (with the permission), loads past imports only when asked, and has no recent moves", async () => {
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/pipeline/summary" ? summary : path === "/v1/settings/fields" ? testFieldSettings() : { items: [] }))) as never);
    renderWithClient(<Dashboard permissions={["intake:create", "pipeline:read"]} />);
    expect(await screen.findByRole("region", { name: "CV import" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Recent moves" })).toBeNull();
    expect(get).not.toHaveBeenCalledWith("/v1/cv-imports");
    fireEvent.click(screen.getByRole("button", { name: "Show recent imports" }));
    expect(await screen.findByText("No imports yet.")).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/v1/cv-imports");
    fireEvent.click(screen.getByRole("button", { name: "Hide recent imports" }));
    expect(screen.queryByText("No imports yet.")).toBeNull();
    cleanup();

    renderWithClient(<Dashboard permissions={["pipeline:read"]} />);
    await screen.findByRole("region", { name: "Open jobs" });
    expect(screen.queryByRole("region", { name: "CV import" })).toBeNull();
  });

  it("has no search boxes of its own: the top bar's search finds everything (1.129.0)", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/pipeline/summary" ? summary : path === "/v1/settings/fields" ? testFieldSettings() : { items: [] }))) as never);
    renderWithClient(<Dashboard permissions={["pipeline:read", "candidates:read", "jobs:read", "companies:read", "contacts:read"]} />);
    await screen.findByRole("region", { name: "Open jobs" });
    expect(screen.queryByRole("region", { name: "Search" })).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("opens a job at its stage from a number in the open jobs", async () => {
    const job = { jobId: "jo_01jbz6w0m0k8q9x2r3s4t5v6w7", title: "Finance Manager", companyName: "Maju", status: "open",
      stageCounts: { applied: 0, screening: 3, submitted: 1, interview: 0, offer: 0, placed: 0 } };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/pipeline/summary"
      ? { ...summary, openJobs: 1, jobs: [job] } : path === "/v1/settings/fields" ? testFieldSettings() : { items: [] }))) as never);
    renderWithClient(<Dashboard permissions={["pipeline:read"]} />);
    const three = await screen.findByRole("link", { name: "3 in Screening for Finance Manager" });
    expect(three.getAttribute("href")).toBe("#/jobs/jo_01jbz6w0m0k8q9x2r3s4t5v6w7?stage=screening");
    expect(screen.getByRole("link", { name: "1 in Submitted for Finance Manager" }).getAttribute("href")).toBe("#/jobs/jo_01jbz6w0m0k8q9x2r3s4t5v6w7?stage=submitted");
    const company = screen.getByText("Maju");
    expect(company.className, "the company sits on its own line under the job title").toContain("job-company");
    expect(company.previousElementSibling?.textContent).toBe("Finance Manager");
  });

  it("lets owners and admins choose whose numbers: someone, several people, or the whole team", async () => {
    const done = { calls: 1, cvsSent: 2, interviews: 0, placements: 0, categories: {} };
    const activity = { period: "week", from: "2026-11-23", to: "2026-11-29", team: true, rows: [
      { userId: "usr_me", userName: "Demo owner", done, target: null },
      { userId: "usr_aina", userName: "Aina", done: { ...done, calls: 5 }, target: { calls: 10, cvsSent: null, interviews: null, placements: null } },
      { userId: "usr_wei", userName: "Wei", done: { ...done, calls: 3 }, target: { calls: 10, cvsSent: null, interviews: null, placements: null } },
    ] };
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/pipeline/summary" ? summary
      : path === "/v1/reports/activity" ? activity : path === "/v1/settings/fields" ? testFieldSettings() : { items: [] }))) as never);
    renderWithClient(<Dashboard permissions={["pipeline:read", "reports:read", "reports.team:read"]} meId="usr_me" />);
    const [picker] = await screen.findAllByRole("button", { name: /Showing Whole team/ });
    if (!picker) throw new Error("no picker");
    expect(await screen.findByRole("region", { name: "Activity: Whole team" }), "the whole team's until they choose").toBeTruthy();
    expect(get).toHaveBeenCalledWith("/v1/pipeline/summary", { params: { query: {} } });

    fireEvent.click(picker);
    fireEvent.click(screen.getByRole("checkbox", { name: "Demo owner (me)" }));
    expect(screen.getAllByRole("button", { name: /Showing Me/ })[0]).toBeTruthy();
    expect(await screen.findByRole("region", { name: "Your activity" })).toBeTruthy();
    await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/pipeline/summary", { params: { query: { owner: ["usr_me"] } } }); });
    fireEvent.click(screen.getByRole("checkbox", { name: "Demo owner (me)" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Aina" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Wei" }));
    expect(screen.getAllByRole("button", { name: /Showing Aina, Wei/ })[0]).toBeTruthy();
    const both = await screen.findByRole("region", { name: "Activity: Aina, Wei" });
    expect(within(both).getByRole("button", { name: /Showing Aina, Wei/ }), "the panel shows the same choice and changes it too (1.176.0)").toBeTruthy();
    expect(await within(both).findByRole("row", { name: /Together/ })).toBeTruthy();
    expect(within(both).getByText("8 of 20"), "their calls and targets added up").toBeTruthy();
    expect(get).toHaveBeenCalledWith("/v1/pipeline/summary", { params: { query: { owner: ["usr_aina", "usr_wei"] } } });
    expect(screen.getByRole("heading", { name: "Open jobs: Aina, Wei" })).toBeTruthy();
    // The Open jobs panel has the same choice beside its heading, and changes it too (1.197.3).
    const jobsPanel = screen.getByRole("region", { name: "Open jobs" });
    const jobsPicker = within(jobsPanel).getByRole("button", { name: /Showing Aina, Wei/ });
    fireEvent.click(jobsPicker);
    fireEvent.click(within(jobsPanel).getByRole("checkbox", { name: "Wei" }));
    await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/pipeline/summary", { params: { query: { owner: ["usr_aina"] } } }); });
    expect(screen.getByRole("heading", { name: "Open jobs: Aina" })).toBeTruthy();
    fireEvent.click(within(jobsPanel).getByRole("checkbox", { name: "Wei" }));
    fireEvent.click(jobsPicker);
    await waitFor(() => { expect(get).toHaveBeenLastCalledWith("/v1/pipeline/summary", { params: { query: { owner: ["usr_aina", "usr_wei"] } } }); });

    fireEvent.click(screen.getByRole("checkbox", { name: "Whole team" }));
    const all = await screen.findByRole("region", { name: "Activity: Whole team" });
    expect(within(all).getByText("9"), "everyone's calls together").toBeTruthy();
    expect(get).toHaveBeenLastCalledWith("/v1/pipeline/summary", { params: { query: {} } });
    expect(JSON.parse(localStorage.getItem("hyplug.dashboard.people.usr_me") ?? "null"), "remembered, for this person").toBe("team");
  });

  it("takes over the choice 1.59.0 kept for the whole computer, once", async () => {
    localStorage.setItem("hyplug.dashboard.people", JSON.stringify("team"));
    const team = { period: "week", from: "2026-11-23", to: "2026-11-29", team: true, rows: [] };
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/pipeline/summary" ? summary
      : path === "/v1/reports/activity" ? team : path === "/v1/settings/fields" ? testFieldSettings() : { items: [] }))) as never);
    renderWithClient(<Dashboard permissions={["pipeline:read", "reports:read", "reports.team:read"]} meId="usr_me" />);
    expect((await screen.findAllByRole("button", { name: /Showing Whole team/ }))[0]).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/v1/pipeline/summary", { params: { query: {} } });
    expect(localStorage.getItem("hyplug.dashboard.people"), "the old one goes").toBeNull();
    expect(localStorage.getItem("hyplug.dashboard.people.usr_me")).toBe(JSON.stringify("team"));
  });

  it("keeps each person's choice to them, and drops people no longer in the team", async () => {
    localStorage.setItem("hyplug.dashboard.people.usr_other", JSON.stringify(["usr_me"])); // someone else on this computer
    const team = { period: "week", from: "2026-11-23", to: "2026-11-29", team: true, rows: [
      { userId: "usr_me", userName: "Demo owner", done: { calls: 0, cvsSent: 0, interviews: 0, placements: 0, categories: {} }, target: null }] };
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/pipeline/summary" ? summary
      : path === "/v1/reports/activity" ? team : path === "/v1/settings/fields" ? testFieldSettings() : { items: [] }))) as never);
    renderWithClient(<Dashboard permissions={["pipeline:read", "reports:read", "reports.team:read"]} meId="usr_me" />);
    expect((await screen.findAllByRole("button", { name: /Showing Whole team/ }))[0], "another person's choice is theirs").toBeTruthy();
    cleanup();
    localStorage.setItem("hyplug.dashboard.people.usr_me", JSON.stringify(["usr_gone", "usr_me"]));
    renderWithClient(<Dashboard permissions={["pipeline:read", "reports:read", "reports.team:read"]} meId="usr_me" />);
    await waitFor(() => { expect(screen.getAllByRole("button", { name: /Showing Me/ })[0]).toBeTruthy(); });
    await waitFor(() => { expect(get).toHaveBeenLastCalledWith("/v1/pipeline/summary", { params: { query: { owner: ["usr_me"] } } }); });
    cleanup();
    localStorage.setItem("hyplug.dashboard.people.usr_me", JSON.stringify(["usr_gone"]));
    renderWithClient(<Dashboard permissions={["pipeline:read", "reports:read", "reports.team:read"]} meId="usr_me" />);
    await waitFor(() => { expect(screen.getAllByRole("button", { name: /Showing Whole team/ })[0]).toBeTruthy(); });
    await waitFor(() => { expect(get).toHaveBeenLastCalledWith("/v1/pipeline/summary", { params: { query: {} } }); });
  });
});
