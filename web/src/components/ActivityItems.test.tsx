import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { PerformanceItems, shortWhen } from "./ActivityItems";
import { ActivityProgress } from "./ActivityProgress";
import { todayHere } from "./ActivityRange";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const counts = { calls: 3, clientCalls: 0, clientMeetings: 0, internalInterviews: 0, cvsSent: 2, interviews: 0, placements: 0, categories: {} };
const report: Schemas["ActivityReport"] = {
  period: "week", from: "2026-11-30", to: "2026-12-06", team: false, shared: [],
  rows: [{ userId: "usr_a", userName: "Aina", done: counts, target: null }],
};
const record = (type: Schemas["ActivityRecord"]["type"], id: string, name: string, detail: string | null = null): Schemas["ActivityRecord"] => ({ type, id, name, detail });
const item = (over: Partial<Schemas["ActivityItem"]>): Schemas["ActivityItem"] => ({
  at: "2026-11-30T03:32:00Z", dayOnly: false, kind: null, by: { id: "usr_a", name: "Aina Zulkifli" },
  subject: null, job: null, interviewAt: null, startDate: null, fee: null, with: [], ...over,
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
    const calls = await within(panel).findByRole("button", { name: /^Candidate calls/ });
    expect(calls.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(calls);
    const list = await screen.findByRole("region", { name: "Candidate calls list" });
    expect(calls.getAttribute("aria-expanded")).toBe("true");
    await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/reports/activity/items", { params: { query: { period: "week", day: todayHere(), activity: "calls", userId: "usr_a" } } }); });
    expect((await within(list).findByRole("link", { name: "Daniel Tan" })).getAttribute("href")).toBe("#/candidates/cand_1");
    expect([...list.querySelectorAll("th")].map((th) => th.textContent)).toEqual(["Called", "When", "Kind", "Who"]);
    expect(within(list).getByRole("link", { name: "Aisyah Rahman" }).getAttribute("href")).toBe("#/contacts/cont_1");
    expect(within(list).getByText("Cerah Teknologi")).toBeTruthy();
    expect(within(list).getByText("☎ Screening")).toBeTruthy();
    expect(within(list).getByText("Not visible to you"), "someone the user may not see is not named").toBeTruthy();
    fireEvent.click(calls);
    expect(screen.queryByRole("region", { name: "Candidate calls list" })).toBeNull();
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
    fireEvent.click(await screen.findByRole("button", { name: /^Candidate calls/ }));
    await screen.findByRole("region", { name: "Candidate calls list" });
    expect(get).toHaveBeenCalledWith("/v1/reports/activity/items", { params: { query: { period: "week", day: todayHere(), activity: "calls" } } });
  });

  it("opens a person's number in the Reports table, and only theirs", async () => {
    const two: Schemas["ActivityReport"] = { ...report, team: true, rows: [...report.rows,
      { userId: "usr_w", userName: "Wei", done: { ...counts, clientCalls: 4 }, target: null }] };
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { activity?: string } } }) => {
      if (path === "/v1/reports/activity") return Promise.resolve(ok(two));
      if (path === "/v1/reports/activity/items") {
        return Promise.resolve(ok({ ...lists.calls, activity: init?.params?.query?.activity ?? "", total: 1,
          items: [item({ kind: "bd_call", subject: record("contact", "cont_1", "Aisyah Rahman", "Cerah Teknologi") })] }));
      }
      return Promise.resolve(ok({ version: "0", items: [] }));
    }) as never);
    renderWithClient(<ActivityProgress />);
    const wei = await screen.findByRole("row", { name: /Wei/ });
    const number = within(wei).getByRole("button", { name: "4" });
    expect(number.getAttribute("title")).toBe("See Wei's client calls");
    fireEvent.click(number);
    const list = await screen.findByRole("region", { name: "Wei: Client calls list" });
    expect(number.getAttribute("aria-expanded")).toBe("true");
    await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/reports/activity/items", { params: { query: { period: "week", day: todayHere(), activity: "clientCalls", userId: "usr_w" } } }); });
    expect(await within(list).findByText("☎ Business development")).toBeTruthy();
    fireEvent.click(number);
    expect(screen.queryByRole("region", { name: "Wei: Client calls list" })).toBeNull();
  });

  it("lists internal interviews by the candidate interviewed", async () => {
    const one = { ...report, rows: [{ ...report.rows[0], done: { ...counts, internalInterviews: 1 } } as Schemas["ActivityRow"]] };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/reports/activity" ? one
      : path === "/v1/reports/activity/items" ? { ...lists.calls, activity: "internalInterviews", total: 1,
        items: [item({ kind: "internal_interview", subject: record("candidate", "cand_1", "Daniel Tan", "Data Engineer") })] }
      : { version: "0", items: [] }))) as never);
    renderWithClient(<ActivityProgress onlyUser="usr_a" title="Your activity" />);
    fireEvent.click(await screen.findByRole("button", { name: /^Internal interviews/ }));
    const list = await screen.findByRole("region", { name: "Internal interviews list" });
    expect((await within(list).findByRole("link", { name: "Daniel Tan" })).getAttribute("href")).toBe("#/candidates/cand_1");
    expect([...list.querySelectorAll("th")].map((th) => th.textContent)).toEqual(["Interviewed", "When", "Who"]);
  });

  it("says who else joined a client meeting credited to you (1.155.0)", async () => {
    const one = { ...report, rows: [{ ...report.rows[0], done: { ...counts, clientMeetings: 1 } } as Schemas["ActivityRow"]] };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/reports/activity" ? one
      : path === "/v1/reports/activity/items" ? { ...lists.calls, activity: "clientMeetings", total: 1,
        items: [item({ kind: "client_meeting", subject: record("contact", "cont_1", "Aisyah Rahman", "Maju Foods"),
          with: [{ id: "usr_b", name: "Ben Lee" }, { id: "usr_c", name: "Chong Wei Ming" }] })] }
      : { version: "0", items: [] }))) as never);
    renderWithClient(<ActivityProgress onlyUser="usr_a" title="Your activity" />);
    fireEvent.click(await screen.findByRole("button", { name: /^Client meetings/ }));
    const list = await screen.findByRole("region", { name: "Client meetings list" });
    expect((await within(list).findByText("with Ben Lee, Chong Wei Ming")).className).toBe("sub");
  });

  it("lists the placements behind a performance number with their fees, and says when no one is credited", async () => {
    const get = vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok({
      from: "2026-11-30", to: "2026-12-04", users: [], metric: "placements", total: 2, items: [
        item({ subject: record("candidate", "cand_1", "Daniel Tan"), startDate: "2026-12-01", fee: { currency: "MYR", amount: "15000.00" } }),
        item({ subject: record("candidate", "cand_2", "Priya Ramasamy"), startDate: "2026-12-02", by: null }),
      ] }))) as never);
    renderWithClient(<PerformanceItems id="l" label="Total: Placements list" metric="placements" from="2026-11-30" to="2026-12-04" users={[]} />);
    const list = await screen.findByRole("region", { name: "Total: Placements list" });
    await within(list).findByRole("link", { name: "Daniel Tan" });
    expect(get).toHaveBeenCalledWith("/v1/reports/performance/items", { params: { query: { metric: "placements", from: "2026-11-30", to: "2026-12-04", user: undefined } } });
    expect([...list.querySelectorAll("th")].map((th) => th.textContent)).toEqual(["Candidate", "Job", "Starts", "Fee", "Recorded", "Who"]);
    expect(within(list).getByText("MYR 15,000.00")).toBeTruthy();
    expect(within(list).getByText("–"), "no fee recorded").toBeTruthy();
    expect(within(list).getByText("No one credited")).toBeTruthy();
  });

  it("leaves the fee column out when no fee is shown, and asks for the chosen people's", async () => {
    const get = vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok({
      from: "2026-11-30", to: "2026-12-04", users: ["usr_a"], metric: "placements", total: 1,
      items: [item({ subject: record("candidate", "cand_1", "Daniel Tan"), startDate: "2026-12-01" })] }))) as never);
    renderWithClient(<PerformanceItems id="l" label="Placements list" metric="placements" from="2026-11-30" to="2026-12-04" users={["usr_a"]} />);
    const list = await screen.findByRole("region", { name: "Placements list" });
    await within(list).findByRole("link", { name: "Daniel Tan" });
    expect(get).toHaveBeenCalledWith("/v1/reports/performance/items", { params: { query: { metric: "placements", from: "2026-11-30", to: "2026-12-04", user: ["usr_a"] } } });
    expect([...list.querySelectorAll("th")].map((th) => th.textContent)).toEqual(["Candidate", "Job", "Starts", "Recorded", "Who"]);
  });

  it("shows a day as that date wherever the viewer is, and a time in theirs", () => {
    expect(shortWhen("2020-03-04T00:00:00Z", true)).toBe("Wed 4 Mar");
    expect(shortWhen("2020-03-04T09:05:00Z")).toMatch(/^Wed 4 Mar \d\d:05$/);
  });
});
