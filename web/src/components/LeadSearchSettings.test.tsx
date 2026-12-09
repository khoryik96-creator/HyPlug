import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { LeadSearchSettings } from "./LeadSearchSettings";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const off: Schemas["LeadSearchSettings"] = { provider: "off", internet: false, monthlyCap: 200, usedThisMonth: 0, keysSupported: true, keys: [] };
const tavily: Schemas["LeadSearchSettings"] = {
  ...off, provider: "tavily", internet: true, usedThisMonth: 3, keys: [{ provider: "tavily", hint: "…WXYZ", savedAt: "2026-12-09T02:00:00Z" }],
};

describe("internet search setting", () => {
  it("chooses a provider with its key, which is never shown again", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(off));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(tavily));
    renderWithClient(<LeadSearchSettings />);
    const section = await screen.findByRole("region", { name: "Internet search for job leads" });
    expect(await within(section).findByText(/No key, no cost and no scraping/)).toBeTruthy();
    fireEvent.click(within(section).getByRole("radio", { name: /Tavily/ }));
    const save = within(section).getByRole("button", { name: "Save" });
    expect((save as HTMLButtonElement).disabled, "a search API needs its key").toBe(true);
    const key = within(section).getByLabelText("Tavily API key") as HTMLInputElement;
    expect(key.type).toBe("password");
    fireEvent.change(key, { target: { value: "tvly-test-key-0123456789-WXYZ" } });
    fireEvent.change(within(section).getByLabelText("Searches a month, at most"), { target: { value: "50" } });
    fireEvent.click(save);
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({ provider: "tavily", monthlyCap: 50, apiKey: "tvly-test-key-0123456789-WXYZ" });
    expect(await within(section).findByText("…WXYZ")).toBeTruthy();
    expect(within(section).getByText("On: Tavily")).toBeTruthy();
    expect(screen.queryByDisplayValue("tvly-test-key-0123456789-WXYZ"), "the key typed is cleared").toBeNull();
  });

  it("tests the saved provider and says how many searches are used", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(tavily));
    const post = vi.spyOn(api, "POST").mockResolvedValueOnce(ok({ ok: true, message: "The search worked: it found results for the test search.", results: 5 }))
      .mockResolvedValueOnce(failure("LEAD_SEARCH_PROVIDER_FAILED", "Tavily refused the API key (check it in Settings › Integrations).", undefined, 502));
    renderWithClient(<LeadSearchSettings />);
    const section = await screen.findByRole("region", { name: "Internet search for job leads" });
    expect(await within(section).findByText(/3 of 200 searches used this month/)).toBeTruthy();
    fireEvent.click(within(section).getByRole("button", { name: "Test" }));
    expect(await within(section).findByText(/The search worked/)).toBeTruthy();
    expect(post).toHaveBeenCalledWith("/v1/lead-search/settings/test");
    fireEvent.click(within(section).getByRole("button", { name: "Test" }));
    expect(await within(section).findByText(/Tavily refused the API key/)).toBeTruthy();
  });

  it("says when the server cannot store keys", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ ...off, keysSupported: false }));
    renderWithClient(<LeadSearchSettings />);
    const section = await screen.findByRole("region", { name: "Internet search for job leads" });
    fireEvent.click(await within(section).findByRole("radio", { name: /Brave Search/ }));
    expect(within(section).getByText(/This server cannot store search keys yet/)).toBeTruthy();
  });
});
