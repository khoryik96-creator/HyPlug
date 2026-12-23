import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import * as companion from "../companion";
import { failure, ok, renderWithClient } from "../test-utils";
import { ALL_COUNTRIES } from "./countries";
import { FindHR } from "./FindHR";
import { FIND_HR_USUAL, NO_LINKEDIN_NUMBER } from "./findHrCountries";
import { company, scan } from "./findHRFixtures";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NUMBER = "/v1/companies/{companyId}/linkedin-number";

/** No search yet; the person's starred countries, and a number kept for the company, so a search starts at once. */
function fresh(starred: string[] = []) {
  vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version: "1.25.3" });
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me/preferences" ? { favourites: { country: starred } }
    : path === NUMBER ? { kept: { companyUrl: company.linkedinUrl, linkedinCompanyId: "123", linkedinCompanyName: "Maju Bank", readAt: "2026-11-01T00:00:00Z", due: false } }
      : { scan: null }))) as never);
}
const country = async () => screen.findByLabelText<HTMLSelectElement>("Country");
const group = (select: HTMLElement, name: string) => within(within(select).getByRole("group", { name })).getAllByRole<HTMLOptionElement>("option").map((o) => o.value);

describe("Find HR's countries", () => {
  it("offers Anywhere, the usual countries, then every other one LinkedIn has a number for", async () => {
    fresh();
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    const select = await country();
    expect(select.value, "as before").toBe("MY");
    expect(within(select).getAllByRole("option")[0]?.textContent).toBe("Anywhere");
    expect(group(select, "Usual countries")).toEqual(FIND_HR_USUAL);
    const rest = group(select, "All countries");
    expect(rest).toEqual(expect.arrayContaining(["SA", "QA", "KW", "BN", "TR", "DE"]));
    expect([...FIND_HR_USUAL, ...rest].sort()).toEqual(ALL_COUNTRIES.filter((c) => !NO_LINKEDIN_NUMBER.includes(c)).sort());
    expect(within(select).getByRole("option", { name: "Saudi Arabia (SA)" })).toBeTruthy();
  });

  it("puts the person's starred countries first, but for one it cannot search in", async () => {
    fresh(["SA", "CW", "MY"]);
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    const select = await country();
    await waitFor(() => { expect(group(select, "★ Your favourites")).toEqual(["SA", "MY"]); });
    expect(within(select).queryByRole("option", { name: /Curaçao/ })).toBeNull();
    expect(group(select, "All countries")).toContain("SG");
  });

  it("searches in the country chosen, and shows why when the server refuses it", async () => {
    fresh();
    const put = vi.spyOn(api, "PUT").mockResolvedValue(failure("VALIDATION_FAILED", "Some fields are invalid.",
      { fields: [{ field: "country", message: "Find HR cannot search LinkedIn in Saudi Arabia yet; choose Anywhere or another country" }] }, 400));
    const call = vi.spyOn(companion, "companionCall").mockResolvedValue({ people: [], has_next: false });
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    fireEvent.change(await country(), { target: { value: "SA" } });
    fireEvent.click(screen.getByRole("button", { name: "Find HR people" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Country: Find HR cannot search LinkedIn in Saudi Arabia yet; choose Anywhere or another country");
    expect(put.mock.calls.map((c) => (c[1] as unknown as { body: { country?: string } }).body.country)).toEqual(["SA"]);
    expect(call, "nothing is read").not.toHaveBeenCalled();

    const running = { ...scan, country: "SA", countryName: "Saudi Arabia", geoId: "100459316", people: [] };
    put.mockResolvedValue(ok({ ...running, status: "running", next: { query: 0, page: 1 } }));
    vi.spyOn(api, "POST").mockResolvedValue(ok(running));
    fireEvent.click(screen.getByRole("button", { name: "Find HR people" }));
    expect(await screen.findByText(/Saudi Arabia · 3 pages per search/)).toBeTruthy();
    expect(call.mock.calls[0]?.[1]).toMatchObject({ geo_id: "100459316", country: "Saudi Arabia" });
  });
});
