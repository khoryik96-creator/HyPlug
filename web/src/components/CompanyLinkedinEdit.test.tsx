// Edit company, for a company HyPlug has without its LinkedIn page: looked for
// by name as Add company does, the page picked filling only the empty boxes.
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

const client: Company = {
  ownerId: null, ownerName: null,
  id: "comp_nw", version: 3, name: "Northwind Trading Sdn Bhd", type: "client", category: null, linkedinUrl: null,
  website: "https://northwind.example.com", industry: null, size: null, phone: null, address: null, city: null, country: null, registrationNumber: null,
  about: null, createdAt: "2026-12-15T00:00:00Z", updatedAt: "2026-12-15T00:00:00Z",
};
const northwind = "https://www.linkedin.com/company/northwind-trading/";
const bluewater = "https://www.linkedin.com/company/bluewater-logistics/";
const found = [
  { url: northwind, name: "Northwind Trading", subtitle: "Wholesale · Shah Alam, Selangor" },
  { url: bluewater, name: "Bluewater Logistics", subtitle: "Freight · Singapore" },
];
const abouts: Record<string, object> = {
  [northwind]: { company_url: northwind, name: "Northwind Trading", industry: "Wholesale", size: "201-500 employees",
    website: "https://www.northwind-group.example.com", headquarters: "Shah Alam, Selangor", about: "Trades in tea." },
  [bluewater]: { company_url: bluewater, name: "Bluewater Logistics", industry: "Freight", size: "11-50 employees",
    website: "https://bluewater.example.com", headquarters: "Singapore", about: "" },
};

type Answer = { result?: unknown; error?: string } | null;
/** The companion, as LinkedIn answers for the two companies above (over: another answer to one action). */
const companion = (over: Record<string, (args: Record<string, unknown>) => Answer> = {}, version = "1.25.4") => {
  const fake = fakeCompanion((action, args) => over[action]?.(args) ?? (action === "companySearch" ? { result: { companies: found } }
    : action === "companyAbout" ? { result: abouts[String(args.company_url)] } : { result: true }), version);
  stopCompanion = fake.stop;
  return fake;
};
/** The companies in HyPlug with the page asked for. */
const withPages = (owners: { id: string; name: string }[] = []) => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/companies"
  ? ok({ items: owners.map((o) => ({ ...client, ...o })) })
  : ok({ items: [], version: 1 }))) as never);

const edit = (over: Partial<Company> = {}) => { renderWithClient(<CompanyForm company={{ ...client, ...over }} onDone={vi.fn()} />); };
const change = (label: string, value: string) => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); };
const values = (...labels: string[]) => labels.map((l) => screen.getByLabelText<HTMLInputElement>(l).value);
const press = (name: string) => { fireEvent.click(screen.getByRole("button", { name })); };
const find = async () => {
  await screen.findByLabelText("Find on LinkedIn");
  press("Find");
  return await screen.findByRole("list", { name: "Found on LinkedIn" });
};
const pick = (list: HTMLElement, name: RegExp) => { fireEvent.click(within(list).getByRole("button", { name })); };
const line = () => screen.queryByRole("status")?.textContent;
const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });

