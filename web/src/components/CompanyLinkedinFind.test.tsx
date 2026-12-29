import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Company } from "../api/client";
import { fakeCompanion, ok, renderWithClient, sentBody } from "../test-utils";
import { CompanyForm } from "./CompanyForm";

let stopCompanion = () => {};
afterEach(() => {
  stopCompanion();
  cleanup();
  vi.restoreAllMocks();
});

const saved: Company = {
  ownerId: null, ownerName: null,
  id: "comp_new", version: 1, name: "Contoh Berhad", type: "client", category: null, linkedinUrl: "https://www.linkedin.com/company/contoh-berhad/",
  website: null, industry: null, size: null, phone: null, address: null, city: null, country: null, registrationNumber: null, about: null,
  createdAt: "2026-12-15T00:00:00Z", updatedAt: "2026-12-15T00:00:00Z",
};

const found = [
  { url: "https://www.linkedin.com/company/contoh-berhad/", name: "Contoh Berhad", subtitle: "Food and Beverage Manufacturing · Shah Alam, Selangor" },
  { url: "https://www.linkedin.com/company/contoh-digital/", name: "Contoh Digital", subtitle: "IT Services and IT Consulting · Singapore" },
];
const about = {
  company_url: "https://www.linkedin.com/company/contoh-berhad/", name: "Contoh Berhad", industry: "Food and Beverage Manufacturing",
  size: "201-500 employees", website: "https://contoh.example.my", headquarters: "Shah Alam, Selangor", about: "Sauces and snacks.",
};

/** The companion answering as LinkedIn would for "Contoh" (1.6.0 finds companies by name). */
const companion = (version = "1.6.0") => {
  const fake = fakeCompanion((action) => (action === "companySearch" ? { result: { companies: found } }
    : action === "companyAbout" ? { result: about } : { result: true }), version);
  stopCompanion = fake.stop;
  return fake;
};

/** The companies in HyPlug with a LinkedIn page, as the check before saving asks for them. */
const withPages = (owners: { id: string; name: string }[] = []) => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/companies"
  ? ok({ items: owners.map((o) => ({ ...saved, ...o })) })
  : ok({ items: [], version: 1 }))) as never);

const change = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

