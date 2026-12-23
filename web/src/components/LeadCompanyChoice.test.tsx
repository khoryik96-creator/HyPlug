import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Company, type Schemas } from "../api/client";
import * as companion from "../companion";
import { failure, ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { GIVE_UP_MS } from "./linkedin/linkedinAsk";
import { LeadCompanyChoice } from "./LeadCompanyChoice";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const lead: Schemas["JobLead"] = {
  id: "lead_1", version: 4, sourceId: null, sourceKind: null, companyName: "Maju Foods Berhad", companyId: null, companyLinkedinUrl: null,
  title: "HR Executive", location: "Petaling Jaya, MY", url: null, postedAt: null,
  firstSeenAt: "2026-11-01T00:00:00Z", lastSeenAt: "2026-11-03T00:00:00Z", closedAt: null, status: "new", notes: null,
  origin: "manual", portal: null, followUpOn: null, favorite: false, foundFor: [],
};
const ALL = ["leads:read", "leads:manage", "companies:read", "companies:create", "contacts:read"] as const;
const page = "https://www.linkedin.com/company/maju-foods/";

/** The companies API: named-like answers from `named()`, and `byPage` for a LinkedIn page lookup. */
function serve({ named = () => [] as Schemas["CompanyNamedLike"][], byPage = [] as { id: string; name: string }[], mandatory = [] as string[] } = {}) {
  vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: false, version: null });
  return vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: Record<string, unknown> } }) => Promise.resolve(ok(
    path === "/v1/settings/fields" ? testFieldSettings(mandatory.map((field) => ({ form: "company" as const, field })))
      : path === "/v1/companies/named-like" ? { items: named() }
      : path === "/v1/companies" && init?.params?.query?.linkedinCompany ? { items: byPage } : { items: [] },
  ))) as never);
}

const show = (onLinked = vi.fn()) => {
  renderWithClient(<LeadCompanyChoice lead={lead} permissions={[...ALL]} onLinked={onLinked} />);
  return onLinked;
};

