import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { shortWhen } from "./ActivityItems";
import { ActivityProgress } from "./ActivityProgress";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const counts = { calls: 3, cvsSent: 2, interviews: 0, placements: 0, categories: {} };
const report: Schemas["ActivityReport"] = {
  period: "week", from: "2026-11-30", to: "2026-12-06", team: false,
  rows: [{ userId: "usr_a", userName: "Aina", done: counts, target: null }],
};
const record = (type: Schemas["ActivityRecord"]["type"], id: string, name: string, detail: string | null = null): Schemas["ActivityRecord"] => ({ type, id, name, detail });
const item = (over: Partial<Schemas["ActivityItem"]>): Schemas["ActivityItem"] => ({
  at: "2026-11-30T03:32:00Z", dayOnly: false, kind: null, by: { id: "usr_a", name: "Aina Zulkifli" },
  subject: null, job: null, interviewAt: null, startDate: null, ...over,
});
const lists: { [activity: string]: Schemas["ActivityItems"] } = {
  calls: { period: "week", from: "2026-11-30", to: "2026-12-06", activity: "calls", total: 3, items: [
    item({ kind: "screening", dayOnly: true, at: "2026-11-30T00:00:00Z", subject: record("candidate", "cand_1", "Daniel Tan", "Data Engineer") }),
    item({ kind: "call", subject: record("contact", "cont_1", "Aisyah Rahman", "Cerah Teknologi") }),
    item({ kind: "reference", subject: null }),
  ] },
  cvsSent: { period: "week", from: "2026-11-30", to: "2026-12-06", activity: "cvsSent", total: 250, items: [
    item({ kind: "both", subject: record("candidate", "cand_1", "Daniel Tan"), job: record("job", "job_1", "Lead Data Engineer", "Cerah Teknologi") }),
    item({ kind: "emailed", subject: record("candidate", "cand_2", "Priya Ramasamy") }),
  ] },
};

function mockApi() {
  return vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { activity?: string } } }) => {
    if (path === "/v1/reports/activity") return Promise.resolve(ok(report));
    if (path === "/v1/reports/activity/items") return Promise.resolve(ok(lists[init?.params?.query?.activity ?? ""]));
    return Promise.resolve(ok({ version: "0", items: [] }));
  }) as never);
}

describe("the list behind an activity number", () => {
  it("opens under the number clicked, naming whoever was called, and closes again", async () => {
    const get = mockApi();
    renderWithClient(<ActivityProgress onlyUser="usr_a" title="Your activity" />);
    const panel = await screen.findByRole("region", { name: "Your activity" });
    const calls = await within(panel).findByRole("button", { name: /^Calls/ });
    expect(calls.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(calls);
    const list = await screen.findByRole("region", { name: "Calls list" });
    expect(calls.getAttribute("aria-expanded")).toBe("true");
    await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/reports/activity/items", { params: { query: { period: "week", activity: "calls", userId: "usr_a" } } }); });
    expect((await within(list).findByRole("link", { name: "Daniel Tan" })).getAttribute("href")).toBe("#/candidates/cand_1");
    expect([...list.querySelectorAll("th")].map((th) => th.textContent)).toEqual(["Called", "When", "Kind", "Who"]);
    expect(within(list).getByRole("link", { name: "Aisyah Rahman" }).getAttribute("href")).toBe("#/contacts/cont_1");
    expect(within(list).getByText("Cerah Teknologi")).toBeTruthy();
    expect(within(list).getByText("☎ Screening")).toBeTruthy();
    expect(within(list).getByText("Not visible to you"), "someone the user may not see is not named").toBeTruthy();
    fireEvent.click(calls);
    expect(screen.queryByRole("region", { name: "Calls list" })).toBeNull();
  });

  it("shows CVs sent with the job and how, and says when only the newest are listed", async () => {
    mockApi();
    renderWithClient(<ActivityProgress onlyUser="usr_a" title="Your activity" />);
    fireEvent.click(await screen.findByRole("button", { name: /^CVs sent/ }));
    const list = await screen.findByRole("region", { name: "CVs sent list" });
    expect((await within(list).findByRole("link", { name: "Lead Data Engineer" })).getAttribute("href")).toBe("#/jobs/job_1");
    expect([...list.querySelectorAll("th")].map((th) => th.textContent)).toEqual(["Candidate", "Job", "Sent", "How", "Who"]);
    expect(within(list).getByText("→ Submitted · ✉ Emailed")).toBeTruthy();
    expect(within(list).getByText("—"), "emailed with no job").toBeTruthy();
    expect(within(list).getByText("The newest 2 of 250.")).toBeTruthy();
  });

  it("lists the whole team's when it shows the whole team", async () => {
    const get = mockApi();
    renderWithClient(<ActivityProgress people="team" title="Activity: Whole team" />);
    fireEvent.click(await screen.findByRole("button", { name: /^Calls/ }));
    await screen.findByRole("region", { name: "Calls list" });
    expect(get).toHaveBeenCalledWith("/v1/reports/activity/items", { params: { query: { period: "week", activity: "calls" } } });
  });

  it("shows a day as that date wherever the viewer is, and a time in theirs", () => {
    expect(shortWhen("2020-03-04T00:00:00Z", true)).toBe("Wed 4 Mar");
    expect(shortWhen("2020-03-04T09:05:00Z")).toMatch(/^Wed 4 Mar \d\d:05$/);
  });
});
