import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { periodLabel, PerformanceReport, rangeDates } from "./PerformanceReport";

const scrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  if (scrollIntoView) Object.defineProperty(Element.prototype, "scrollIntoView", scrollIntoView);
  else Reflect.deleteProperty(Element.prototype, "scrollIntoView"); // jsdom has none
});

const row = (from: string, to: string, over: Partial<Schemas["PerformanceRow"]> = {}): Schemas["PerformanceRow"] => ({
  from, to, calls: 0, clientCalls: 0, clientMeetings: 0, internalInterviews: 0, cvsSent: 0, categories: {}, placements: 0, fees: [], ...over,
});
const perf = (over: Partial<Schemas["Performance"]> = {}): Schemas["Performance"] => ({
  grain: "month", from: "2026-01-01", to: "2026-02-20", users: [], team: true, feesHidden: false,
  rows: [row("2026-01-01", "2026-01-31", { cvsSent: 4, categories: { interview: 2 } }),
    row("2026-02-01", "2026-02-20", { cvsSent: 6, categories: { interview: 1, interview_final: 1 }, placements: 1, fees: [{ currency: "MYR", amount: "15000.00" }] })],
  total: row("2026-01-01", "2026-02-20", { cvsSent: 10, categories: { interview: 3, interview_final: 1 }, placements: 1, fees: [{ currency: "MYR", amount: "15000.00" }] }),
  conversions: [{ from: "submitted", to: "interview", entered: 9, reached: 6, percent: 67 }, { from: "offer", to: "placed", entered: 0, reached: 0, percent: null }],
  daysToFirstCv: { average: 3.5, jobs: 4 }, daysToFill: { average: 41, jobs: 1 },
  ...over,
});
const categories = { version: "0", items: [
  { key: "submitted", label: "Submitted", kind: "submitted" }, { key: "interview", label: "1st Interview", kind: "interview" },
  { key: "interview_final", label: "Final Interview", kind: "interview" }, { key: "offer", label: "Offer", kind: "offer" },
  { key: "placed", label: "Placed", kind: "placed" },
] };
/** Answers the report with answer, or with later for every report asked for after the first. */
function serve(answer: Schemas["Performance"], later?: Promise<unknown>, cats = categories) {
  let reports = 0;
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => path === "/v1/reports/performance" && later && reports++ > 0 ? later : Promise.resolve(ok(path === "/v1/stage-categories" ? cats
    : path === "/v1/reports/performance" ? answer
      : path === "/v1/reports/performance/items" ? { from: "2026-01-01", to: "2026-01-31", users: [], metric: "cvsSent", total: 0, items: [] }
      : { period: "week", from: "2026-11-23", to: "2026-11-29", team: true, rows: [{ userId: "usr_a", userName: "Aina", done: { calls: 0, cvsSent: 0, interviews: 0, placements: 0, categories: {} }, target: null }] }))) as never);
}