describe("Add company: Find on LinkedIn", () => {
  it("searches for the name typed, shows what LinkedIn found, and picking one fills the form from its page", async () => {
    const fake = companion();
    withPages();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(saved));
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} onSaved={vi.fn()} />);
    const box = await screen.findByLabelText<HTMLInputElement>("Find on LinkedIn");
    expect(screen.getByRole("form", { name: "Add company" }).querySelector("input, select, textarea"), "the form's first field").toBe(box);
    expect(box.closest(".field")?.classList.contains("full"), "on a row of its own").toBe(true);
    expect(box.value, "empty until a name is typed").toBe("");
    change("Name", "Contoh");
    expect(box.value, "prefilled from the name").toBe("Contoh");
    change("Name", "");
    fireEvent.change(box, { target: { value: "Contoh" } });
    fireEvent.keyDown(box, { key: "Enter" });
    const list = await screen.findByRole("list", { name: "Found on LinkedIn" });
    expect(fake.asked.find((a) => a.action === "companySearch")?.args).toMatchObject({ name: "Contoh" });
    expect(within(list).getByText("Food and Beverage Manufacturing · Shah Alam, Selangor")).toBeTruthy();
    expect(within(list).getByRole("link", { name: "Open Contoh Digital on LinkedIn" }).getAttribute("href")).toBe(found[1]?.url);

    fireEvent.click(within(list).getByRole("button", { name: /Contoh Berhad/ }));
    expect(screen.getByLabelText<HTMLInputElement>("LinkedIn page").value).toBe("https://www.linkedin.com/company/contoh-berhad/");
    expect((await screen.findByRole("status")).textContent).toContain("From LinkedIn: name, size, website, about, city, country.");
    expect(fake.asked.find((a) => a.action === "companyAbout")?.args).toMatchObject({ company_url: "https://www.linkedin.com/company/contoh-berhad/" });
    expect(screen.getByLabelText<HTMLInputElement>("Name").value, "the name of the one picked, none being typed").toBe("Contoh Berhad");
    expect(within(list).getByRole("button", { name: /Contoh Berhad/ }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Add company" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ name: "Contoh Berhad", linkedinUrl: "https://www.linkedin.com/company/contoh-berhad/", website: "https://contoh.example.my",
      size: "large", city: "Shah Alam", country: "MY", industryHint: "Food and Beverage Manufacturing" });
  });

  it("picking another company replaces what the first one filled in, keeping what was typed", async () => {
    const fake = fakeCompanion((action, args) => (action === "companySearch" ? { result: { companies: found } }
      : action === "companyAbout" ? { result: args.company_url === found[1]?.url
        ? { ...about, company_url: found[1]?.url, name: "Contoh Digital", website: "", size: "11-50 employees", headquarters: "Singapore", about: "Apps." }
        : about } : { result: true }), "1.6.0");
    stopCompanion = fake.stop;
    withPages();
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText("Find on LinkedIn"), { target: { value: "Contoh" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    const list = await screen.findByRole("list", { name: "Found on LinkedIn" });
    fireEvent.click(within(list).getByRole("button", { name: /Contoh Berhad/ }));
    await waitFor(() => { expect(screen.getByLabelText<HTMLInputElement>("City").value).toBe("Shah Alam"); });
    change("About", "Our client since 2020.");
    fireEvent.click(within(list).getByRole("button", { name: /Contoh Digital/ }));
    await waitFor(() => { expect(screen.getByLabelText<HTMLInputElement>("City").value).toBe("Singapore"); });
    expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Contoh Digital");
    expect(screen.getByLabelText<HTMLInputElement>("Website").value, "the first one's website goes").toBe("");
    expect(screen.getByLabelText<HTMLSelectElement>("Country").value).toBe("SG");
    expect(screen.getByLabelText<HTMLSelectElement>("Size").value).toBe("small");
    expect(screen.getByLabelText<HTMLTextAreaElement>("About").value, "typed: kept").toBe("Our client since 2020.");
  });

  it("starts from a name typed elsewhere (the job form's company box), which the company picked on LinkedIn replaces", async () => {
    companion();
    withPages();
    renderWithClient(<CompanyForm company={null} name=" Contoh " onDone={vi.fn()} />);
    expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Contoh");
    const box = await screen.findByLabelText<HTMLInputElement>("Find on LinkedIn");
    expect(box.value).toBe("Contoh");
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(within(await screen.findByRole("list", { name: "Found on LinkedIn" })).getByRole("button", { name: /Contoh Berhad/ }));
    expect(screen.getByLabelText<HTMLInputElement>("Name").value, "a few letters typed to search give way to its full name").toBe("Contoh Berhad");
  });

  it("searches another name typed in its box, keeping the name typed in the form, and leaves Enter from adding the company", async () => {
    const fake = companion();
    withPages();
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("Name", "Contoh Holdings");
    const box = await screen.findByLabelText("Find on LinkedIn");
    fireEvent.change(box, { target: { value: "Contoh" } });
    const post = vi.spyOn(api, "POST");
    fireEvent.keyDown(box, { key: "Enter", isComposing: true }); // takes a word typed by its sound (林, as "lin")
    await new Promise((r) => { setTimeout(r, 20); });
    expect(fake.asked.filter((x) => x.action === "companySearch"), "not searched for yet").toEqual([]);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(post, "Enter in the search box finds, it does not add").not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole("list", { name: "Found on LinkedIn" })).getByRole("button", { name: /Contoh Digital/ }));
    expect(fake.asked.find((a) => a.action === "companySearch")?.args).toMatchObject({ name: "Contoh" });
    expect(screen.getByLabelText<HTMLInputElement>("LinkedIn page").value).toBe("https://www.linkedin.com/company/contoh-digital/");
    expect(screen.getByLabelText<HTMLInputElement>("Name").value, "what was typed stays").toBe("Contoh Holdings");
  });

  it("warns when a company in HyPlug has the page picked, and does not add a second", async () => {
    companion();
    withPages([{ id: "comp_old", name: "Contoh Berhad (KL)" }]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(saved));
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("Name", "Contoh");
    fireEvent.click(await screen.findByRole("button", { name: "Find" }));
    fireEvent.click(within(await screen.findByRole("list", { name: "Found on LinkedIn" })).getByRole("button", { name: /Contoh Berhad/ }));
    const warning = await screen.findByText(/Contoh Berhad \(KL\) in HyPlug has this LinkedIn page/);
    expect(within(warning).getByRole("link", { name: "Open Contoh Berhad (KL) ↗" }).getAttribute("href")).toBe("#/companies/comp_old");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add company" }).disabled).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });

  it("keeps the warning for the page picked last when the check for one picked before answers late", async () => {
    companion();
    let freeAnswer: (v: unknown) => void = () => {};
    vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { linkedinCompany?: string } } }) => {
      if (path !== "/v1/companies") return Promise.resolve(ok({ items: [], version: 1 }));
      if (init?.params?.query?.linkedinCompany === "contoh-digital") return new Promise((resolve) => { freeAnswer = resolve; });
      return Promise.resolve(ok({ items: [{ ...saved, id: "comp_old", name: "Contoh Berhad (KL)" }] }));
    }) as never);
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("Name", "Contoh");
    fireEvent.click(await screen.findByRole("button", { name: "Find" }));
    const list = await screen.findByRole("list", { name: "Found on LinkedIn" });
    fireEvent.click(within(list).getByRole("button", { name: /Contoh Digital/ })); // its check is slow
    fireEvent.click(within(list).getByRole("button", { name: /Contoh Berhad/ })); // taken
    await screen.findByText(/Contoh Berhad \(KL\) in HyPlug has this LinkedIn page/);
    freeAnswer(ok({ items: [] })); // Contoh Digital's answer, late: no company has it
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText(/Contoh Berhad \(KL\) in HyPlug has this LinkedIn page/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add company" }).disabled).toBe(true);
  });

  it("checks a pasted page too before saving", async () => {
    withPages([{ id: "comp_old", name: "Contoh Berhad (KL)" }]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(saved));
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("Name", "Contoh");
    change("LinkedIn page", "linkedin.com/company/contoh-berhad");
    fireEvent.click(screen.getByRole("button", { name: "Add company" }));
    expect(await screen.findByText(/Contoh Berhad \(KL\) in HyPlug has this LinkedIn page/)).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    change("LinkedIn page", "");
    fireEvent.click(screen.getByRole("button", { name: "Add company" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
  });

  it("says the companion is needed when it is not in this browser, and the page can still be pasted", async () => {
    withPages();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(saved));
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} onSaved={vi.fn()} />);
    const note = await screen.findByRole("note", {}, { timeout: 3000 });
    expect(note.textContent).toContain("Finding a company on LinkedIn needs the HyPlug LinkedIn companion in this browser. You can fill it in by hand.");
    expect(within(note).getByRole("link", { name: "Set up the companion" }).getAttribute("href")).toBe("#/companion");
    fireEvent.click(within(note).getByRole("button", { name: "Fill it in by hand" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    expect(screen.queryByRole("note"), "said, and gone once they go on").toBeNull();
    expect(screen.queryByLabelText("Find on LinkedIn")).toBeNull();
    change("Name", "Contoh Berhad");
    change("LinkedIn page", "linkedin.com/company/contoh-berhad");
    fireEvent.click(screen.getByRole("button", { name: "Add company" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ linkedinUrl: "linkedin.com/company/contoh-berhad" });
  });

  it("asks for a newer companion when this one cannot search, and is not offered on a company that has its page", async () => {
    companion("1.5.0");
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    expect((await screen.findByRole("note")).textContent).toContain("needs a newer version of the HyPlug LinkedIn companion");
    expect(screen.getByRole("link", { name: "Update the companion" })).toBeTruthy();
    cleanup();
    renderWithClient(<CompanyForm company={saved} onDone={vi.fn()} />);
    await new Promise((r) => { setTimeout(r, 30); });
    expect(screen.queryByText(/Find on LinkedIn/)).toBeNull();
  });
});
