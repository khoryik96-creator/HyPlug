// The Waiting list's companies (1.271.0): their category, LinkedIn page and
// files, narrowing to one category or those without a page, and editing them.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { fakeCompanion, renderWithClient } from "../../test-utils";
import {
  BLUEWATER_ABOUT, BLUEWATER_FOUND, box, companies, companyRecord, dialogsWork, field, goes, making, NO_PAGE, press, queries, record, serve, sent, SIGNED, type WaitingRecord,
} from "./waitingFixtures";
import { edit } from "./waitingEditFixtures";
import { WaitingList } from "./WaitingList";

beforeAll(dialogsWork);
let stopCompanion: (() => void) | undefined;
afterEach(() => {
  cleanup();
  stopCompanion?.();
  stopCompanion = undefined;
  vi.restoreAllMocks();
});

const show = async () => {
  renderWithClient(<WaitingList running={false} holding />);
  fireEvent.click(await screen.findByRole("tab", { name: "Companies 2" }));
};
const both = () => companies([SIGNED, NO_PAGE], { matched: 25 });

describe("companies waiting", () => {
  it("shows the category each goes in with, its LinkedIn page and how many files", async () => {
    serve(both);
    await show();
    const row = (await screen.findByRole("button", { name: SIGNED.name })).closest("tr") as HTMLElement;
    await within(row).findByText("Signed client");
    expect([...row.querySelectorAll("td[data-head]")].map((td) => `${td.getAttribute("data-head") ?? ""}: ${td.textContent}`)).toEqual([
      "Category and files: Signed client3 files", "LinkedIn page: northwind-trading", "Industry and location: WholesalePetaling Jaya, Selangor", "Website and phone: northwind.example"]);
    expect(within(row).getByRole("link", { name: "northwind-trading" }).getAttribute("href")).toBe("https://www.linkedin.com/company/northwind-trading/");
    const other = screen.getByRole("button", { name: NO_PAGE.name }).closest("tr") as HTMLElement;
    expect(within(other).getByText("VIP client")).toBeTruthy();
    expect(within(other).getByText("None yet")).toBeTruthy();
  });

  it("narrows to a category and to those without a page, and makes live all that match by them", async () => {
    const get = serve(both);
    const post = making({ count: 25, goes: goes({ companies: 25 }) });
    await show();
    const by = within(await screen.findByRole("group", { name: "Companies by category" }));
    await waitFor(() => { expect(by.getAllByRole("button").map((b) => b.textContent)).toEqual(["All 2", "Signed client 4", "VIP client 1", "No category 20"]); });
    await press("Signed client 4");
    await press("No LinkedIn page 21");
    await waitFor(() => { expect(by.getAllByRole("button")[0]?.textContent, "all of those without a page").toBe("All 25"); });
    await waitFor(() => { expect(queries(get)).toContainEqual({ entity: "companies", category: "signed_client", linkedin: "none" }); });
    await waitFor(() => { expect(screen.getByRole("table").parentElement?.getAttribute("aria-busy")).toBe("false"); });
    fireEvent.click(await box(`Select ${SIGNED.name}`));
    await press("Select all 25 that match");
    fireEvent.click(within(screen.getByRole("group", { name: "Ticked" })).getByRole("button", { name: "Make live" }));
    await screen.findByRole("dialog", { name: "Make 25 companies live?" });
    await waitFor(() => { expect(sent(post, "make-live/check")).toEqual([{ entity: "companies", match: { category: "signed_client", linkedin: "none", matched: 25 } }]); });
  });

  it("keeps the category chosen in sight once its last has gone live", async () => {
    let last = true;
    serve((q) => (q.entity !== "companies" ? companies([]) : last ? both() : companies([], { companies: { categories: [{ category: "none", count: 20 }], noLinkedin: 0 } })));
    await show();
    await screen.findByRole("button", { name: "Signed client 4" });
    last = false;
    await press("Signed client 4");
    expect((await screen.findByRole("button", { name: "Signed client 0" })).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("group", { name: "Companies by LinkedIn page" })).toBeNull();
  });

  const open = async (r: WaitingRecord) => {
    serve(() => companies([r.item]), () => r);
    await show();
    await press(r.item.name);
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => { expect(within(dialog).queryByText("Loading…")).toBeNull(); });
    return within(dialog);
  };

  it("opens with its files and where each goes, and what Make live does to the one in HyPlug", async () => {
    const dialog = await open(companyRecord(SIGNED, {}, { inHyplug: { id: "comp_01macb0000000000000000000m", by: "linkedin" }, files: [
      { name: "Signed Agreement 2025.pdf", section: "terms", sizeBytes: 245_000 }, { name: "Benefits.pdf", section: "benefits", sizeBytes: 90_000 }, { name: "Profile.pptx", section: "other", sizeBytes: 5_000_000 }] }));
    expect(within(dialog.getByRole("list", { name: "Files that come with it" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Signed Agreement 2025.pdf 239 KB · goes under Terms of business", "Benefits.pdf 88 KB · goes under Benefits", "Profile.pptx 4.8 MB · goes under Other files"]);
    expect(dialog.getByRole("link", { name: "Already in HyPlug" }).parentElement?.textContent).toBe(
      "Already in HyPlug (same LinkedIn page). Make live uses the one in HyPlug: only its empty fields are filled in, and JobAdder’s files are added.");
  });

  it("opens a contact, a job or a placement with its files and where they go (1.303.0)", async () => {
    const files: WaitingRecord["files"] = [{ name: "Signed terms.pdf", section: "files", sizeBytes: 245_000 }];
    const contact = await open(record({ item: { ...NO_PAGE, entity: "contacts", name: "Dana Lim", category: null, bucket: "keep" }, inHyplug: { id: "cont_01macb0000000000000000000m", by: "email" }, files }));
    const said = (d: typeof contact) => within(d.getByRole("list", { name: "Files that come with it" })).getByRole("listitem").textContent;
    expect(said(contact)).toBe("Signed terms.pdf 239 KB · goes under Files");
    expect(contact.getByRole("link", { name: "Already in HyPlug" }).parentElement?.textContent).toBe(
      "Already in HyPlug (same email). Make live uses the one in HyPlug and changes nothing in it, but adds JobAdder’s files.");
    cleanup();
    expect(said(await open(record({ item: { ...NO_PAGE, entity: "jobs", name: "Driver", category: null }, files })))).toBe("Signed terms.pdf 239 KB · goes under Job details, Other files");
    cleanup();
    expect(said(await open(record({ item: { ...NO_PAGE, entity: "placements", name: "Aina Musa", category: null }, files })))).toBe("Signed terms.pdf 239 KB · goes under the placement’s Files");
  });

  it("says when there is no category or page, and what a changed category was read from", async () => {
    const dialog = await open(record({ item: { ...NO_PAGE, category: null }, editedAt: "2026-12-22T04:00:00Z", editable: [
      field("category", null, { sent: "signed_client", sentShown: "Signed Agreement.pdf", changed: true }), field("country", "SG", { sent: "MY", changed: true }), field("size", "small", { changed: true, sent: null }),
      field("about", "Ours.", { sent: "Theirs.", changed: true })] }));
    expect(dialog.getByText("None: press Edit to choose one")).toBeTruthy();
    expect(dialog.getByText("None: press Edit to find it on LinkedIn")).toBeTruthy();
    expect([...dialog.getByLabelText("Changed here").children].map((c) => c.textContent)).toEqual(["CategoryEmptied · JobAdder sent: Signed Agreement.pdf (read as Signed client)",
      "CountrySingapore (SG) · JobAdder sent: Malaysia (MY)", "Size11–50 people · JobAdder sent nothing", "AboutAnother text"]);
  });
});

describe("editing a waiting company", () => {
  it("chooses its category, size and country from HyPlug's own lists", async () => {
    const form = await edit(companyRecord(SIGNED));
    const words = (label: string) => [...form.box(label).querySelectorAll("option")].map((o) => o.textContent);
    await waitFor(() => { expect(words("Category")).toEqual(["None", "Signed client", "Prospective client", "VIP client"]); });
    expect(words("Size")[1]).toBe("1–10 people");
    expect(words("Country")).toContain("Singapore (SG)");
    form.type("Category", "vip_client");
    form.type("Size", "large");
    form.type("Country", "SG");
    form.save();
    await waitFor(() => { expect(form.sent()).toEqual([{ version: 3, set: [{ field: "category", value: "vip_client" }, { field: "size", value: "large" }, { field: "country", value: "SG" }] }]); });
  });

  it("finds its LinkedIn page by the name, and fills in what is empty from it", async () => {
    const fake = fakeCompanion((action) => (action === "companySearch" ? { result: { companies: [BLUEWATER_FOUND, { url: "https://www.linkedin.com/company/bluewater-asia/", name: "Bluewater Asia", subtitle: "" }] } }
      : action === "companyAbout" ? { result: BLUEWATER_ABOUT } : { result: true }), "1.26.0");
    stopCompanion = fake.stop;
    const form = await edit(companyRecord(NO_PAGE, { phone: "+60 3-5555 1102" }));
    fireEvent.click(await within(form.dialog).findByRole("button", { name: "Find on LinkedIn" }));
    fireEvent.click(await within(form.dialog).findByRole("button", { name: /^Bluewater Logistics/ }));
    expect(await within(form.dialog).findByText("Filled in from LinkedIn: website, industry, size, city, country and about. Save to keep it.", undefined, { timeout: 3000 })).toBeTruthy();
    expect(form.box("City").value).toBe("Klang");
    form.save();
    await waitFor(() => { expect(form.sent()).toEqual([{ version: 3, set: [
      { field: "website", value: "https://www.bluewater.example" }, { field: "linkedinUrl", value: BLUEWATER_FOUND.url }, { field: "industry", value: BLUEWATER_ABOUT.industry },
      { field: "size", value: "medium" }, { field: "city", value: "Klang" }, { field: "country", value: "MY" }, { field: "about", value: "Moves goods between ports." }] }]); });
  });

  it("takes out what a page filled in when the page is taken out", async () => {
    const fake = fakeCompanion((action) => (action === "companyAbout" ? { result: BLUEWATER_ABOUT } : { result: true }), "1.26.0");
    stopCompanion = fake.stop;
    const form = await edit(companyRecord(NO_PAGE));
    form.type("LinkedIn page", BLUEWATER_FOUND.url);
    await waitFor(() => { expect(form.box("City").value).toBe("Klang"); }, { timeout: 3000 });
    form.type("LinkedIn page", "");
    expect([form.box("City").value, form.box("Website").value, form.box("About").value]).toEqual(["", "", ""]);
    expect(within(form.dialog).queryByText(/Filled in from LinkedIn/)).toBeNull();
  });
});
