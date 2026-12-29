// Search LinkedIn for the contact: whose people are listed. The company is the
// one HyPlug has the LinkedIn page of; else the one LinkedIn has by its name,
// which the recruiter picks, or changes.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { failure } from "../test-utils";
import { allOfLinkedin, closeForm, companion, DANA, DANA_TWO, FARAH, form, found, NORTHWIND, type Reply, rows, search, serve } from "./contactPeopleTestKit";

afterEach(closeForm);

describe("the company whose people are looked for", () => {
  it("a company without a LinkedIn page in HyPlug is found by its name", async () => {
    const put = serve({ page: null });
    const fake = companion({ companySearch: () => ({ result: { companies: [
      { url: NORTHWIND, name: "Northwind Trading", subtitle: "Retail · Kuala Lumpur" }, { url: "https://www.linkedin.com/company/northwind-air/", name: "Northwind Air", subtitle: "" },
    ] } }) });
    form();
    await search("Dana Lim");
    expect(rows(await found())).toHaveLength(3);
    expect(fake.asked.map((a) => a.action)).toEqual(["companySearch", "companyId", "peoplePage"]);
    expect(fake.asked[0]?.args.name).toBe("Northwind Trading");
    expect(put).not.toHaveBeenCalled(); // its page is not HyPlug's: nothing is kept for the company
    // Another name there: the company is known by now.
    await search("Farah");
    await waitFor(() => { expect(screen.getByText(/for “Farah” at/)).toBeTruthy(); }, { timeout: 3000 });
    expect(fake.asked.map((a) => a.action)).toEqual(["companySearch", "companyId", "peoplePage", "peoplePage"]);
  });

  it("asks which company it is when LinkedIn has several, or none, by the name", async () => {
    serve({ page: null });
    const companies = [{ url: "https://www.linkedin.com/company/northwind-air/", name: "Northwind Air", subtitle: "Airlines" }, { url: NORTHWIND, name: "Northwind Group", subtitle: "Retail" }];
    const fake = companion({ companySearch: () => (companies.length ? { result: { companies } } : { error: "LinkedIn showed no company page for this name. Paste its LinkedIn page instead." }) });
    form();
    await search("Dana Lim");
    expect(await screen.findByText(/Pick the right company to see its people/, undefined, { timeout: 3000 })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Northwind Group/ }));
    expect(await screen.findByText(/for “Dana Lim” at Northwind Trading: pick the right one/, undefined, { timeout: 3000 })).toBeTruthy();
    expect(fake.asked.find((a) => a.action === "companyId")?.args.company_url).toBe(NORTHWIND);
    cleanup();

    companies.length = 0;
    form();
    await search("Dana Lim");
    expect(await screen.findByText(/LinkedIn found no company called Northwind Trading Sdn Bhd/, undefined, { timeout: 3000 })).toBeTruthy();
    expect(allOfLinkedin()).toBeTruthy();
  });

  const lookedAt = "HyPlug looked at Northwind Trading on LinkedIn. Not this company? Or search all of LinkedIn in a new tab.";
  const others = "Not there? Search all of LinkedIn in a new tab.";
  it.each<[string, Reply, RegExp, string]>([
    ["nobody is found there", { result: { people: [], has_next: false } }, /found nobody by this name/, lookedAt],
    ["others are found there", { result: { people: [DANA_TWO], has_next: false } }, /at Northwind Trading: pick the right one/, others],
    ["its people cannot be read", { error: "LinkedIn did not finish loading the page." }, /could not look them up just now/, lookedAt],
  ])("a company of the same name taken for theirs can be changed, for this search and the next (%s)", async (_, answer, said, below) => {
    serve({ page: null });
    const elsewhere = "https://www.linkedin.com/company/northwind-trading-oslo/";
    const fake = companion({
      companySearch: () => ({ result: { companies: [{ url: elsewhere, name: "Northwind Trading", subtitle: "Shipping · Oslo" }, { url: NORTHWIND, name: "Northwind Group", subtitle: "Retail · Kuala Lumpur" }] } }),
      companyId: (args) => ({ result: args.company_url === elsewhere ? { company_url: elsewhere, company_id: "99", company_name: "Northwind Trading" }
        : { company_url: NORTHWIND, company_id: "1234567", company_name: "Northwind Group" } }),
      peoplePage: (args) => (args.company_id === "99" ? answer : { result: { people: [DANA, FARAH], has_next: false } }),
    });
    form();
    await search("Dana Lim");
    expect(await screen.findByText(said, undefined, { timeout: 3000 })).toBeTruthy();
    expect(allOfLinkedin().closest("p")?.textContent).toBe(below);
    fireEvent.click(screen.getByRole("button", { name: "Not this company?" }));
    expect(screen.queryByText(said), "what was said of the wrong one goes").toBeNull();
    expect((await found()).getByRole("button", { pressed: true }).textContent).toBe("Northwind TradingShipping · Oslo");
    expect(allOfLinkedin().closest("p")?.textContent).toBe(others);
    fireEvent.click(screen.getByRole("button", { name: /Northwind Group/ }));
    expect(await screen.findByText(/for “Dana Lim” at Northwind Group: pick the right one/, undefined, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Not this company?" })).toBeTruthy(); // still theirs to change
    await search("Farah");
    await screen.findByText(/for “Farah” at Northwind Group/, undefined, { timeout: 3000 });
    expect(fake.asked.filter((a) => a.action === "peoplePage").map((a) => a.args.company_id)).toEqual(["99", "1234567", "1234567"]);
    expect(fake.asked.filter((a) => a.action === "companySearch")).toHaveLength(1);
    fireEvent.click((await found()).getByRole("button", { name: /Farah/ }));
    expect(screen.queryByRole("button", { name: "Not this company?" })).toBeNull(); // someone there is picked
  });

  it("a number LinkedIn did not take is read from the company's page again by Try again", async () => {
    const put = serve();
    let tries = 0;
    const fake = companion({ peoplePage: () => (++tries === 1
      ? { error: "LinkedIn did not show the company filter as Northwind Trading. Check the company's LinkedIn page." } : { result: { people: [DANA], has_next: false } }) });
    form();
    await search("Dana Lim");
    expect(await screen.findByText("LinkedIn could not look them up just now.", undefined, { timeout: 3000 })).toBeTruthy();
    expect(allOfLinkedin()).toBeTruthy(); // the way there was before stays
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(rows(await found())).toHaveLength(1);
    expect(fake.asked.map((a) => a.action)).toEqual(["peoplePage", "companyId", "peoplePage"]);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("a company HyPlug cannot look up just now is said as a failure, with LinkedIn's own search beside it", async () => {
    serve();
    const fake = companion({});
    form();
    await screen.findByText(/are listed here/);
    vi.spyOn(api, "GET").mockResolvedValue(failure("INTERNAL", "Something went wrong.", undefined, 500));
    await search("Dana Lim");
    expect(await screen.findByText("LinkedIn could not look them up just now.", undefined, { timeout: 5000 })).toBeTruthy();
    expect(allOfLinkedin()).toBeTruthy();
    expect(fake.asked).toEqual([]);
  });
});
