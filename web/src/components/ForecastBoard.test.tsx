import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, ok, renderWithClient } from "../test-utils";
import { boardCurrencies, ForecastBoard, stageCounts, typedAmount } from "./ForecastBoard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type Row = Schemas["ForecastBoardRow"];

/** What the API client resolves to for 204 No Content. */
function noContent(): never {
  return { data: undefined, error: undefined, response: new Response(null, { status: 204 }) } as never;
}
const row = (over: Partial<Row>): Row => ({
  applicationId: "appl_1", version: 3, candidateId: "cand_1", candidateName: "Dana Lim", jobId: "jo_1", jobTitle: "Finance Manager",
  companyName: "Northwind Trading Sdn Bhd", stage: "offer", stageLabel: "Offer", percent: 70, currency: "MYR", value: "14400.00",
  valueFrom: "terms", worked: "10080.00", forecast: "10080.00", typed: false, gap: null, ...over,
});

const board: Schemas["ForecastBoard"] = {
  month: "2026-12", months: ["2026-12", "2027-01"], moneyShown: true, mayType: true,
  recruiters: [{
    recruiterId: "usr_mei", recruiterName: "Mei Tan", totals: [{ currency: "MYR", expected: "30080.00", full: "38400.00" }],
    rows: [
      row({ applicationId: "appl_2", version: 5, candidateName: "Arif Rahman", stage: "placed", stageLabel: "Placed", percent: 100, value: "12000.00",
        valueFrom: "placement", worked: "12000.00", forecast: "12000.00" }),
      row({ forecast: "8000.00", typed: true }),
      row({ applicationId: "appl_3", candidateName: "Farah Aziz", stage: "interview", stageLabel: "Final Interview", percent: 30, currency: null,
        value: null, valueFrom: null, worked: null, forecast: null, gap: "no_salary_budget" }),
    ],
  }],
};

describe("forecast board", () => {
  it("shows each recruiter's candidates for the month, with their values and forecasts", async () => {
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok(board));
    renderWithClient(<ForecastBoard team />);
    const mei = await screen.findByRole("region", { name: "Mei Tan" });
    expect(within(mei).getByText("1 Placed · 1 Offer · 1 Final Interview")).toBeTruthy();
    expect(within(mei).getByText("MYR 30,080.00")).toBeTruthy();
    expect(within(mei).getByText(/Pipeline value MYR 38,400.00/)).toBeTruthy();
    expect(within(mei).getByRole("link", { name: "Dana Lim" }).getAttribute("href")).toBe("#/candidates/cand_1");
    expect(within(mei).getByText("typed")).toBeTruthy();
    expect(within(mei).getByText("worked out MYR 10,080.00")).toBeTruthy();
    expect(within(mei).getByText(/No value: the job has no monthly or yearly salary budget/)).toBeTruthy();
    expect(within(mei).getByText("recorded on the placement")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "January 2027" }));
    await waitFor(() => {
      expect(get).toHaveBeenLastCalledWith("/v1/reports/forecast/candidates", { params: { query: { month: "2027-01" } } });
    });
  });

  it("types over a forecast and sets it back", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(board));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(noContent());
    const del = vi.spyOn(api, "DELETE").mockResolvedValue(noContent());
    renderWithClient(<ForecastBoard team />);
    fireEvent.click(await screen.findByRole("button", { name: "Change Arif Rahman's forecast" }));
    const input = screen.getByRole("textbox", { name: "Arif Rahman's forecast" });
    fireEvent.change(input, { target: { value: "abc" } });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    fireEvent.change(input, { target: { value: "11,500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(put).toHaveBeenCalledWith("/v1/reports/forecast/candidates/{applicationId}",
        { params: { path: { applicationId: "appl_2" } }, body: { amount: "11500", currency: "MYR", version: 5 } });
    });

    // No value: typed in the board's currency unless another is chosen.
    fireEvent.click(screen.getByRole("button", { name: "Type a forecast for Farah Aziz" }));
    const currency = screen.getByRole<HTMLSelectElement>("combobox", { name: "Currency of Farah Aziz's forecast" });
    expect(currency.value).toBe("MYR");
    fireEvent.change(currency, { target: { value: "SGD" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Farah Aziz's forecast" }), { target: { value: "5000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(put).toHaveBeenLastCalledWith("/v1/reports/forecast/candidates/{applicationId}",
        { params: { path: { applicationId: "appl_3" } }, body: { amount: "5000", currency: "SGD", version: 3 } });
    });

    fireEvent.click(screen.getByRole("button", { name: "Reset Dana Lim's forecast to the worked-out one" }));
    await waitFor(() => {
      expect(del).toHaveBeenCalledWith("/v1/reports/forecast/candidates/{applicationId}", { params: { path: { applicationId: "appl_1" } } });
    });
  });

  it("says when the candidate was moved since the board was loaded, and reloads it", async () => {
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok(board));
    vi.spyOn(api, "PUT").mockResolvedValue(failure("FORECAST_STALE", "This candidate was moved since the forecast was loaded: reload it and type again.", undefined, 409));
    renderWithClient(<ForecastBoard team />);
    fireEvent.click(await screen.findByRole("button", { name: "Change Arif Rahman's forecast" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Arif Rahman's forecast" }), { target: { value: "11500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/was moved since the forecast was loaded/)).toBeTruthy();
    const calls = get.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => {
      expect(get.mock.calls.length).toBeGreaterThan(calls);
    });
    expect(screen.queryByRole("textbox", { name: "Arif Rahman's forecast" })).toBeNull();
  });

  it("shows no money to a role that may not see fees", async () => {
    const hidden = { ...board, moneyShown: false, mayType: false, recruiters: board.recruiters.map((r) => ({
      ...r, totals: [], rows: r.rows.map((x) => ({ ...x, currency: null, value: null, valueFrom: null, worked: null, forecast: null, typed: false, gap: null })),
    })) };
    vi.spyOn(api, "GET").mockResolvedValue(ok(hidden));
    renderWithClient(<ForecastBoard team={false} />);
    expect(await screen.findByText(/Values and forecasts are hidden/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Your candidates in the forecast" })).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "Forecast" })).toBeNull();
    expect(screen.queryByText(/MYR/)).toBeNull();
    expect(screen.queryByRole("button", { name: /forecast/ })).toBeNull();
    expect(screen.getByText("Farah Aziz")).toBeTruthy();
  });

  it("counts stages and reads typed amounts", () => {
    expect(stageCounts([row({}), row({ applicationId: "appl_9" }), row({ stageLabel: "Placed" })])).toBe("2 Offer · 1 Placed");
    expect(typedAmount("12,000.50")).toBe("12000.50");
    expect(typedAmount(" 900 ")).toBe("900");
    expect(typedAmount("-5")).toBeNull();
    expect(typedAmount("1.234")).toBeNull();
    expect(typedAmount("")).toBeNull();
    expect(boardCurrencies(board)).toEqual(["MYR", "SGD", "USD"]);
  });
});
