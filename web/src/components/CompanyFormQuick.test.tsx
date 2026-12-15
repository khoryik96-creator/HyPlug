// The job form's Add company (CompanyForm quick, 1.201.0): a search of
// LinkedIn leads it, and the fields LinkedIn does not fill fold away.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Company } from "../api/client";
import { fakeCompanion, invalidField, ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { CompanyForm } from "./CompanyForm";

let stopCompanion = () => {};
afterEach(() => {
  stopCompanion();
  cleanup();
  vi.restoreAllMocks();
});

const found = [
  { url: "https://www.linkedin.com/company/rya-logistik/", name: "Rya Logistik Sdn Bhd", subtitle: "Truck Transportation · Shah Alam, Selangor" },
  { url: "https://www.linkedin.com/company/rya-freight/", name: "Rya Freight Pte Ltd", subtitle: "Freight and Package Transportation · Singapore" },
];
const about = {
  company_url: found[0]?.url, name: "Rya Logistik Sdn Bhd", industry: "Truck Transportation", size: "51-200 employees",
  website: "https://rya-logistik.example.my", headquarters: "Shah Alam, Selangor", about: "Lorries and warehouses.",
};
const saved = { id: "comp_rya", version: 1, name: "Rya Logistik Sdn Bhd", country: "MY" } as Company;

/** The companion answering as LinkedIn would (1.6.0 finds companies by name); what it was asked is kept. */
function companion() {
  const fake = fakeCompanion((action) => (action === "companySearch" ? { result: { companies: found } }
    : action === "companyAbout" ? { result: about } : { result: true }), "1.6.0");
  stopCompanion = fake.stop;
  return fake;
}

const noOtherCompanies = () => vi.spyOn(api, "GET").mockImplementation(((path: string) =>
  Promise.resolve(ok(path === "/v1/companies" ? { items: [], nextCursor: null } : { items: [], version: 1 }))) as never);

describe("Add company from the job form", () => {
  it("leads with a LinkedIn search for the name typed, run as it opens; picking a company fills the rest, country included", async () => {
    const fake = companion();
    noOtherCompanies();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(saved));
    renderWithClient(<CompanyForm company={null} name="rya" quick onDone={vi.fn()} />);
    const search = await screen.findByLabelText<HTMLInputElement>("Search LinkedIn for the company");
    expect(search.value).toBe("rya");
    const form = screen.getByRole("form", { name: "Add company" });
    const controls = [...form.querySelectorAll("input, select, textarea")];
    expect(controls.indexOf(search), "the first box in the form").toBe(0);

    const list = await screen.findByRole("list", { name: "Found on LinkedIn" });
    expect(fake.asked.filter((a) => a.action === "companySearch").map((a) => a.args.name)).toEqual(["rya"]); // once, by itself
    expect(within(list).getByText("Truck Transportation · Shah Alam, Selangor")).toBeTruthy();
    fireEvent.click(within(list).getByRole("button", { name: /Rya Logistik Sdn Bhd/ }));
    expect((await screen.findByRole("status")).textContent).toContain("From LinkedIn:");
    expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Rya Logistik Sdn Bhd");
    expect(screen.getByLabelText<HTMLInputElement>("LinkedIn page").value).toBe(found[0]?.url);
    expect(screen.getByLabelText<HTMLInputElement>("Website").value).toBe("https://rya-logistik.example.my");
    expect(screen.getByLabelText<HTMLSelectElement>("Country").value).toBe("MY");

    expect(within(list).getByRole("button", { name: /Rya Freight Pte Ltd/ }), "still shown, to pick another").toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Search LinkedIn for the company").value).toBe("rya");

    fireEvent.click(screen.getByRole("button", { name: "Add company" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ name: "Rya Logistik Sdn Bhd", linkedinUrl: found[0]?.url, country: "MY", city: "Shah Alam", size: "medium" });
  });

  it("searches LinkedIn again for another name typed in its search bar, with Enter or Search", async () => {
    const fake = companion();
    noOtherCompanies();
    renderWithClient(<CompanyForm company={null} name="rya" quick onDone={vi.fn()} />);
    await screen.findByRole("list", { name: "Found on LinkedIn" });
    const search = screen.getByLabelText("Search LinkedIn for the company");
    fireEvent.change(search, { target: { value: "Rya Freight" } });
    const post = vi.spyOn(api, "POST");
    fireEvent.keyDown(search, { key: "Enter" });
    await waitFor(() => { expect(fake.asked.filter((a) => a.action === "companySearch").map((a) => a.args.name)).toEqual(["rya", "Rya Freight"]); });
    expect(post, "Enter searches, it does not add the company").not.toHaveBeenCalled();
    fireEvent.change(search, { target: { value: "Rya Logistik" } });
    fireEvent.click(await screen.findByRole("button", { name: "Search" }));
    await waitFor(() => { expect(fake.asked.filter((a) => a.action === "companySearch")).toHaveLength(3); });
  });

  it("keeps the short form: industries, phone, city and the rest fold under More details", () => {
    noOtherCompanies();
    renderWithClient(<CompanyForm company={null} name="Rya Logistik" quick onDone={vi.fn()} />);
    const more = screen.getByText("More details").closest("details");
    expect(more?.open).toBe(false);
    for (const label of ["Size", "Phone", "City", "Registration no. (e.g. SSM)", "About"]) {
      expect(more?.contains(screen.getByLabelText(label)), label).toBe(true);
    }
    for (const label of ["Name", "LinkedIn page", "Website", "Country", "Type"]) {
      expect(more?.contains(screen.getByLabelText(label)), label).toBe(false);
    }
    expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Rya Logistik"); // typeable without the companion
  });

  it("shows More details open when a field in it is mandatory, or a save is stopped by one of them", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields"
      ? testFieldSettings([{ form: "company", field: "size" }]) : path === "/v1/companies" ? { items: [], nextCursor: null } : { items: [], version: 1 }))) as never);
    renderWithClient(<CompanyForm company={null} name="Rya Logistik" quick onDone={vi.fn()} />);
    await screen.findByLabelText("Size *");
    expect(screen.getByText("More details").closest("details")?.open, "a mandatory field is not hidden").toBe(true);
    cleanup();
    vi.restoreAllMocks();

    noOtherCompanies();
    vi.spyOn(api, "POST").mockResolvedValue(invalidField("city", "is mandatory in your company's settings"));
    renderWithClient(<CompanyForm company={null} name="Rya Logistik" quick onDone={vi.fn()} />);
    const more = screen.getByText("More details").closest("details");
    expect(more?.open).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Add company" }));
    await screen.findByText("is mandatory in your company's settings");
    expect(more?.open, "why it was not saved is seen").toBe(true);
  });

  it("leaves the full Add company form as it was: no LinkedIn search first, nothing folded", () => {
    noOtherCompanies();
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    expect(screen.queryByText("More details")).toBeNull();
    expect(screen.queryByLabelText("Search LinkedIn for the company")).toBeNull();
  });
});