describe("Edit company: Find on LinkedIn", () => {
  it("leads the form of a company without a page, with its name, and searches only when asked", async () => {
    const fake = companion();
    withPages();
    edit();
    const box = await screen.findByLabelText<HTMLInputElement>("Find on LinkedIn");
    expect(screen.getByRole("form", { name: "Edit company" }).querySelector("input, select, textarea"), "the form's first field").toBe(box);
    expect(box.value).toBe("Northwind Trading Sdn Bhd");
    await wait(700);
    expect(fake.asked, "nothing asked of LinkedIn by itself").toEqual([]);
    const patch = vi.spyOn(api, "PATCH");
    fireEvent.keyDown(box, { key: "Enter" });
    await screen.findByRole("list", { name: "Found on LinkedIn" });
    expect(fake.asked[0]).toMatchObject({ action: "companySearch", args: { name: "Northwind Trading Sdn Bhd" } });
    expect(patch, "Enter finds, it does not save").not.toHaveBeenCalled();
  });

  it("the page picked is read by itself, fills only the empty boxes, says so, and is kept by Save alone", async () => {
    companion();
    withPages();
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(client));
    edit();
    pick(await find(), /Northwind Trading/);
    await waitFor(() => { expect(line()).toBe("Filled in from LinkedIn: size, about, city and country. Save to keep it. LinkedIn says something else for website: left as it is. “Update from LinkedIn” replaces it."); });
    expect(values("Name", "LinkedIn page", "Website", "Size", "City", "Country", "About"))
      .toEqual(["Northwind Trading Sdn Bhd", northwind, "https://northwind.example.com", "large", "Shah Alam", "MY", "Trades in tea."]);
    expect(patch).not.toHaveBeenCalled();
    press("Save");
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({ version: 3, name: "Northwind Trading Sdn Bhd", linkedinUrl: northwind, website: "https://northwind.example.com", size: "large", city: "Shah Alam", country: "MY" });
  });

  it("nothing that stands there is replaced; Update from LinkedIn then does it, on a click", async () => {
    companion();
    withPages();
    edit({ size: "small", about: "Our client since 2020.", city: "Klang", country: "MY" });
    pick(await find(), /Northwind Trading/);
    await waitFor(() => { expect(line()).toBe("Its LinkedIn page is in; nothing else was filled in. Save to keep it. LinkedIn says something else for size, website, about and city: left as they are. “Update from LinkedIn” replaces them."); });
    expect(values("Website", "Size", "City", "Country", "About")).toEqual(["https://northwind.example.com", "small", "Klang", "MY", "Our client since 2020."]);
    press("Update from LinkedIn");
    await waitFor(() => { expect(line()).toContain("Updated from LinkedIn: size, website, about, city."); });
    expect(values("Name", "Website", "Size", "City")).toEqual(["Northwind Trading Sdn Bhd", "https://www.northwind-group.example.com", "large", "Shah Alam"]);
  });

  it("another one picked replaces what the first filled in, never what stood there or was typed", async () => {
    companion();
    withPages();
    edit();
    const list = await find();
    pick(list, /Northwind Trading/);
    await waitFor(() => { expect(values("City")).toEqual(["Shah Alam"]); });
    change("Name", "Northwind Trading (KL)"); // the companies found stay to pick from
    change("About", "Tea and coffee.");
    press("Update from LinkedIn"); // of the wrong company: the website that stood there comes back
    await waitFor(() => { expect(values("Website")).toEqual(["https://www.northwind-group.example.com"]); });
    change("About", "Tea, coffee and spices.");
    pick(list, /Bluewater/);
    expect(values("Website", "Size", "City", "Country"), "at once, whatever LinkedIn answers").toEqual(["https://northwind.example.com", "", "", ""]);
    await waitFor(() => { expect(values("City")).toEqual(["Singapore"]); });
    expect(values("Name", "LinkedIn page", "Website", "Size", "Country", "About"))
      .toEqual(["Northwind Trading (KL)", bluewater, "https://northwind.example.com", "small", "SG", "Tea, coffee and spices."]);
  });

  it("the page picked taken out again takes along what it filled in", async () => {
    companion();
    withPages();
    edit();
    pick(await find(), /Northwind Trading/);
    await waitFor(() => { expect(values("Size")).toEqual(["large"]); });
    change("LinkedIn page", `${northwind}about/`);
    expect(values("Size"), "still the same page").toEqual(["large"]);
    change("LinkedIn page", "");
    expect(values("Website", "Size", "City", "Country", "About")).toEqual(["https://northwind.example.com", "", "", "", ""]);
  });

  it("after an update that was stopped, another page put in the box: the next update fills what was taken out, not what was typed", async () => {
    let answers = 0;
    companion({ companyAbout: (args) => (answers++ === 1 ? null : { result: abouts[String(args.company_url)] }) });
    withPages();
    edit();
    pick(await find(), /Northwind Trading/);
    await waitFor(() => { expect(values("City")).toEqual(["Shah Alam"]); });
    press("Update from LinkedIn");
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    change("Size", "medium");
    change("LinkedIn page", bluewater);
    expect(values("Size", "City", "Country")).toEqual(["medium", "", ""]);
    fireEvent.click(await screen.findByRole("button", { name: "Update from LinkedIn" }));
    await waitFor(() => { expect(line()).toContain("Updated from LinkedIn: website, city, country."); });
    expect(values("Size", "City", "Country")).toEqual(["medium", "Singapore", "SG"]);
  });

  it("while the page picked is read, says to wait before saving", async () => {
    const fake = companion({ companyAbout: () => null });
    withPages();
    edit();
    pick(await find(), /Northwind Trading/);
    const said = "Filling in the empty boxes: wait for it before you save.";
    expect(await screen.findByText(said)).toBeTruthy();
    await waitFor(() => { expect(fake.asked.at(-1)?.action).toBe("companyAbout"); });
    fake.reply(fake.asked.at(-1)?.id ?? "", { result: abouts[northwind] });
    await waitFor(() => { expect(values("City")).toEqual(["Shah Alam"]); });
    expect(screen.queryByText(said)).toBeNull();
    press("Update from LinkedIn");
    await screen.findByRole("button", { name: "Stop" });
    expect(screen.queryByText(said), "an update fills more than the empty ones").toBeNull();
  });

  it("a city that stands there gets no country from elsewhere", async () => {
    companion();
    withPages();
    edit({ city: "Klang" });
    pick(await find(), /Bluewater/);
    await waitFor(() => { expect(line()).toContain("LinkedIn says something else for website and city"); });
    expect(values("City", "Country"), "never Klang, Singapore").toEqual(["Klang", ""]);
  });

  it("what is typed while the page is read stays, also when it is tried again", async () => {
    let answers = 0;
    const fake = companion({ companyAbout: () => (answers++ === 0 ? { error: "LinkedIn did not finish loading. Check again." } : null) });
    withPages();
    edit();
    pick(await find(), /Northwind Trading/);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => { expect(fake.asked.filter((a) => a.action === "companyAbout")).toHaveLength(2); });
    change("Size", "small");
    fake.reply(fake.asked.at(-1)?.id ?? "", { result: abouts[northwind] });
    await waitFor(() => { expect(values("City")).toEqual(["Shah Alam"]); });
    expect(values("Size", "Website"), "tried again, it still replaces nothing").toEqual(["small", "https://northwind.example.com"]);
  });

  it("comes when the page of a company that had one is emptied, and stays", async () => {
    companion();
    withPages();
    edit({ linkedinUrl: bluewater });
    await screen.findByRole("button", { name: "Update from LinkedIn" });
    expect(screen.queryByLabelText("Find on LinkedIn"), "a right page: today's form").toBeNull();
    change("LinkedIn page", "");
    pick(await find(), /Northwind Trading/);
    expect(values("LinkedIn page")).toEqual([northwind]);
    expect(screen.getByLabelText("Find on LinkedIn")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Found on LinkedIn" }), "to pick another").toBeTruthy();
  });

  it("comes for a company whose saved link is no company page, which the one picked replaces", async () => {
    companion();
    withPages();
    edit({ linkedinUrl: "https://www.linkedin.com/in/someone/" });
    pick(await find(), /Northwind Trading/);
    expect(values("LinkedIn page")).toEqual([northwind]);
  });

  it("warns when another company in HyPlug has the page picked, and does not save", async () => {
    companion();
    withPages([{ id: "comp_old", name: "Northwind (KL)" }]);
    edit();
    pick(await find(), /Northwind Trading/);
    expect((await screen.findByRole("alert")).textContent).toContain("Northwind (KL) in HyPlug has this LinkedIn page");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    await waitFor(() => { expect(values("City")).toEqual(["Shah Alam"]); });
    expect(line(), "not told to save what cannot be saved").toBeUndefined();
  });

  it("nothing found, or failed: the way on is pasting its page, the cursor in its box", async () => {
    let answers = 0;
    companion({ companySearch: () => (answers++ === 0 ? { result: { companies: [] } } : { error: "LinkedIn did not finish loading. Check again." }) });
    withPages();
    edit();
    await screen.findByLabelText("Find on LinkedIn");
    for (const said of ["LinkedIn found no company by this name.", "LinkedIn could not look this company up just now."]) {
      press("Find");
      expect((await screen.findByText(said)).closest(".by-hand")?.textContent).toContain("You can paste its LinkedIn page instead.");
      expect(screen.queryByRole("button", { name: "Fill it in by hand" })).toBeNull();
      press("Paste its page");
      expect(document.activeElement).toBe(screen.getByLabelText("LinkedIn page"));
      expect(screen.queryByText(said)).toBeNull();
    }
    expect(values("Name"), "its name is not touched").toEqual(["Northwind Trading Sdn Bhd"]);
  });

  it("no companion, or one too old: one quiet line with the way to it", async () => {
    withPages();
    edit();
    const link = await screen.findByRole("link", { name: "set up the LinkedIn companion" }, { timeout: 3000 });
    expect(link.getAttribute("href")).toBe("#/companion");
    expect(link.closest("p")?.classList.contains("muted")).toBe(true);
    expect(document.querySelector(".by-hand"), "nothing that shouts").toBeNull();
    change("LinkedIn page", northwind);
    expect(document.querySelectorAll("a[href='#/companion']"), "said once").toHaveLength(1);
    cleanup();
    companion({}, "1.5.0");
    edit();
    expect(await screen.findByRole("link", { name: "update the LinkedIn companion" })).toBeTruthy();
    expect(screen.queryByRole("note")).toBeNull();
  });
});
