// Search LinkedIn for the contact (1.295.0): the people LinkedIn finds at the
// company chosen are listed in the form, to pick the right one, as a company's
// search lists the companies found.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Contact } from "../api/client";
import { failure, fakeCompanion, ok, renderWithClient, testFieldSettings } from "../test-utils";
import { ContactForm } from "./ContactForm";
import { filledIn, peopleSearch } from "./contactLinkedin";
import { headlineWords, nearestFirst } from "./contactPeople";

let stopCompanion: (() => void) | undefined;
afterEach(async () => {
  vi.useRealTimers();
  cleanup();
  await new Promise((r) => { setTimeout(r, 5); }); // what closing the form told the companion reaches this one, not the next
  stopCompanion?.();
  vi.restoreAllMocks();
});

// Made-up people and companies.
const NORTHWIND = "https://www.linkedin.com/company/northwind-trading/";
const person = (slug: string, name: string, title = "HR Manager at Northwind Trading", location = "Kuala Lumpur") =>
  ({ url: `https://www.linkedin.com/in/${slug}`, name, title, location });
const DANA = person("dana-lim", "Dana Lim"), DANA_TWO = person("dana-lim-mei-ling", "Dana Lim Mei Ling", "Talent Lead", "Penang");
const FARAH = person("farah-aziz", "Farah Aziz", "Worked with Dana");
type Reply = { result?: unknown; error?: string } | null;

/** HyPlug with the company (its LinkedIn page, or none) and LinkedIn's number for it (or none kept). */
function serve({ page = NORTHWIND, kept = true }: { page?: string | null; kept?: boolean } = {}) {
  const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({}));
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/settings/fields" ? ok(testFieldSettings())
      : path === "/v1/companies/{companyId}" ? ok({ id: "comp_1", name: "Northwind Trading Sdn Bhd", country: "MY", linkedinUrl: page })
        : path === "/v1/companies/{companyId}/linkedin-number"
          ? ok({ kept: kept ? { companyUrl: NORTHWIND, linkedinCompanyId: "1234567", linkedinCompanyName: "Northwind Trading", readAt: "2026-12-01T00:00:00Z", due: false } : null })
          : ok({ items: [], nextCursor: null }))) as never);
  return put;
}
/** The companion's answers by action; each profile's read gives its person and their role. */
function companion(answers: Partial<Record<string, (args: Record<string, unknown>) => Reply>>, version = "1.25.4") {
  const fake = fakeCompanion((action, args) => {
    const answer = answers[action];
    if (answer) return answer(args);
    if (action === "cancel") return { result: true };
    if (action === "companyId") return { result: { company_url: args.company_url, company_id: "1234567", company_name: "Northwind Trading" } };
    if (action === "profile") {
      const who = [DANA, DANA_TWO, FARAH].find((p) => p.url === args.url);
      return { result: { url: args.url, name: who?.name, roles: [{ company_url: NORTHWIND, company_name: "Northwind Trading", title: who === DANA ? "HR Manager" : "Head of Talent", since: "2024-02" }] } };
    }
    return { result: { people: [FARAH, DANA, DANA_TWO], has_next: false } };
  }, version);
  stopCompanion = fake.stop;
  return fake;
}
const at = { id: "comp_1", name: "Northwind Trading Sdn Bhd [MY]" };
const form = (contact: Contact | null = null, company: typeof at | null = at) => {
  renderWithClient(<ContactForm contact={contact} company={company} onDone={vi.fn()} />);
};
const box = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const change = (label: string, value: string) => { fireEvent.change(box(label), { target: { value } }); };
const names = () => [box("First name").value, box("Last name").value];
/** Types the name in the search and presses Search, once the companion is there. */
async function search(name: string) {
  change("Search LinkedIn for the contact", name);
  fireEvent.click(await screen.findByRole("button", { name: "Search" }));
}
const found = async () => within(await screen.findByRole("list", { name: "Found on LinkedIn" }, { timeout: 3000 }));
const rows = (list: Awaited<ReturnType<typeof found>>) => list.getAllByRole("button").map((b) => b.textContent);
const allOfLinkedin = () => screen.getByRole("link", { name: "Search all of LinkedIn" });

