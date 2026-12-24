import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Company } from "../api/client";
import { failure, fakeCompanion, invalidField, ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { CompanyForm } from "./CompanyForm";
import { companyPage, sizeFromLinkedin } from "./linkedinCompany";

let stopCompanion = () => {};
afterEach(() => {
  stopCompanion();
  cleanup();
  vi.restoreAllMocks();
});

const company: Company = {
  ownerId: null, ownerName: null,
  id: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 2, name: "Maybank", type: "client", category: null, linkedinUrl: null,
  website: "https://maybank.com", industry: "Financial Services", size: "enterprise", phone: null, address: null,
  city: "Kuala Lumpur", country: "MY", registrationNumber: null, about: null,
  createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
};

/** The companies in HyPlug with a LinkedIn page (none by default), as the check before saving asks for them. */
const withPages = (owners: { id: string; name: string }[] = []) => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/companies"
  ? ok({ items: owners.map((o) => ({ ...company, ...o })) })
  : ok({ items: [], version: 1 }))) as never);

const change = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

describe("company form", () => {
  it("marks the fields the agency made mandatory", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/settings/fields"
      ? ok(testFieldSettings([{ form: "company", field: "website" }, { form: "company", field: "industry" }, { form: "contact", field: "phone" }]))
      : ok({ items: [], version: 1 }))) as never);
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    expect(await screen.findByLabelText("Website *")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Industries *" }).getAttribute("aria-required")).toBe("true");
    expect(screen.getByLabelText("Phone"), "a contact's mandatory phone is not a company's").toBeTruthy();
  });

  it("says under the field what the save refused about the industries, whichever part of them it was", async () => {
    withPages();
    const post = vi.spyOn(api, "POST");
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("Name", "Northwind Trading Sdn Bhd");
    for (const [field, message] of [["industry", "is mandatory in your company's settings"], ["industrySelections.ids", "retired categories cannot be newly selected"]] as const) {
      post.mockResolvedValue(invalidField(field, message));
      fireEvent.click(screen.getByRole("button", { name: "Add company" }));
      await waitFor(() => { expect(screen.getByRole("combobox", { name: /^Industries/, description: message }).getAttribute("aria-invalid")).toBe("true"); });
      expect(screen.queryByText(new RegExp(`${field}:`)), "not in technical words at the bottom").toBeNull();
    }
  });

  it("adds a company with every field and hands it back", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(company));
    const onSaved = vi.fn();
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} onSaved={onSaved} />);
    change("Name", " Maybank ");
    change("Website", "maybank.com");
    change("Size", "enterprise");
    change("Country", "MY"); // chosen by name from a dropdown (1.201.0)
    fireEvent.click(screen.getByRole("button", { name: "Add company" }));
    await waitFor(() => { expect(onSaved).toHaveBeenCalledWith(company); });
    expect(sentBody(post)).toMatchObject({ name: "Maybank", type: "client", website: "maybank.com", size: "enterprise", country: "MY", city: null,
      fillFromWebsite: true, nameGuessed: false }); // a typed name stays: the website only suggests
  });

  it("guesses a new company's name from its addresses, and reads its website once saved", async () => {
    withPages();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(company));
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("LinkedIn page", "linkedin.com/company/maju-foods-berhad");
    expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Maju Foods Berhad");
    change("Website", "majufoods.com.my");
    expect(screen.getByLabelText<HTMLInputElement>("Name").value, "LinkedIn keeps its words apart").toBe("Maju Foods Berhad");
    expect(screen.getByText(/Saving reads the website and fills in what is left empty/).textContent).toContain("the company’s own name");
    fireEvent.click(screen.getByRole("button", { name: "Add company" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ name: "Maju Foods Berhad", website: "majufoods.com.my", fillFromWebsite: true, nameGuessed: true });
  });

  it("stops guessing once the name is typed, and reads nothing without a website", async () => {
    withPages();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(company));
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("LinkedIn page", "linkedin.com/company/maju");
    change("Name", "Maju Group");
    change("LinkedIn page", "linkedin.com/company/maju-foods");
    expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Maju Group");
    expect(screen.queryByText(/Saving reads the website/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add company" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).not.toHaveProperty("fillFromWebsite");
  });

  it("asks for a name before sending", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(company));
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Add company" }));
    expect(await screen.findByText("Enter the company's name.")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it("says when the name is taken", async () => {
    vi.spyOn(api, "POST").mockResolvedValue(failure("COMPANY_DUPLICATE_NAME", "Another company already has this name.", { existingCompanyId: company.id }, 409));
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("Name", "Maybank");
    fireEvent.click(screen.getByRole("button", { name: "Add company" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Another company already has this name.");
  });

  it("saves an edit with the version it was opened with", async () => {
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...company, version: 4 }));
    const onDone = vi.fn();
    const { rerender } = renderWithClient(<CompanyForm company={company} onDone={onDone} />);
    rerender(<CompanyForm company={{ ...company, version: 3, phone: "+60 3-2070 8833" }} onDone={onDone} />);
    change("City", "Petaling Jaya");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({ version: 2, city: "Petaling Jaya" });
  });

  it("chooses the country by its name, keeping a code saved before that is no known country (1.201.0)", async () => {
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...company, version: 3 }));
    const onDone = vi.fn();
    renderWithClient(<CompanyForm company={{ ...company, country: "ZZ" }} onDone={onDone} />);
    const country = screen.getByLabelText<HTMLSelectElement>("Country");
    expect(country.tagName).toBe("SELECT");
    expect(country.value).toBe("ZZ");
    expect(screen.getByRole("option", { name: "Malaysia (MY)" })).toBeTruthy();
    change("City", "Petaling Jaya");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({ country: "ZZ", city: "Petaling Jaya" });
  });

  it("saves a number typed without its + with it, Save pressed before the server has read it (review of 1.136.0)", async () => {
    // The server reads it a moment after it is asked; a company's phone is saved as sent.
    vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { number?: string } } }) => {
      if (path !== "/v1/candidates/phone-reading") return Promise.resolve(ok({ lists: [], mandatory: [] }));
      const e164 = init?.params?.query?.number === "60 3-2070 8833" ? "+60320708833" : null;
      return new Promise((answer) => { setTimeout(() => { answer(ok({ e164 })); }, 50); });
    }) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(company));
    const onSaved = vi.fn();
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} onSaved={onSaved} />);
    change("Name", "Maybank");
    change("Phone", "60 3-2070 8833");
    fireEvent.blur(screen.getByLabelText("Phone")); // pressing Save leaves the box…
    fireEvent.click(screen.getByRole("button", { name: "Add company" })); // …and the click saves at once
    await waitFor(() => { expect(onSaved).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ name: "Maybank", phone: "+60 3-2070 8833" }); // not tel:60…, a local number
  });

  it("saves over the industry the AI picked meanwhile, keeping both", async () => {
    const fresh = { ...company, industry: null, industrySelections: { catalogueVersion: 1, ids: [] }, industryPending: true };
    const picked = { ...fresh, version: 3, industry: "Financial Services", industrySelections: { catalogueVersion: 1, ids: ["industry_banking"], primaryId: "industry_banking" }, industryPending: false };
    const patch = vi.spyOn(api, "PATCH")
      .mockResolvedValueOnce(failure("CONFLICT_STALE_VERSION", "Changed by someone else.", undefined, 409))
      .mockResolvedValueOnce(ok({ ...picked, version: 4, city: "Petaling Jaya" }));
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/companies/{companyId}" ? ok(picked) : ok({ lists: [], mandatory: [] }))) as never);
    const onDone = vi.fn();
    renderWithClient(<CompanyForm company={fresh} onDone={onDone} />);
    change("City", "Petaling Jaya");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    expect(patch).toHaveBeenCalledTimes(2);
    const retry = sentBody(patch, 1) as Record<string, unknown>;
    expect(retry).toMatchObject({ version: 3, city: "Petaling Jaya" });
    expect(retry.industrySelections, "the AI's pick stays").toBeUndefined();
    expect("industry" in retry).toBe(false);
  });

  it("still says so when someone else changed more than the industry", async () => {
    const fresh = { ...company, industrySelections: { catalogueVersion: 1, ids: [] } };
    vi.spyOn(api, "PATCH").mockResolvedValue(failure("CONFLICT_STALE_VERSION", "Changed by someone else.", undefined, 409));
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/companies/{companyId}" ? ok({ ...fresh, version: 3, phone: "+60 3-1111 2222" }) : ok({ lists: [], mandatory: [] }))) as never);
    renderWithClient(<CompanyForm company={fresh} onDone={vi.fn()} />);
    change("City", "Petaling Jaya");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Reload their version/)).toBeTruthy();
  });

  it("closes without saving when nothing changed", async () => {
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(company));
    const onDone = vi.fn();
    renderWithClient(<CompanyForm company={company} onDone={onDone} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    expect(patch).not.toHaveBeenCalled();
  });

  it("fills a new company in from its LinkedIn page with the companion, leaving what was typed", async () => {
    const fake = fakeCompanion(() => ({ result: {
      company_url: "https://www.linkedin.com/company/maju-logistik/", name: "Maju Logistik Sdn Bhd", industry: "Truck Transportation",
      size: "51-200 employees", website: "https://maju.example.my", headquarters: "Shah Alam", about: "Trucks across the peninsula.",
    } }));
    stopCompanion = fake.stop;
    withPages();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(company));
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} onSaved={vi.fn()} />);
    change("LinkedIn page", "my.linkedin.com/company/maju-logistik/about");
    change("City", "Klang");
    expect((await screen.findByRole("status")).textContent).toContain("From LinkedIn: name, size, website, about, country.");
    expect(fake.asked[0]).toMatchObject({ action: "companyAbout", args: { company_url: "https://www.linkedin.com/company/maju-logistik/" } });
    expect(screen.getByLabelText<HTMLInputElement>("Name").value, "LinkedIn's name replaces the one guessed from the address").toBe("Maju Logistik Sdn Bhd");
    fireEvent.click(screen.getByRole("button", { name: "Add company" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ name: "Maju Logistik Sdn Bhd", size: "medium", website: "https://maju.example.my", city: "Klang", country: "MY",
      industryHint: "Truck Transportation", about: "Trucks across the peninsula.", fillFromWebsite: true, nameGuessed: false });
    expect((sentBody(post) as { industry?: string }).industry, "LinkedIn's industry is a hint, never one of ours").toBeFalsy();
  });

  it("fills the city and country from LinkedIn's headquarters when they are empty", async () => {
    const fake = fakeCompanion(() => ({ result: {
      company_url: "https://www.linkedin.com/company/maju-logistik/", name: "Maju Logistik Sdn Bhd", industry: "", size: "",
      website: "", headquarters: "Shah Alam, Selangor", about: "",
    } }));
    stopCompanion = fake.stop;
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("LinkedIn page", "linkedin.com/company/maju-logistik");
    expect((await screen.findByRole("status")).textContent).toContain("From LinkedIn: name, city, country.");
    expect(screen.getByLabelText<HTMLInputElement>("City").value).toBe("Shah Alam");
    expect(screen.getByLabelText<HTMLSelectElement>("Country").value, "as a lead's new company gets it").toBe("MY");
  });

  it("says kindly that LinkedIn could not be read, and offers the companion when it is not installed", async () => {
    const fake = fakeCompanion(() => ({ error: "LinkedIn needs a verification check. Nothing was read." }), "1.6.0");
    stopCompanion = fake.stop;
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("LinkedIn page", "linkedin.com/company/maju-logistik");
    expect((await screen.findByText("LinkedIn did not show this company’s page just now.", {}, { timeout: 3000 })).closest(".by-hand")?.textContent)
      .toContain("first sign in to it (or pass its check) in another tab");
    expect(screen.queryByRole("alert"), "nothing in red: they can go on").toBeNull();
    expect(fake.asked.filter((a) => a.action === "companyAbout"), "read by itself, once").toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => { expect(fake.asked.filter((a) => a.action === "companyAbout")).toHaveLength(2); });
    fake.stop();
    cleanup();
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("LinkedIn page", "linkedin.com/company/maju-logistik");
    expect((await screen.findByRole("link", { name: "Set up the companion" }, { timeout: 3000 })).getAttribute("href")).toBe("#/companion");
    expect(document.querySelectorAll(".by-hand"), "said once").toHaveLength(1);
  });
});