describe("performance over time", () => {
  it("names periods and ranges", () => {
    expect(periodLabel("month", "2026-11-01")).toBe("Nov 2026");
    expect(periodLabel("quarter", "2026-10-01")).toBe("Q4 2026");
    expect(periodLabel("year", "2026-01-01")).toBe("2026");
    expect(periodLabel("week", "2026-11-23")).toBe("Week of 23 Nov 2026");
    expect(rangeDates("last_year", new Date("2026-11-27T00:00:00Z"))).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(rangeDates("last_12", new Date("2026-11-27T00:00:00Z"))).toEqual({ from: "2025-12-01", to: "" });
    expect(rangeDates("ytd", new Date("2026-11-27T00:00:00Z"))).toEqual({ from: "", to: "" });
  });

  it("works out ranges by the agency's calendar, not UTC's or the computer's", () => {
    // 1 January 2027, 01:00 in Kuala Lumpur, still 31 December 2026 in UTC and in New York.
    const newYear = new Date("2026-12-31T17:00:00Z");
    expect(rangeDates("last_year", newYear, "Asia/Kuala_Lumpur")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(rangeDates("last_12", newYear, "Asia/Kuala_Lumpur")).toEqual({ from: "2026-02-01", to: "" });
    expect(rangeDates("last_year", newYear, "America/New_York")).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(rangeDates("last_12", newYear, "UTC")).toEqual({ from: "2026-01-01", to: "" });
  });

  it("shows billings, CVs sent, each category and placements by period, the year to date, conversions and times", async () => {
    const get = serve(perf());
    renderWithClient(<PerformanceReport canChoose meId="usr_me" />);
    const panel = await screen.findByRole("region", { name: "Performance" });
    expect(await within(panel).findByRole("columnheader", { name: "1st Interview" })).toBeTruthy();
    expect(within(panel).queryByRole("columnheader", { name: "Submitted" }), "CVs sent counts those").toBeNull();
    const ytd = within(panel).getByRole("row", { name: /Year to date/ });
    expect(within(ytd).getByText("10")).toBeTruthy();
    expect(within(ytd).getByText("MYR 15,000.00")).toBeTruthy();
    expect(within(panel).getByRole("row", { name: /Jan 2026/ })).toBeTruthy();
    expect(within(panel).getByText("Submitted → 1st Interview").parentElement?.textContent).toContain("67%6 of 9");
    expect(within(panel).getByText("3.5 days")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Quarter" }));
    await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/reports/performance", { params: { query: { grain: "quarter", from: undefined, to: undefined, user: undefined } } }); });
    fireEvent.click(within(panel).getByRole("button", { name: /Showing Whole team/ }));
    fireEvent.click(await within(panel).findByRole("checkbox", { name: "Aina" }));
    await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/reports/performance", { params: { query: { grain: "quarter", from: undefined, to: undefined, user: ["usr_a"] } } }); });
  });

  it("shows calls with candidates and with clients, client meetings and internal interviews", async () => {
    serve(perf({ total: row("2026-01-01", "2026-02-20", { calls: 31, clientCalls: 17, clientMeetings: 8, internalInterviews: 5 }) }));
    renderWithClient(<PerformanceReport canChoose={false} />);
    const panel = await screen.findByRole("region", { name: "Performance" });
    const headers = [...(await within(panel).findAllByRole("columnheader"))].map((th) => th.textContent);
    expect(headers.slice(3, 8)).toEqual(["Candidate calls", "Client calls", "Client meetings", "Internal interviews", "CVs sent"]);
    const ytd = within(panel).getByRole("row", { name: /Year to date/ });
    for (const n of ["31", "17", "8", "5"]) expect(within(ytd).getByText(n)).toBeTruthy();
  });

  it("keeps a stage category named as one of its own columns apart (review of 1.146.0)", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    serve(perf({ total: row("2026-01-01", "2026-02-20", { clientMeetings: 8, categories: { meet: 3 } }) }), undefined,
      { version: "0", items: [...categories.items, { key: "meet", label: "Client meetings", kind: "interview" }] });
    renderWithClient(<PerformanceReport canChoose={false} />);
    const ytd = await screen.findByRole("row", { name: /Year to date/ });
    expect(within(ytd).getByText("8")).toBeTruthy();
    expect(within(ytd).getByText("3")).toBeTruthy();
    expect(error.mock.calls.filter((c) => String(c[0]).includes("same key")), "every column its own key").toEqual([]);
  });

  it("leaves billings out for a role that may not see fees", async () => {
    serve(perf({ feesHidden: true, total: row("2026-01-01", "2026-02-20"), rows: [] }));
    renderWithClient(<PerformanceReport canChoose={false} />);
    expect(await screen.findByText("Billings are not shown to your role.")).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "Billings" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Showing/ }), "no one else's numbers to choose").toBeNull();
  });

  describe("every number opens the list behind it", () => {
    const itemsCall = (query: object) => ["/v1/reports/performance/items", { params: { query } }];
    const table = async () => {
      const panel = await screen.findByRole("region", { name: "Performance" });
      return { panel, jan: await within(panel).findByRole("row", { name: /Jan 2026/ }), ytd: within(panel).getByRole("row", { name: /Year to date/ }) };
    };

    it("opens a period's number under the table, over that period's days, and closes it again", async () => {
      const get = serve(perf());
      renderWithClient(<PerformanceReport canChoose meId="usr_me" />);
      const { panel, jan } = await table();
      const cell = within(jan).getByRole("button", { name: "Jan 2026, CVs sent: 4" });
      expect(cell.getAttribute("aria-expanded")).toBe("false");
      expect(cell.title, "says which number it is").toBe("See the list: Jan 2026, CVs sent");
      fireEvent.click(cell);
      const list = await screen.findByRole("region", { name: "Jan 2026: CVs sent list" });
      expect(cell.getAttribute("aria-expanded")).toBe("true");
      expect(cell.getAttribute("aria-controls")).toBe(list.id);
      await waitFor(() => { expect(get).toHaveBeenCalledWith(...itemsCall({ metric: "cvsSent", from: "2026-01-01", to: "2026-01-31", user: undefined })); });
      const grid = within(panel).getByRole("table");
      expect(grid.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING, "right under the table").toBeTruthy();
      fireEvent.click(cell);
      expect(screen.queryByRole("region", { name: "Jan 2026: CVs sent list" })).toBeNull();

      fireEvent.click(cell);
      await screen.findByRole("region", { name: "Jan 2026: CVs sent list" });
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("region", { name: "Jan 2026: CVs sent list" })).toBeNull();
      expect(document.activeElement, "back to the number").toBe(cell);
      expect(within(jan).queryByRole("button", { name: "0" }), "a 0 has nothing behind it").toBeNull();
    });

    it("opens the total over the range the server worked out, each stage, and the billings' placements", async () => {
      const get = serve(perf({ total: row("2026-01-05", "2026-02-20", { cvsSent: 10, categories: { interview: 3 }, placements: 1, fees: [{ currency: "MYR", amount: "15000.00" }] }) }));
      renderWithClient(<PerformanceReport canChoose={false} />);
      const { panel, jan, ytd } = await table();
      fireEvent.click(within(ytd).getByRole("button", { name: "Year to date, CVs sent: 10" }));
      await screen.findByRole("region", { name: "Year to date: CVs sent list" });
      await waitFor(() => { expect(get).toHaveBeenCalledWith(...itemsCall({ metric: "cvsSent", from: "2026-01-01", to: "2026-02-20", user: undefined })); });
      fireEvent.click(within(jan).getByRole("button", { name: "Jan 2026, 1st Interview: 2" }));
      await screen.findByRole("region", { name: "Jan 2026: 1st Interview list" });
      expect(screen.queryByRole("region", { name: "Year to date: CVs sent list" }), "one list at a time").toBeNull();
      await waitFor(() => { expect(get).toHaveBeenCalledWith(...itemsCall({ metric: "category:interview", from: "2026-01-01", to: "2026-01-31", user: undefined })); });
      const feb = within(panel).getByRole("row", { name: /Feb 2026/ });
      fireEvent.click(within(feb).getByRole("button", { name: "Feb 2026, Billings: MYR 15,000.00" }));
      await screen.findByRole("region", { name: "Feb 2026: Billings list" });
      await waitFor(() => { expect(get).toHaveBeenCalledWith(...itemsCall({ metric: "placements", from: "2026-02-01", to: "2026-02-20", user: undefined })); });
      const placements = within(feb).getByRole("button", { name: "Feb 2026, Placements: 1" });
      expect(placements.getAttribute("aria-expanded"), "the billings and placements cells apart").toBe("false");
      expect(within(jan).getByText("–").tagName, "no billings: nothing to open").not.toBe("BUTTON");
    });

    it("opens the Placements and CVs sent cards under the cards, for the people shown, and closes when the report changes", async () => {
      const get = serve(perf({ users: ["usr_a"] }));
      renderWithClient(<PerformanceReport canChoose meId="usr_me" />);
      const { panel } = await table();
      const card = within(panel).getByRole("button", { name: /^Placements/ });
      expect(within(panel).getByText("3.5 days").closest("button"), "an average is not a list").toBeNull();
      fireEvent.click(card);
      const list = await screen.findByRole("region", { name: "Year to date: Placements list" });
      expect(list.compareDocumentPosition(within(panel).getByRole("table")) & Node.DOCUMENT_POSITION_FOLLOWING, "above the table").toBeTruthy();
      await waitFor(() => { expect(get).toHaveBeenCalledWith(...itemsCall({ metric: "placements", from: "2026-01-01", to: "2026-02-20", user: ["usr_a"] })); });
      fireEvent.click(within(panel).getByRole("button", { name: /^CVs sent/ }));
      await screen.findByRole("region", { name: "Year to date: CVs sent list" });
      fireEvent.click(within(panel).getByRole("button", { name: "Quarter" }));
      expect(screen.queryByRole("region", { name: /list$/ }), "another report: the list closes").toBeNull();
    });

    it("opens the Billings card's placements, apart from the Placements card (review of 1.146.0)", async () => {
      const get = serve(perf());
      renderWithClient(<PerformanceReport canChoose={false} />);
      const { panel } = await table();
      const billings = within(panel).getByRole("button", { name: /^Billings \(year to date\)MYR 15,000\.00/ });
      fireEvent.click(billings);
      await screen.findByRole("region", { name: "Year to date: Billings list" });
      expect(billings.getAttribute("aria-expanded")).toBe("true");
      expect(within(panel).getByRole("button", { name: /^Placements/ }).getAttribute("aria-expanded"), "only the card clicked").toBe("false");
      await waitFor(() => { expect(get).toHaveBeenCalledWith(...itemsCall({ metric: "placements", from: "2026-01-01", to: "2026-02-20", user: undefined })); });
    });

    it("brings the list into view under a long table (review of 1.146.0)", async () => {
      const scrolled: Element[] = [];
      Element.prototype.scrollIntoView = vi.fn(function (this: Element, arg?: boolean | ScrollIntoViewOptions) {
        expect(arg).toEqual({ block: "nearest" });
        scrolled.push(this);
      });
      serve(perf());
      renderWithClient(<PerformanceReport canChoose={false} />);
      const { jan } = await table();
      fireEvent.click(within(jan).getByRole("button", { name: "Jan 2026, CVs sent: 4" }));
      const list = await screen.findByRole("region", { name: "Jan 2026: CVs sent list" });
      expect(scrolled).toEqual([list]);
    });

    it("opens nothing from the older report shown while a new one loads (review of 1.146.0)", async () => {
      serve(perf(), new Promise(() => undefined)); // the monthly report, then a quarterly one that never comes
      renderWithClient(<PerformanceReport canChoose={false} />);
      const { panel, jan } = await table();
      fireEvent.click(within(panel).getByRole("button", { name: "Quarter" }));
      const stale = within(jan).getByRole("button", { name: "Jan 2026, CVs sent: 4" });
      await waitFor(() => { expect(stale.hasAttribute("disabled")).toBe(true); });
      fireEvent.click(stale);
      expect(screen.queryByRole("region", { name: /list$/ })).toBeNull();
    });

    it("leaves Escape pressed in a menu elsewhere on the page to that menu (review of 1.146.0)", async () => {
      serve(perf());
      renderWithClient(<><details className="menu" open><summary>More pages</summary><a href="#/jobs">Jobs</a></details><PerformanceReport canChoose={false} /></>);
      const { jan } = await table();
      fireEvent.click(within(jan).getByRole("button", { name: "Jan 2026, CVs sent: 4" }));
      await screen.findByRole("region", { name: "Jan 2026: CVs sent list" });
      const link = screen.getByRole("link", { name: "Jobs" });
      link.focus();
      fireEvent.keyDown(link, { key: "Escape" });
      expect(screen.getByRole("region", { name: "Jan 2026: CVs sent list" }), "the list stays open").toBeTruthy();
      expect(document.activeElement, "the focus stays in the menu").toBe(link);
    });

    it("has no billings to open for a role that may not see fees, and no card to open at 0", async () => {
      serve(perf({ feesHidden: true, total: row("2026-01-01", "2026-02-20", { cvsSent: 10 }) }));
      renderWithClient(<PerformanceReport canChoose={false} />);
      const { panel } = await table();
      expect(within(panel).queryByRole("button", { name: /MYR/ })).toBeNull();
      expect(within(panel).queryByRole("button", { name: /^Placements/ }), "no placements: nothing behind the card").toBeNull();
      expect(within(panel).getByRole("button", { name: /^CVs sent/ })).toBeTruthy();
    });
  });
});