describe("Search LinkedIn for the contact: the people found, in the form", () => {
  it("lists those at the company, the name typed first, and the one picked fills in the form", async () => {
    serve();
    const fake = companion({});
    const post = vi.spyOn(api, "POST"), opened = vi.spyOn(window, "open");
    form();
    change("First name", "Dana");
    change("Last name", "Lim");
    expect(await screen.findByText(/The people LinkedIn finds at Northwind Trading Sdn Bhd are listed here/)).toBeTruthy();
    fireEvent.keyDown(box("Search LinkedIn for the contact"), { key: "Enter" });

    const list = await found();
    // Farah is found for what stands on her profile, not for her name: last.
    expect(rows(list)).toEqual(["Dana LimHR Manager at Northwind Trading · Kuala Lumpur", "Dana Lim Mei LingTalent Lead · Penang", "Farah AzizWorked with Dana · Kuala Lumpur"]);
    expect(screen.getByText("Found on LinkedIn for “Dana Lim” at Northwind Trading: pick the right one.")).toBeTruthy();
    expect(allOfLinkedin().getAttribute("href")).toBe("https://www.linkedin.com/search/results/people/?keywords=Dana+Lim+Northwind+Trading");
    // LinkedIn was asked once, by the number HyPlug keeps for the company; nothing was opened or saved.
    expect(fake.asked.map((a) => a.action)).toEqual(["peoplePage"]);
    expect(fake.asked[0]?.args).toMatchObject({ company_id: "1234567", company_name: "Northwind Trading", query: "Dana Lim", page: 1 });
    expect(opened).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();

    fireEvent.click(list.getByRole("button", { name: /HR Manager at/ }));
    expect(box("LinkedIn profile").value).toBe(DANA.url);
    await waitFor(() => { expect(box("Job title").value).toBe("HR Manager"); }, { timeout: 3000 }); // read from their profile
    expect(names()).toEqual(["Dana", "Lim"]);
    // The one picked alone, so the boxes are in sight again.
    expect((await found()).getAllByRole("button", { pressed: true }).map((b) => b.textContent)).toEqual([rows(await found())[0]]);
    expect(screen.queryByText(/pick the right one|Not there\?/)).toBeNull();
  });

  it("another one picked replaces what the first one filled in; what was typed stays", async () => {
    serve();
    companion({});
    form();
    change("Email", "dana.lim@example.com");
    await search("dana");
    const pick = async (whom: RegExp) => {
      const more = screen.queryByRole("button", { name: "Show 2 more" }); // the others, folded once one is picked
      if (more) fireEvent.click(more);
      fireEvent.click((await found()).getByRole("button", { name: whom }));
    };
    await pick(/Mei Ling/);
    expect(names()).toEqual(["Dana Lim Mei", "Ling"]); // at once, before the profile is read
    await waitFor(() => { expect(box("Job title").value).toBe("Head of Talent"); }, { timeout: 3000 });
    expect(rows(await found())).toHaveLength(1);
    await pick(/HR Manager at/);
    expect(names()).toEqual(["Dana", "Lim"]);
    expect(box("Job title").value).toBe(""); // not the other one's
    expect(screen.queryByText(/LinkedIn: /)).toBeNull(); // nor what LinkedIn says of them, while this one is read
    await waitFor(() => { expect(box("Job title").value).toBe("HR Manager"); }, { timeout: 3000 });
    change("Job title", "HR Business Partner");
    await pick(/Mei Ling/);
    await waitFor(() => { expect(screen.getByText(/Head of Talent/)).toBeTruthy(); }, { timeout: 3000 });
    expect(box("Job title").value).toBe("HR Business Partner");
    expect(box("Email").value).toBe("dana.lim@example.com");
  });

  it("five at first, the rest on a click", async () => {
    serve();
    companion({ peoplePage: () => ({ result: { people: ["a", "b", "c", "d", "e", "f", "g"].map((x) => person(`dana-${x}`, `Dana ${x.toUpperCase()}`)), has_next: true } }) });
    form();
    await search("dana");
    expect(rows(await found())).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
    expect(rows(await found())).toHaveLength(7);
    expect(screen.queryByRole("button", { name: /more$/ })).toBeNull();
  });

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

  it("says when LinkedIn finds nobody there, with its own search beside it, and another name is looked for anew", async () => {
    serve();
    companion({ peoplePage: () => ({ result: { people: [], has_next: false } }) });
    form();
    await search("Dana Lim");
    expect(await screen.findByText("HyPlug found nobody by this name at this company on LinkedIn.", undefined, { timeout: 3000 })).toBeTruthy();
    expect(allOfLinkedin()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fill it in by hand" }));
    expect(document.activeElement).toBe(box("First name"));
    expect(screen.queryByText(/found nobody/)).toBeNull();
    change("Search LinkedIn for the contact", "Dana");
    await waitFor(() => { expect(screen.queryByRole("link", { name: "Search all of LinkedIn" })).toBeNull(); });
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

  it("says LinkedIn is slow, and a profile pasted meanwhile ends the search", async () => {
    serve();
    const fake = companion({ peoplePage: () => null });
    form();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await search("Dana Lim");
    await waitFor(() => { expect(fake.asked.map((a) => a.action)).toEqual(["peoplePage"]); });
    expect(screen.getByRole("button", { name: "Searching…" }).hasAttribute("disabled")).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(10_500); });
    expect(screen.getByText("LinkedIn is slow just now.")).toBeTruthy();
    change("LinkedIn profile", FARAH.url);
    await waitFor(() => { expect(screen.getByRole("button", { name: "Search" })).toBeTruthy(); });
    expect(screen.queryByText("LinkedIn is slow just now.")).toBeNull();
    await waitFor(() => { expect(fake.asked.map((a) => a.action)).toEqual(["peoplePage", "cancel", "profile"]); }, { timeout: 3000 });
  });

  it("editing a contact without a profile: picking one puts it in the LinkedIn box, and nothing else changes", async () => {
    serve();
    const fake = companion({});
    form({ id: "cont_1", version: 3, companyId: "comp_1", companyName: "Northwind Trading Sdn Bhd", firstName: "Dana", lastName: "Lim", title: null, linkedinUrl: null,
      email: null, phone: null, mobile: null, role: null, notes: null, status: "active" } as Contact);
    expect(await screen.findByText(/pick the right one, then Save\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    fireEvent.click((await found()).getByRole("button", { name: /Mei Ling/ }));
    expect(box("LinkedIn").value).toBe(DANA_TWO.url);
    expect(names()).toEqual(["Dana", "Lim"]);
    expect(fake.asked.map((a) => a.action)).toEqual(["peoplePage"]);
  });

  it("without a company, the companion, or a new enough one, opens LinkedIn's own search in a new tab as before", async () => {
    serve();
    companion({}, "1.23.3");
    form();
    change("First name", "Dana");
    expect((await screen.findByRole("link", { name: "Update the LinkedIn companion" })).getAttribute("href")).toBe("#/companion");
    expect(screen.getByRole("link", { name: "Search" }).getAttribute("target")).toBe("_blank");
    cleanup();
    stopCompanion?.();

    companion({});
    form(null, null);
    change("First name", "Dana");
    expect(await screen.findByText(/Choose their company to see the people LinkedIn finds right here/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Search" }).getAttribute("href")).toBe("https://www.linkedin.com/search/results/people/?keywords=Dana");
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

describe("the people asked for", () => {
  // As the companion matches a word in a headline (extension/linkedin-companion/reader.js, readHRSearch).
  const given = (words: string, headline: string) => words.split(",").some((w) =>
    new RegExp(`(?:^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")}(?:$|[^a-z0-9])`, "i").test(headline));

  it.each([
    "HR Manager", "Talent Acquisition | Employer Branding", "Head of People, Northwind", "Accounts Executive", "Building teams at Bluewater", "Chartered Accountant (ACCA)",
    "Software Engineer - Payments", "Recruiter • Tech & Digital", "Customer Success for retail", "CHRO", "人力资源经理", "招聘专员", "人事主管", "首席执行官", "Pengurus Sumber Manusia di Northwind",
    "--", "Geologist, Northwind", "Procurement", "Supply Chain", "Payroll", "Total Rewards", "Customer Success", "Corporate Communications", "CEO", "General Counsel", "Accounts Payable", "Compliance",
  ])("a headline such as “%s” is not left out", (headline) => {
    expect(given(headlineWords("Northwind Trading Sdn Bhd [MY]"), headline)).toBe(true);
  });

  it("asks no more words than the companion takes; the first forty, blanked in a failed page's sample, are none of LinkedIn's own", () => {
    const words = headlineWords(`${"Contoh Logistik Antarabangsa ".repeat(12)}Berhad`);
    expect(words.length).toBeLessThanOrEqual(800);
    expect(words).toContain("contoh");
    expect(words.split(",").some((w) => !w.trim())).toBe(false);
    const { words: linkedins } = JSON.parse(readFileSync(join(process.cwd(), "../backend/internal/modules/companion/samplewords.json"), "utf8")) as { words: string[] };
    expect(linkedins).toContain("people");
    expect(words.split(",").slice(0, 40).filter((w) => w.length < 4 || linkedins.some((own) => own.includes(w)))).toEqual([]);
  });

  it("the nearest name comes first, whatever its accents, and nobody is left out", () => {
    const list = [person("a", "Nordana Aziz"), person("b", "Lim Wei"), FARAH, person("c", "Dána Lim")];
    expect(nearestFirst(list, "dana lim").map((p) => p.name)).toEqual(["Dána Lim", "Lim Wei", "Nordana Aziz", "Farah Aziz"]);
    expect(nearestFirst(list, "talent acquisition")).toEqual(list); // a job title typed: as LinkedIn has them
  });
});

describe("the name and title boxes, and LinkedIn's own search", () => {
  const none = { firstName: "", lastName: "", title: "" };
  const mei = { firstName: "Dana Lim Mei", lastName: "Ling", title: "Talent Lead" };
  it.each([
    ["nothing typed", none, none, mei],
    ["a first name typed: the rest of the name goes beside it", { ...none, firstName: "dana" }, none, { firstName: "dana", lastName: "Lim Mei Ling", title: "Talent Lead" }],
    ["a last name typed", { ...none, lastName: "Mei Ling" }, none, { firstName: "Dana Lim", lastName: "Mei Ling", title: "Talent Lead" }],
    ["the whole name typed as the first", { ...none, firstName: "Dana Lim Mei Ling" }, none, { firstName: "Dana Lim Mei Ling", lastName: "", title: "Talent Lead" }],
    ["another spelling typed", { ...none, firstName: "Dayna" }, none, { firstName: "Dayna", lastName: "Ling", title: "Talent Lead" }],
    ["what the profile before put there", { firstName: "Farah", lastName: "Aziz", title: "Recruiter" }, { firstName: "Farah", lastName: "Aziz", title: "Recruiter" }, mei],
    ["a title typed over the one before", { firstName: "Farah", lastName: "Aziz", title: "Head of HR" }, { firstName: "Farah", lastName: "Aziz", title: "Recruiter" }, { ...mei, title: "Head of HR" }],
  ])("%s", (_, now, was, filled) => {
    expect(filledIn(now, was, mei)).toEqual(filled);
  });

  it("LinkedIn is not asked for the company's country as HyPlug writes it", () => {
    expect(peopleSearch("Dana Lim", "Northwind Trading Sdn. Bhd. [MY]")).toBe("https://www.linkedin.com/search/results/people/?keywords=Dana+Lim+Northwind+Trading");
  });
});