describe("Fill in from LinkedIn, by CV Studio's companion rules", () => {
  it("stops the companion's own read, and ignores its late answer", async () => {
    const fake = fakeCompanion((action) => (action === "cancel" ? { result: true } : null)); // the read answers late
    stopCompanion = fake.stop;
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("LinkedIn page", "linkedin.com/company/maju-logistik");
    change("Name", "Typed Co");
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    await waitFor(() => { expect(fake.asked.map((a) => a.action)).toContain("cancel"); });
    const read = fake.asked.find((a) => a.action === "companyAbout");
    expect(fake.asked.find((a) => a.action === "cancel")?.args.operation_id, "this read, not another").toBe(read?.args.operation_id);
    fake.reply(read?.id ?? "", { result: { company_url: "https://www.linkedin.com/company/maju-logistik/", name: "Maju Logistik Sdn Bhd",
      industry: "", size: "51-200 employees", website: "", headquarters: "", about: "" } });
    await new Promise((r) => { setTimeout(r, 20); });
    expect(screen.getByLabelText<HTMLInputElement>("Name").value, "nothing filled after Stop").toBe("Typed Co");
    expect(screen.getByLabelText<HTMLSelectElement>("Size").value).toBe("");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("asks for an update when the companion is older than company reading", async () => {
    const fake = fakeCompanion(() => ({ result: null }), "1.0.0");
    stopCompanion = fake.stop;
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("LinkedIn page", "linkedin.com/company/maju-logistik");
    expect((await screen.findByRole("link", { name: "Update the companion" })).getAttribute("href")).toBe("#/companion");
    expect(screen.queryByRole("button", { name: /from LinkedIn/ })).toBeNull();
  });

  it("a company in HyPlug: Update from LinkedIn, on a click only, replaces what differs and keeps its name", async () => {
    const fake = fakeCompanion(() => ({ result: {
      company_url: "https://www.linkedin.com/company/maju-logistik/", name: "Maju Logistik Sdn Bhd", industry: "Truck Transportation",
      size: "201-500 employees", website: "https://maju.example.my", headquarters: "Shah Alam, Selangor", about: "Trucks across the peninsula.",
    } }));
    stopCompanion = fake.stop;
    withPages();
    renderWithClient(<CompanyForm company={{ ...company, name: "Maju Logistik", linkedinUrl: "https://www.linkedin.com/company/maju-logistik/",
      size: "small", website: "https://old.example.my", city: "Klang" }} onDone={vi.fn()} />);
    const update = await screen.findByRole("button", { name: "Update from LinkedIn" });
    await new Promise((r) => { setTimeout(r, 700); });
    expect(fake.asked.filter((a) => a.action === "companyAbout"), "never read by itself").toHaveLength(0);
    fireEvent.click(update);
    expect((await screen.findByRole("status")).textContent).toContain("Updated from LinkedIn: size, website, about, city. Save to keep it.");
    expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Maju Logistik");
    expect(screen.getByLabelText<HTMLSelectElement>("Size").value).toBe("large");
    expect(screen.getByLabelText<HTMLInputElement>("Website").value).toBe("https://maju.example.my");
    expect(screen.getByLabelText<HTMLInputElement>("City").value).toBe("Shah Alam");
  });

  it("Update from LinkedIn again after the page is corrected: the wrong page's country goes with its city, never Lyon, Malaysia", async () => {
    const pages: Record<string, string> = { "northwind-wrong": "Shah Alam, Selangor", "northwind-trading": "Lyon" };
    const fake = fakeCompanion((_action, args) => {
      const page = Object.keys(pages).find((p) => String(args.company_url).includes(p)) ?? "";
      return { result: { company_url: args.company_url, name: "Northwind Trading", industry: "Wholesale", size: "51-200 employees",
        website: "https://northwind.example.com", headquarters: pages[page], about: "Trading." } };
    });
    stopCompanion = fake.stop;
    withPages();
    renderWithClient(<CompanyForm company={{ ...company, name: "Northwind Trading Sdn Bhd", linkedinUrl: "https://www.linkedin.com/company/northwind-wrong/",
      city: null, country: null }} onDone={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Update from LinkedIn" }));
    await waitFor(() => { expect(screen.getByLabelText<HTMLInputElement>("City").value).toBe("Shah Alam"); });
    expect(screen.getByLabelText<HTMLSelectElement>("Country").value).toBe("MY");

    change("LinkedIn page", "https://www.linkedin.com/company/northwind-trading/");
    fireEvent.click(await screen.findByRole("button", { name: "Update from LinkedIn" }));
    await waitFor(() => { expect(screen.getByLabelText<HTMLInputElement>("City").value).toBe("Lyon"); });
    expect(screen.getByLabelText<HTMLSelectElement>("Country").value, "not Lyon, Malaysia").toBe("");
  });
});

describe("LinkedIn company sizes", () => {
  it("are put in our size bands by their lower figure", () => {
    expect(["1 employee", "2-10 employees", "11-50 employees", "51-200 employees", "501-1,000 employees", "1,001-5,000 employees", "10,001+ employees", "big"]
      .map(sizeFromLinkedin)).toEqual(["micro", "micro", "small", "medium", "large", "enterprise", "enterprise", null]);
    expect(companyPage("my.linkedin.com/company/maju-logistik/about")).toBe("https://www.linkedin.com/company/maju-logistik/");
    expect(companyPage("linkedin.com/in/someone")).toBe("");
    expect(companyPage("https://www.linkedin.com/company/applecrumby%C2%AE"), "a character LinkedIn writes encoded (1.178.1)").toBe("https://www.linkedin.com/company/applecrumby%C2%AE/");
    expect(companyPage("https://www.linkedin.com/company/applecrumby®/"), "or not").toBe("https://www.linkedin.com/company/applecrumby%C2%AE/");
  });
});