describe("a lead's company, step 1", () => {
  it("links the company in HyPlug that has the LinkedIn page chosen, under another name, instead of adding a second", async () => {
    const get = serve({ byPage: [{ id: "comp_mfb", name: "MFB Group" }] });
    const post = vi.spyOn(api, "POST");
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...lead, version: 5, companyId: "comp_mfb" }));
    const onLinked = show();
    const form = await screen.findByRole("form", { name: "New company" });
    fireEvent.change(within(form).getByLabelText("LinkedIn page"), { target: { value: "linkedin.com/company/maju-foods" } });
    fireEvent.click(within(form).getByRole("button", { name: "Add and link" }));
    expect(await within(form).findByText("MFB Group in HyPlug has this LinkedIn page.")).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/v1/companies", { params: { query: { linkedinCompany: "maju-foods", limit: 1 } } });
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(within(form).getByRole<HTMLButtonElement>("button", { name: "Add and link" }).disabled).toBe(true);
    fireEvent.click(within(form).getByRole("button", { name: "Link the lead to MFB Group" }));
    await waitFor(() => { expect(onLinked).toHaveBeenCalledWith("comp_mfb"); });
    expect(sentBody(patch)).toEqual({ version: 4, companyId: "comp_mfb" });
    expect(post).not.toHaveBeenCalled();
    // Another page: adding it is offered again.
    fireEvent.change(within(form).getByLabelText("LinkedIn page"), { target: { value: "linkedin.com/company/maju-foods-berhad" } });
    expect(within(form).queryByText(/has this LinkedIn page/)).toBeNull();
  });

  it("keeps the company added, its name and page fixed, and why the link failed, then only links it", async () => {
    let added = false;
    const created = { id: "comp_new", version: 1, name: "Maju Food", linkedinUrl: page } as Company;
    // Once added, the company comes back from named-like with the same name.
    serve({ named: () => (added ? [{ id: "comp_new", name: "Maju Food", city: null, website: null, linkedinUrl: page, industry: null, sameName: true }] : []) });
    const post = vi.spyOn(api, "POST").mockImplementation((() => { added = true; return Promise.resolve(ok(created)); }) as never);
    const patch = vi.spyOn(api, "PATCH")
      .mockResolvedValueOnce(failure("CONFLICT_STALE_VERSION", "This lead was changed by someone else. Reload it and try again.", undefined, 409))
      .mockResolvedValueOnce(ok({ ...lead, version: 6, companyId: "comp_new" }));
    const onLinked = show();
    const form = await screen.findByRole("form", { name: "New company" });
    fireEvent.change(within(form).getByLabelText("Name"), { target: { value: "Maju Food" } });
    fireEvent.change(within(form).getByLabelText("LinkedIn page"), { target: { value: page } });
    fireEvent.click(within(form).getByRole("button", { name: "Add and link" }));
    expect(await within(form).findByText(/changed by someone else/)).toBeTruthy();
    // The matches read again (the new company, same name): the form and its error stay.
    await screen.findByRole("button", { name: "This one: Maju Food" });
    expect(screen.getByRole("form", { name: "New company" })).toBe(form);
    expect(within(form).getByText(/changed by someone else/)).toBeTruthy();
    expect(within(form).getByRole("heading", { name: "Maju Food is added to HyPlug" })).toBeTruthy();
    expect(within(form).getByLabelText<HTMLInputElement>("Name").disabled).toBe(true);
    expect(within(form).getByLabelText<HTMLInputElement>("LinkedIn page").disabled).toBe(true);
    fireEvent.click(within(form).getByRole("button", { name: "Link to Maju Food" }));
    await waitFor(() => { expect(onLinked).toHaveBeenCalledWith("comp_new"); });
    expect(post).toHaveBeenCalledTimes(1);
    expect(sentBody(patch, 1)).toEqual({ version: 4, companyId: "comp_new" });
  });

  it("offers to try the lookup again, and adding the company, when finding the companies with the name fails", async () => {
    let fails = true;
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: false, version: null });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/companies/named-like" && fails
      ? failure("INTERNAL", "Something went wrong on our side.", undefined, 500)
      : ok({ items: path === "/v1/companies/named-like" ? [{ id: "comp_1", name: "Maju Foods Berhad", city: null, website: null, linkedinUrl: null, industry: null, sameName: true }] : [] }))) as never);
    show();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Something went wrong on our side.");
    expect(screen.getByRole("form", { name: "New company" })).toBeTruthy();
    fails = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "This one: Maju Foods Berhad" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows why a link failed beside the button used, even while the lookup's own error shows", async () => {
    serve({ named: () => [{ id: "comp_1", name: "Maju Foods Berhad", city: null, website: null, linkedinUrl: null, industry: null, sameName: true }] });
    vi.spyOn(api, "PATCH").mockResolvedValue(failure("CONFLICT_STALE_VERSION", "This lead was changed by someone else. Reload it and try again.", undefined, 409));
    show();
    fireEvent.click(await screen.findByRole("button", { name: "This one: Maju Foods Berhad" }));
    const row = screen.getByRole("button", { name: "This one: Maju Foods Berhad" }).closest("li") as HTMLElement;
    expect(await within(row).findByText(/changed by someone else/)).toBeTruthy();
    cleanup();
    // The lookup failed, and the LinkedIn page's owner is linked from the form.
    vi.restoreAllMocks();
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: false, version: null });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/companies/named-like"
      ? failure("INTERNAL", "Something went wrong on our side.", undefined, 500)
      : ok({ items: [{ id: "comp_mfb", name: "MFB Group" }] }))) as never);
    vi.spyOn(api, "PATCH").mockResolvedValue(failure("CONFLICT_STALE_VERSION", "This lead was changed by someone else. Reload it and try again.", undefined, 409));
    show();
    const form = await screen.findByRole("form", { name: "New company" });
    fireEvent.change(within(form).getByLabelText("LinkedIn page"), { target: { value: page } });
    fireEvent.click(within(form).getByRole("button", { name: "Add and link" }));
    fireEvent.click(await within(form).findByRole("button", { name: "Link the lead to MFB Group" }));
    const owner = within(form).getByText("MFB Group in HyPlug has this LinkedIn page.").closest("div") as HTMLElement;
    expect(await within(owner).findByText(/changed by someone else/)).toBeTruthy();
    expect(screen.getByText("Something went wrong on our side.")).toBeTruthy();
  });

  it("asks for the company fields the agency made mandatory, the country guessed from where the job is (1.164.0)", async () => {
    serve({ mandatory: ["country", "city"] });
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "comp_new", name: "Maju Foods Berhad", version: 1, linkedinUrl: null }));
    vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...lead, version: 5, companyId: "comp_new" }));
    const onLinked = show();
    const form = await screen.findByRole("form", { name: "New company" });
    const country = await within(form).findByLabelText<HTMLInputElement>("Country (2-letter code)");
    expect(country.value, "Petaling Jaya, MY").toBe("MY");
    expect(country.required).toBe(true);
    expect(within(form).getByRole<HTMLButtonElement>("button", { name: "Add and link" }).disabled, "review: not sent until City is filled in").toBe(true);
    fireEvent.change(within(form).getByLabelText("City"), { target: { value: "Petaling Jaya" } });
    fireEvent.click(within(form).getByRole("button", { name: "Add and link" }));
    await waitFor(() => { expect(onLinked).toHaveBeenCalledWith("comp_new"); });
    expect(sentBody(post)).toEqual({ name: "Maju Foods Berhad", fromLeads: true, country: "MY", city: "Petaling Jaya" });
  });

  it("reads the lead's LinkedIn company page and fills the new company from it (1.168.1)", async () => {
    serve({ mandatory: ["country"] });
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version: "1.18.1" });
    const read = vi.spyOn(companion, "companionCall").mockResolvedValue({
      company_url: page, name: "Maju Foods Berhad", industry: "Food and Beverage Manufacturing", size: "201-500 employees",
      website: "https://majufoods.example", headquarters: "Shah Alam, Selangor", about: "We make sauces.",
    });
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "comp_new", name: "Maju Foods Berhad", version: 1, linkedinUrl: page }));
    vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...lead, version: 5, companyId: "comp_new" }));
    const onLinked = vi.fn();
    renderWithClient(<LeadCompanyChoice lead={{ ...lead, companyLinkedinUrl: page, location: "Malaysia" }} permissions={[...ALL]} onLinked={onLinked} />);
    const form = await screen.findByRole("form", { name: "New company" });
    expect(within(form).getByLabelText<HTMLInputElement>("LinkedIn page").value, "the lead's own page").toBe(page);
    expect((await within(form).findByText(/From LinkedIn:/)).parentElement?.textContent)
      .toBe("From LinkedIn: Food and Beverage Manufacturing · 201–1,000 people · https://majufoods.example · Shah Alam, Selangor");
    expect(read).toHaveBeenCalledWith("companyAbout", expect.objectContaining({ company_url: page }), GIVE_UP_MS.company);
    expect(within(form).getByLabelText<HTMLInputElement>("Country (2-letter code)").value).toBe("MY");
    fireEvent.click(within(form).getByRole("button", { name: "Add and link" }));
    await waitFor(() => { expect(onLinked).toHaveBeenCalledWith("comp_new"); });
    expect(sentBody(post)).toEqual({
      name: "Maju Foods Berhad", fromLeads: true, linkedinUrl: page, country: "MY", city: "Shah Alam", website: "https://majufoods.example", size: "large",
      about: "We make sauces.", industryHint: "Food and Beverage Manufacturing", fillFromWebsite: true,
    });
  });

  it("takes the city and country from the company's LinkedIn page as one place, never with the job ad's country (1.240.0)", async () => {
    serve({ mandatory: ["country"] });
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version: "1.18.1" });
    let headquarters = "Tampa, Florida";
    vi.spyOn(companion, "companionCall").mockImplementation((() => Promise.resolve({
      company_url: page, name: "Bluewater Logistics", industry: "", size: "", website: "", headquarters, about: "",
    })));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "comp_new", name: "Bluewater Logistics", version: 1, linkedinUrl: page }));
    vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...lead, version: 5, companyId: "comp_new" }));
    const onLinked = vi.fn();
    const found = { ...lead, companyName: "Bluewater Logistics", companyLinkedinUrl: page, location: "Malaysia" }; // found by a search in Malaysia
    renderWithClient(<LeadCompanyChoice lead={found} permissions={[...ALL]} onLinked={onLinked} />);
    const form = await screen.findByRole("form", { name: "New company" });
    const country = within(form).getByLabelText<HTMLInputElement>("Country (2-letter code)");
    await waitFor(() => { expect(country.value, "not Tampa, Malaysia").toBe("US"); });
    fireEvent.click(within(form).getByRole("button", { name: "Add and link" }));
    await waitFor(() => { expect(onLinked).toHaveBeenCalledWith("comp_new"); });
    expect(sentBody(post)).toMatchObject({ country: "US", city: "Tampa" });
    cleanup();
    headquarters = "Lyon, Auvergne-Rhône-Alpes"; // a country it cannot name: the guess goes, to be chosen
    renderWithClient(<LeadCompanyChoice lead={found} permissions={[...ALL]} onLinked={vi.fn()} />);
    const again = await screen.findByRole("form", { name: "New company" });
    await within(again).findByText(/From LinkedIn:/);
    expect(within(again).getByLabelText<HTMLInputElement>("Country (2-letter code)").value).toBe("");
    cleanup();
    headquarters = "Austin, TX"; // the US way, no country named: a right guess from the job's location stays
    const inUS = { ...found, location: "Austin, Texas, United States" };
    renderWithClient(<LeadCompanyChoice lead={inUS} permissions={[...ALL]} onLinked={vi.fn()} />);
    const us = await screen.findByRole("form", { name: "New company" });
    await within(us).findByText(/From LinkedIn:/);
    expect(within(us).getByLabelText<HTMLInputElement>("Country (2-letter code)").value, "the Country asked for is not emptied").toBe("US");
  });

  it("reads no LinkedIn page while the company is one in HyPlug, only once adding a new one (review of 1.170.1)", async () => {
    serve({ named: () => [{ id: "comp_maju", name: "Maju Foods Berhad", sameName: true, city: null } as Schemas["CompanyNamedLike"]] });
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version: "1.18.1" });
    const read = vi.spyOn(companion, "companionCall").mockResolvedValue({
      company_url: page, name: "Maju Foods Berhad", industry: "", size: "", website: "", headquarters: "", about: "",
    });
    renderWithClient(<LeadCompanyChoice lead={{ ...lead, companyLinkedinUrl: page }} permissions={[...ALL]} onLinked={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "This one: Maju Foods Berhad" })).toBeTruthy();
    await new Promise((r) => { setTimeout(r, 800); });
    expect(read, "the company is in HyPlug: nothing to fill in").not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /None of these/ }));
    await waitFor(() => { expect(read).toHaveBeenCalledWith("companyAbout", expect.objectContaining({ company_url: page }), GIVE_UP_MS.company); });
  });

  it("reads a page typed in once typing pauses, and a later page's read replaces what an earlier one filled", async () => {
    serve({ mandatory: ["city"] });
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version: "1.18.1" });
    const about = (url: string, city: string) => ({ company_url: url, name: "Maju Foods Berhad", industry: "", size: "", website: "", headquarters: `${city}, Malaysia`, about: "" });
    const read = vi.spyOn(companion, "companionCall").mockImplementation(((action: string, args: { company_url: string }) =>
      Promise.resolve(action === "companySearch" ? { companies: [] } : about(args.company_url, args.company_url.includes("maju-foods-berhad") ? "Shah Alam" : "Ipoh"))) as never);
    const reads = () => read.mock.calls.filter((c) => c[0] === "companyAbout").map((c) => (c[1] as { company_url: string }).company_url);
    renderWithClient(<LeadCompanyChoice lead={lead} permissions={[...ALL]} onLinked={vi.fn()} />);
    const form = await screen.findByRole("form", { name: "New company" });
    const box = within(form).getByLabelText("LinkedIn page");
    fireEvent.change(box, { target: { value: "linkedin.com/company/maju" } });
    fireEvent.change(box, { target: { value: "linkedin.com/company/maju-foods" } }); // typed on: no read of the first
    await waitFor(() => { expect(within(form).getByLabelText<HTMLInputElement>("City").value).toBe("Ipoh"); });
    expect(reads()).toEqual([page]);
    fireEvent.change(box, { target: { value: "linkedin.com/company/maju-foods-berhad" } });
    await waitFor(() => { expect(within(form).getByLabelText<HTMLInputElement>("City").value, "the earlier page's city replaced").toBe("Shah Alam"); });
    fireEvent.change(within(form).getByLabelText("City"), { target: { value: "Klang" } });
    fireEvent.change(box, { target: { value: "linkedin.com/company/maju-foods" } });
    await waitFor(() => { expect(reads()).toHaveLength(3); });
    await new Promise((r) => { setTimeout(r, 50); });
    expect(within(form).getByLabelText<HTMLInputElement>("City").value, "what the person typed stays").toBe("Klang");
  });

  it("lets a corrected page's read replace the place a first page filled, a guess kept with it included (1.240.0)", async () => {
    serve({ mandatory: ["city", "country"] });
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version: "1.18.1" });
    vi.spyOn(companion, "companionCall").mockImplementation(((action: string, args: { company_url: string }) => Promise.resolve(action === "companySearch"
      ? { companies: [] }
      : { company_url: args.company_url, name: "Bluewater Logistics", industry: "", size: "", website: "", about: "",
        headquarters: args.company_url.includes("bluewater-ca") ? "Toronto, Ontario" : "Austin, TX" })) as never);
    const inUS = { ...lead, companyName: "Bluewater Logistics", location: "Austin, Texas, United States" }; // guessed US
    renderWithClient(<LeadCompanyChoice lead={inUS} permissions={[...ALL]} onLinked={vi.fn()} />);
    const form = await screen.findByRole("form", { name: "New company" });
    const city = () => within(form).getByLabelText<HTMLInputElement>("City").value;
    const country = () => within(form).getByLabelText<HTMLInputElement>("Country (2-letter code)").value;
    fireEvent.change(within(form).getByLabelText("LinkedIn page"), { target: { value: "linkedin.com/company/bluewater" } }); // the wrong page
    await waitFor(() => { expect(city()).toBe("Austin"); });
    expect(country(), "the guess kept beside Austin, TX").toBe("US");
    fireEvent.change(within(form).getByLabelText("LinkedIn page"), { target: { value: "linkedin.com/company/bluewater-ca" } }); // corrected
    await waitFor(() => { expect(city(), "the first page's city replaced").toBe("Toronto"); });
    expect(country(), "and its country: not kept as if typed").toBe("");
  });

  it("asks for nothing more when the agency made no company field mandatory", async () => {
    serve();
    show();
    const form = await screen.findByRole("form", { name: "New company" });
    await waitFor(() => { expect(within(form).queryByLabelText("Country (2-letter code)")).toBeNull(); });
  });
});
