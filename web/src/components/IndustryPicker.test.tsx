import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { failure, ok, renderWithClient, testIndustryCatalogue } from "../test-utils";
import { type IndustryChoices, IndustryPicker, IndustrySummary } from "./IndustryPicker";

beforeEach(() => { vi.spyOn(api, "GET").mockResolvedValue(ok({ favourites: {} })); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const EDUCATION: IndustryChoices = { catalogueVersion: 1, ids: ["industry_education"], primaryId: "industry_education" };
const none: IndustryChoices = { catalogueVersion: 1, ids: [] };
const changed = vi.fn();
afterEach(() => { changed.mockReset(); });

function Picker({ start = EDUCATION, legacy = "", error, required = false }: { start?: IndustryChoices | undefined; legacy?: string; error?: string; required?: boolean }) {
  const [value, set] = useState(start);
  return <IndustryPicker value={value} legacy={legacy} error={error} required={required} onChange={(v, label) => { set(v); changed(v, label); }} />;
}
const box = () => screen.getByRole<HTMLInputElement>("combobox", { name: /^Industries/ });
const openList = () => { fireEvent.click(box()); return screen.getByRole("listbox", { name: "Industries" }); };
const type = (value: string) => { fireEvent.change(box(), { target: { value } }); };
const key = (name: string) => fireEvent.keyDown(document.activeElement === document.body ? box() : document.activeElement ?? box(), { key: name });
const option = (name: string | RegExp) => screen.getByRole("option", { name });
const options = () => screen.getAllByRole("option").map((o) => o.textContent);
/** What the form was given last: the choices, and the industry's name in words. */
const given = () => changed.mock.lastCall as [IndustryChoices, string];
const lit = () => document.getElementById(box().getAttribute("aria-activedescendant") ?? "none")?.textContent;
/** The industries as another agency has them. */
const withItems = (ui: ReactNode, items: object[], version = 1) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["industries"], { version, items });
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};

