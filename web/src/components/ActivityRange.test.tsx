import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { ActivityProgress } from "./ActivityProgress";
import { rangeQuery, stepRange, validRange } from "./ActivityRange";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const row = (userId: string, userName: string, calls: number): Schemas["ActivityRow"] => ({
  userId, userName, target: { calls: 20, cvsSent: null, interviews: null, placements: null },
  done: { calls, clientCalls: 0, clientMeetings: 0, internalInterviews: 0, cvsSent: 0, interviews: 0, placements: 0, categories: {} },
});
const report = (over: Partial<Schemas["ActivityReport"]> = {}): Schemas["ActivityReport"] => ({
  period: "week", from: "2026-11-16", to: "2026-11-22", team: true, shared: [], rows: [row("usr_a", "Aina", 12), row("usr_w", "Wei", 3)], ...over,
});
const lastQuery = (get: { mock: { calls: unknown[][] } }) =>
  (get.mock.calls.filter((c) => c[0] === "/v1/reports/activity").at(-1)?.[1] as { params: { query: unknown } }).params.query;

describe("the activity panel's days (1.176.0)", () => {
  it("steps a week by seven days and a month by the calendar's", () => {
    expect(stepRange({ period: "week", day: "2026-12-11" }, -1)).toEqual({ period: "week", day: "2026-12-04" });
    expect(stepRange({ period: "week", day: "2026-12-30" }, 1)).toEqual({ period: "week", day: "2027-01-06" });
    expect(stepRange({ period: "month", day: "2027-01-31" }, 1), "never March").toEqual({ period: "month", day: "2027-02-01" });
    expect(stepRange({ period: "month", day: "2026-01-15" }, -1)).toEqual({ period: "month", day: "2025-12-01" });
    expect(stepRange({ period: "week" }, -1, "2026-11-16"), "this week: from the one shown").toEqual({ period: "week", day: "2026-11-09" });
    expect(rangeQuery({ period: "month" }), "this month: the server's today").toEqual({ period: "month" });
    expect(rangeQuery({ period: "custom", from: "2026-11-01", to: "2026-11-20" })).toEqual({ from: "2026-11-01", to: "2026-11-20" });
    expect(validRange("2026-11-20", "2026-11-01"), "backwards").toBe(false);
    expect(validRange("2026-01-01", "2026-12-31")).toBe(true);
    expect(validRange("2025-01-01", "2026-01-02"), "over a year").toBe(false);
  });

  it("goes back and forward a week with ‹ and ›, and back to this week (the server's, in the company's time zone)", async () => {
    const get = vi.spyOn(api, "GET").mockImplementation(((_: string, init: { params: { query: { day?: string } } }) =>
      Promise.resolve(ok(init.params.query.day ? report({ from: "2020-01-06", to: "2020-01-12" }) : report()))) as never);
    renderWithClient(<ActivityProgress onlyUser="usr_a" title="Your activity" />);
    const panel = await screen.findByRole("region", { name: "Your activity" });
    expect(lastQuery(get), "no day: the server's today").toEqual({ period: "week" });
    await within(panel).findByText("16 Nov 2026 to 22 Nov 2026");
    fireEvent.click(within(panel).getByRole("button", { name: "The week before" }));
    await waitFor(() => { expect(lastQuery(get)).toEqual({ period: "week", day: "2026-11-09" }); }); // from the week shown
    fireEvent.click(within(panel).getByRole("button", { name: "The week before" }));
    await waitFor(() => { expect(lastQuery(get)).toEqual({ period: "week", day: "2026-11-02" }); });
    fireEvent.click(within(panel).getByRole("button", { name: "The week after" }));
    await waitFor(() => { expect(lastQuery(get)).toEqual({ period: "week", day: "2026-11-09" }); });
    fireEvent.click(await within(panel).findByRole("button", { name: "This week" }));
    await waitFor(() => { expect(lastQuery(get)).toEqual({ period: "week" }); });
  });

  it("counts days of your own, without targets", async () => {
    const get = vi.spyOn(api, "GET").mockImplementation(((_: string, init: { params: { query: { from?: string } } }) =>
      Promise.resolve(ok(init.params.query.from
        ? report({ period: "custom", from: init.params.query.from, to: "2026-11-20", rows: [{ ...row("usr_a", "Aina", 30), target: null }] })
        : report()))) as never);
    renderWithClient(<ActivityProgress onlyUser="usr_a" title="Your activity" />);
    const panel = await screen.findByRole("region", { name: "Your activity" });
    await within(panel).findByText("of 20");
    fireEvent.click(within(panel).getByRole("button", { name: "Custom" }));
    await waitFor(() => { expect(lastQuery(get)).toEqual({ from: "2026-11-16", to: "2026-11-22" }); }); // the days on screen
    fireEvent.change(within(panel).getByLabelText("From"), { target: { value: "2026-11-01" } });
    fireEvent.change(within(panel).getByLabelText("To"), { target: { value: "2026-11-20" } });
    await waitFor(() => { expect(lastQuery(get)).toEqual({ from: "2026-11-01", to: "2026-11-20" }); });
    expect(await within(panel).findByText("30")).toBeTruthy();
    expect(within(panel).getAllByText("No target").length).toBeGreaterThan(0);
    fireEvent.change(within(panel).getByLabelText("From"), { target: { value: "2026-12-01" } });
    expect(within(panel).getByRole("alert").textContent).toMatch(/start before the end/);
    expect(lastQuery(get), "not asked for").toEqual({ from: "2026-11-01", to: "2026-11-20" });
  });

  it("chooses whose activity in the panel: one person, several, or the whole team", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(report()));
    const onChange = vi.fn();
    const everyone = [{ id: "usr_a", name: "Aina" }, { id: "usr_w", name: "Wei" }];
    renderWithClient(<ActivityProgress people={["usr_a"]} title="Your activity" chooser={{ everyone, meId: "usr_a", onChange }} />);
    const panel = await screen.findByRole("region", { name: "Your activity" });
    fireEvent.click(within(panel).getByRole("button", { name: /Showing Me/ }));
    fireEvent.click(within(panel).getByRole("checkbox", { name: /Wei/ }));
    expect(onChange).toHaveBeenLastCalledWith(["usr_a", "usr_w"]);
  });
});