describe("the Industries field of a form", () => {
  it("chooses by typing: the first match is lit, Enter takes it, the list stays open for the next", () => {
    renderWithClient(<Picker />);
    box().focus();
    type("SAP");
    expect([options(), lit()]).toEqual([["Tech – ERP/CRM/HCM/Application Information Technology & Services"], "Tech – ERP/CRM/HCM/Application Information Technology & Services"]);
    key("Enter");
    expect(given()).toEqual([{ catalogueVersion: 1, ids: ["industry_education", "industry_erp"], primaryId: "industry_education" }, "Education"]);
    expect([box().value, box().getAttribute("aria-expanded")]).toEqual(["", "true"]);
    type("no such thing");
    expect(screen.getByText("Nothing by that name. Try another word.")).toBeTruthy();
  });

  it("chooses by opening an industry: the whole of it, or a subindustry; a second press takes it out", () => {
    renderWithClient(<Picker start={none} />);
    openList();
    expect(options()).toEqual(["Education", "Financial Services, closed", "Information Technology & Services, closed"]);
    fireEvent.click(option("Financial Services, closed"));
    expect(options()).toEqual(["Education", "Financial Services, open", "Whole industry", "FSI – Banking", "Information Technology & Services, closed"]);
    expect(changed, "opening one chooses nothing").not.toHaveBeenCalled();
    fireEvent.click(option("FSI – Banking"));
    expect(given()).toEqual([{ catalogueVersion: 1, ids: ["industry_banking"], primaryId: "industry_banking" }, "Financial Services"]);
    fireEvent.click(option("Whole industry"));
    expect(given()[0]).toEqual({ catalogueVersion: 1, ids: ["industry_banking", "industry_bank"], primaryId: "industry_banking" });
    expect(option("FSI – Banking").getAttribute("aria-selected")).toBe("true");
    fireEvent.click(option("FSI – Banking"));
    expect(given(), "the next one becomes the current one").toEqual([{ catalogueVersion: 1, ids: ["industry_bank"], primaryId: "industry_bank" }, "Financial Services"]);
    fireEvent.click(option("Whole industry"));
    expect(given(), "none left").toEqual([{ catalogueVersion: 1, ids: [] }, ""]);
  });

  it("opens an industry by the arrow at its end too, and a double click counts once", () => {
    renderWithClient(<Picker start={none} />);
    openList();
    const arrow = option("Financial Services, closed").parentElement?.querySelector(".industry-turn");
    if (!arrow) throw new Error("no arrow");
    fireEvent.click(arrow, { detail: 1 });
    expect(option("Financial Services, open")).toBeTruthy();
    fireEvent.click(arrow, { detail: 2 });
    expect(option("Financial Services, open"), "still").toBeTruthy();
    fireEvent.click(option("FSI – Banking"), { detail: 1 });
    fireEvent.click(option("FSI – Banking"), { detail: 2 });
    expect(given()[0].ids).toEqual(["industry_banking"]);
    expect(changed).toHaveBeenCalledOnce();
  });

  it("offers no favourite that was retired since", async () => {
    vi.mocked(api.GET).mockResolvedValue(ok({ favourites: { industry: ["industry_erp", "industry_education"] } }));
    withItems(<Picker start={none} />, testIndustryCatalogue().items.map((i) => (i.id === "industry_erp" ? { ...i, retired: true } : i)));
    await waitFor(() => { key("Escape"); fireEvent.click(box()); expect(screen.getByText("★ Your favourites")).toBeTruthy(); });
    expect(options()[0]).toBe("Education whole industry");
    expect(screen.queryByRole("option", { name: /ERP/ })).toBeNull();
  });

  it("offers the person's favourites first, in their order; a star pressed keeps or removes one and chooses nothing", async () => {
    vi.mocked(api.GET).mockResolvedValue(ok({ favourites: { industry: ["industry_erp", "industry_bank"] } }));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ favourites: {} }));
    renderWithClient(<Picker />);
    await waitFor(() => { expect(api.GET).toHaveBeenCalled(); });
    await waitFor(() => { key("Escape"); fireEvent.click(box()); expect(options()[0]).toBe("Tech – ERP/CRM/HCM/Application"); });
    expect(options()[1]).toBe("Financial Services whole industry");
    fireEvent.click(option("Tech – ERP/CRM/HCM/Application"));
    expect(given()[0].ids).toEqual(["industry_education", "industry_erp"]);
    changed.mockReset();
    fireEvent.click(screen.getByLabelText("Remove Tech – ERP/CRM/HCM/Application from your favourites"));
    await waitFor(() => { expect(put).toHaveBeenCalledWith("/v1/me/preferences", { body: { favourites: { industry: ["industry_bank"] } } }); });
    expect(changed).not.toHaveBeenCalled();
    expect(options()[0], "no row moves while the list is open").toBe("✓Tech – ERP/CRM/HCM/Application");
  });

  it("shows each as a chip by its short name, takes one out by its ×, and makes another the current one", () => {
    renderWithClient(<Picker start={{ catalogueVersion: 1, ids: ["industry_education", "industry_erp"], primaryId: "industry_education" }} />);
    expect(screen.getByText("Education").parentElement?.textContent).toBe("Education Current");
    fireEvent.click(screen.getByRole("button", { name: "Tech – ERP/CRM/HCM/Application" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Make current" }));
    expect(given()).toEqual([{ catalogueVersion: 1, ids: ["industry_education", "industry_erp"], primaryId: "industry_erp" }, "Information Technology & Services"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Tech – ERP/CRM/HCM/Application" }));
    expect(given()).toEqual([EDUCATION, "Education"]);
    expect(screen.queryByText("Current"), "the only one needs no word").toBeNull();
    expect(screen.getByText("Tech – ERP/CRM/HCM/Application removed"), "said to a screen reader").toBeTruthy();
  });

  it("takes the last one out with Backspace, marked first", () => {
    renderWithClient(<Picker />);
    box().focus();
    key("Backspace");
    expect(changed).not.toHaveBeenCalled();
    expect(screen.getByText("Press Backspace again to remove Education")).toBeTruthy();
    key("Backspace");
    expect(given()).toEqual([{ catalogueVersion: 1, ids: [] }, ""]);
  });

  it("takes nothing out while Backspace is still held down from clearing the text, nor once something else is typed", () => {
    renderWithClient(<Picker />);
    box().focus();
    type("bankk");
    type("");
    for (let i = 0; i < 6; i++) fireEvent.keyDown(box(), { key: "Backspace", repeat: true });
    expect(changed).not.toHaveBeenCalled();
    key("Backspace"); // marked
    type("b");
    type("");
    key("Backspace"); // marked anew
    expect(changed).not.toHaveBeenCalled();
  });

  it("leaves an input method its own Enter and Escape", () => {
    const heard = vi.fn();
    renderWithClient(<div onKeyDown={heard}><Picker start={none} /></div>);
    openList();
    type("educ");
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
    expect(changed).not.toHaveBeenCalled();
    heard.mockReset();
    fireEvent.keyDown(box(), { key: "Escape", isComposing: true });
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(heard, "nor does a dialog around it close").not.toHaveBeenCalled();
    key("Enter");
    expect(given()[0].ids).toEqual(["industry_education"]);
  });

  it("is moved through with the arrow keys, into an industry and out of it, and to the star", async () => {
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ favourites: {} }));
    renderWithClient(<Picker start={none} />);
    await waitFor(() => { expect(api.GET).toHaveBeenCalled(); });
    box().focus();
    key("ArrowDown");
    expect(screen.getByRole("listbox")).toBeTruthy();
    key("ArrowDown"); key("ArrowDown");
    expect(lit()).toBe("Financial Services, closed");
    key("ArrowRight"); key("ArrowRight"); key("ArrowDown");
    expect(lit()).toBe("FSI – Banking");
    await screen.findByLabelText("Keep FSI – Banking at the top (favourite)");
    key("ArrowRight"); key("Enter");
    await waitFor(() => { expect(put).toHaveBeenCalledWith("/v1/me/preferences", { body: { favourites: { industry: ["industry_banking"] } } }); });
    expect(changed).not.toHaveBeenCalled();
    key("ArrowLeft"); key("ArrowLeft");
    expect(lit()).toBe("Financial Services, open");
    key("ArrowLeft");
    expect(options()).toHaveLength(3);
  });

  it("Enter never sends the form it is in, and Escape closes the list, not the dialog around it", () => {
    const sent = vi.fn((e: { preventDefault: () => void }) => { e.preventDefault(); }), heard = vi.fn();
    renderWithClient(<div onKeyDown={heard}><form onSubmit={sent}><Picker start={none} /><button>Save</button></form></div>);
    box().focus();
    expect(key("Enter"), "closed").toBe(false);
    openList();
    expect(key("Enter"), "open, nothing lit").toBe(false);
    type("educ");
    expect(key("Enter")).toBe(false);
    heard.mockReset();
    expect(key("Escape"), "a dialog closes at an Escape nobody took").toBe(false);
    expect(heard).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(given()[0].ids, "what was chosen stays").toEqual(["industry_education"]);
    expect(key("Escape"), "the next one is the dialog's").toBe(true);
    expect(heard).toHaveBeenCalledOnce();
    expect(sent).not.toHaveBeenCalled();
  });

  it("closes when the person goes elsewhere: a click, or Tab; what a press elsewhere does still happens", () => {
    const save = vi.fn();
    renderWithClient(<><Picker /><button onClick={save}>Save</button></>);
    openList();
    const other = screen.getByRole("button", { name: "Save" });
    fireEvent.pointerDown(other); other.focus();
    expect(screen.getByRole("listbox"), "not already as the mouse goes down: the button would move").toBeTruthy();
    fireEvent.pointerUp(other); fireEvent.click(other);
    expect(save).toHaveBeenCalledOnce();
    expect(screen.queryByRole("listbox")).toBeNull();
    openList();
    fireEvent.focusIn(other);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("says what a record has that is no longer chosen from: retired, removed, or words from before the list", () => {
    const items = testIndustryCatalogue().items.map((i) => (i.id === "industry_erp" ? { ...i, retired: true } : i));
    withItems(<Picker start={{ catalogueVersion: 1, ids: ["industry_erp", "industry_gone"], primaryId: "industry_erp" }} />, items);
    expect(screen.getByTitle("Information Technology & Services / Tech – ERP/CRM/HCM/Application").textContent).toBe("Tech – ERP/CRM/HCM/Application Retired Current×");
    expect(screen.queryByRole("button", { name: "Removed category" }), "cannot be made the current one").toBeNull();
    openList();
    type("sap");
    expect(screen.queryAllByRole("option"), "not to be chosen again").toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Removed category" }));
    expect(given()[0].ids).toEqual(["industry_erp"]);
    cleanup();
    renderWithClient(<Picker start={none} legacy="Oil and gas" />);
    expect(screen.getByText("Existing industry: Oil and gas")).toBeTruthy();
    openList();
    fireEvent.click(option("Education"));
    expect(screen.queryByText(/Existing industry/)).toBeNull();
  });

  it("says that the industries changed since, and takes the new list on a press", () => {
    withItems(<Picker />, testIndustryCatalogue().items, 2);
    expect(screen.getByRole("status").textContent).toContain("The industry catalogue changed. Review your selections.");
    fireEvent.click(screen.getByRole("button", { name: "Use updated catalogue" }));
    expect(given()).toEqual([{ ...EDUCATION, catalogueVersion: 2 }, "Education"]);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows what the save said under the field", () => {
    renderWithClient(<Picker start={none} required error="is mandatory in your company's settings" />);
    expect(screen.getByLabelText("Industries *")).toBe(box());
    expect([box().getAttribute("aria-invalid"), document.getElementById(box().getAttribute("aria-describedby") ?? "")?.textContent]).toEqual(["true", "is mandatory in your company's settings"]);
  });

  it("keeps its place while the list loads, and offers Retry when it could not be loaded", async () => {
    vi.mocked(api.GET).mockResolvedValue(failure("INTERNAL", "Something went wrong.", undefined, 500));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Picker /></QueryClientProvider>);
    expect(screen.getByLabelText("Industries").getAttribute("placeholder")).toBe("Loading industries…");
    expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong.");
    vi.mocked(api.GET).mockResolvedValue(ok({ ...testIndustryCatalogue(), favourites: {} }));
    fireEvent.click(screen.getByRole("button", { name: "Retry industry catalogue" }));
    expect(await screen.findByRole("button", { name: "Remove Education" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("leaves a role that may not read the industries (no settings:read) to fill in the rest, saying which permission it is", async () => {
    vi.mocked(api.GET).mockResolvedValue(failure("FORBIDDEN", "You do not have permission to do this.", { permission: "settings:read" }, 403));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Picker legacy="Education" /></QueryClientProvider>);
    expect(await screen.findByText(/Industries & subindustries: Education\. Your role can't see the company's dropdowns\. An admin can allow it in Settings › Roles & access \(See dropdowns and fields\)\./)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry industry catalogue" })).toBeNull();
  });
});

it("a record's page writes the same short names, the full one as the tip", () => {
  const items = [...testIndustryCatalogue().items, { id: "industry_insurance", parentId: "industry_bank", label: "FSI – Insurance", aliases: [], retired: true, candidateCount: 0, companyCount: 0 },
    { id: "industry_fintech", parentId: "industry_bank", label: "FSI – Fintech", aliases: [], retired: false, candidateCount: 0, companyCount: 0 }];
  withItems(<IndustrySummary value={{ catalogueVersion: 1, ids: ["industry_banking", "industry_insurance", "industry_gone"], primaryId: "industry_banking" }} />, items);
  const shown = within(document.body).getByTitle("Financial Services / FSI – Banking");
  expect(shown.parentElement?.textContent).toBe("Banking · CurrentInsurance · RetiredRemoved category");
});
