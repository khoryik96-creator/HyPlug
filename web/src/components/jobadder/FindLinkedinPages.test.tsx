// Find LinkedIn pages (1.271.0): looking waiting companies up on LinkedIn by
// their names, choosing a page for each, and saving it with what it says.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { failure, fakeCompanion, ok, renderWithClient } from "../../test-utils";
import { FindLinkedinPages } from "./FindLinkedinPages";
import { BLUEWATER_ABOUT, BLUEWATER_FOUND, companies, companyRecord, id, type Item, item, NO_PAGE, NO_PAGE_2, type Query, queries, serve } from "./waitingFixtures";

let stopCompanion: (() => void) | undefined;
afterEach(async () => {
  cleanup();
  await new Promise((r) => { setTimeout(r, 5); }); // what closing it told the companion reaches this one, not the next
  stopCompanion?.();
  stopCompanion = undefined;
  vi.restoreAllMocks();
});

type Answers = Record<string, { result?: unknown; error?: string } | null>;
/** A companion answering a search by its name and a page by its address (null: not yet). */
const linkedin = (answers: Answers, version = "1.26.0") => {
  const fake = fakeCompanion((action, args) => {
    const key = (args.name ?? args.company_url) as string | undefined;
    return action === "cancel" ? { result: true } : key !== undefined && key in answers ? answers[key] ?? null : { error: "LinkedIn did not finish loading. Check again." };
  }, version);
  stopCompanion = fake.stop;
  return { ...fake, calls: () => fake.asked.filter((a) => a.action !== "cancel").map((a) => (a.args.name ?? a.args.company_url) as string) };
};
const finds = (...found: object[]) => ({ result: { companies: found } });
const HARBOUR = { url: "https://www.linkedin.com/company/harbour-group/", name: "Harbour Group", subtitle: "Maritime · Port Klang" };
const HARBOUR_2 = { url: "https://www.linkedin.com/company/harbour-cafe/", name: "Harbour Café", subtitle: "Restaurants" };

/** The waiting list and its records; saves answer as told. */
function hyplug(items: Item[], save: (body: Schemas["JobadderWaitingEdit"], recordId: string) => unknown = () => undefined) {
  const of = (recordId: string) => companyRecord(items.find((it) => it.id === recordId) ?? NO_PAGE);
  const pages = (q: Query) => companies(items.slice(q.after ?? 0, (q.after ?? 0) + 50), { next: (q.after ?? 0) + 50 < items.length ? (q.after ?? 0) + 50 : null });
  const get = serve(pages, of);
  const patch = vi.spyOn(api, "PATCH").mockImplementation(((_: string, init: { params: { path: { recordId: string } }; body: Schemas["JobadderWaitingEdit"] }) =>
    Promise.resolve(save(init.body, init.params.path.recordId) ?? ok(of(init.params.path.recordId)))) as never);
  return { get, saves: () => patch.mock.calls.map((c) => (c[1] as unknown as { body: Schemas["JobadderWaitingEdit"] }).body) };
}
const show = (props: Partial<Parameters<typeof FindLinkedinPages>[0]> = {}) => {
  renderWithClient(<FindLinkedinPages left={2} narrow={{}} q="" ticked={[]} running={false} gap={() => Promise.resolve()} {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Find LinkedIn pages" }));
};
const press = async (name: string | RegExp) => {
  const button = await screen.findByRole<HTMLButtonElement>("button", { name });
  await waitFor(() => { expect(button.disabled).toBe(false); });
  fireEvent.click(button);
};
const row = async (name: string) => within((await screen.findByText(name, { selector: "strong" })).closest("li") as HTMLElement);

describe("finding waiting companies' LinkedIn pages", () => {
  it("looks each up by its name, chooses one of the very same name, and saves nothing until Save", async () => {
    const fake = linkedin({ "Bluewater Logistics": finds(BLUEWATER_FOUND, HARBOUR_2), Harbour: finds(HARBOUR, HARBOUR_2), [BLUEWATER_FOUND.url]: { result: BLUEWATER_ABOUT }, [HARBOUR.url]: { result: { ...BLUEWATER_ABOUT, company_url: HARBOUR.url, size: "", website: "", about: "" } } });
    const { get, saves } = hyplug([NO_PAGE, NO_PAGE_2]);
    show({ narrow: { category: "vip_client" }, q: "log" });
    await press("Look up those that match “log”");
    const first = await row(NO_PAGE.name);
    expect((await first.findByRole("button", { name: /^Bluewater Logistics/ })).getAttribute("aria-pressed")).toBe("true");
    expect(first.queryByRole("button", { name: /^Harbour Café/ }), "the others only on asking").toBeNull();
    const second = await row(NO_PAGE_2.name);
    expect(await second.findByText("Which one is it?")).toBeTruthy();
    expect(await screen.findByText(/^1 company with nothing chosen: nothing is saved for it\. All of these have been looked up\.$/)).toBeTruthy();
    expect(fake.calls()).toEqual(["Bluewater Logistics", "Harbour"]);
    expect(queries(get)).toEqual([{ entity: "companies", category: "vip_client", linkedin: "none", q: "log" }]);
    expect(saves()).toEqual([]);

    fireEvent.click(second.getByRole("button", { name: /^Harbour Group/ }));
    await press("Save 2 pages");
    expect(await first.findByText("Saved: its LinkedIn page, website, industry, size, city, country and about.")).toBeTruthy();
    expect(await second.findByText("Saved: its LinkedIn page, industry, city and country.")).toBeTruthy();
    expect(saves()[0]).toEqual({ version: 3, set: [{ field: "website", value: "https://www.bluewater.example" }, { field: "linkedinUrl", value: BLUEWATER_FOUND.url },
      { field: "industry", value: BLUEWATER_ABOUT.industry }, { field: "size", value: "medium" }, { field: "city", value: "Klang" }, { field: "country", value: "MY" }, { field: "about", value: "Moves goods between ports." }] });
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
  });

  it("saves nothing for one whose suggestion is turned down", async () => {
    linkedin({ "Bluewater Logistics": finds(BLUEWATER_FOUND, HARBOUR_2) });
    hyplug([NO_PAGE]);
    show({ left: 1 });
    await press("Look up 1 company");
    await press("None of these");
    const first = await row(NO_PAGE.name);
    expect(first.getAllByRole("button", { pressed: false }).map((b) => b.querySelector(".linkedin-found-name")?.textContent)).toEqual(["Bluewater Logistics", "Harbour Café"]);
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
  });

  it("stops when LinkedIn asks for a sign-in, says so, and looks up the rest after", async () => {
    const answers: Answers = { "Bluewater Logistics": finds(BLUEWATER_FOUND), Harbour: { error: "LinkedIn needs you to sign in or pass its check." } };
    const fake = linkedin(answers);
    const third = item({ id: id("k"), entity: "companies", name: "Contoh Holdings" });
    hyplug([NO_PAGE, NO_PAGE_2, third]);
    show({ left: 3 });
    await press("Look up 3 companies");
    expect((await screen.findByRole("alert")).textContent).toBe("To try LinkedIn again, first sign in to it (or pass its check) in another tab.");
    expect(fake.calls(), "the third is not asked for").toEqual(["Bluewater Logistics", "Harbour"]);
    expect(screen.queryByText("Contoh Holdings")).toBeNull();
    answers.Harbour = finds();
    answers["Contoh Holdings"] = { error: "LinkedIn showed no company page for this name. Paste its LinkedIn page instead." };
    await press("Look up more");
    await waitFor(() => { expect(screen.getAllByText("LinkedIn found no company by this name.")).toHaveLength(2); });
    expect(fake.calls().slice(2), "what was found is not looked up again").toEqual(["Harbour", "Contoh Holdings"]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect((await row(NO_PAGE.name)).getByRole("button", { name: /^Bluewater Logistics/ }), "a page chosen is not lost by looking on").toBeTruthy();
    expect(screen.getByRole("status").textContent, "none is left to look up").toContain("All of these have been looked up.");
    expect(screen.queryByRole("button", { name: "Look up more" })).toBeNull();
  });

  it("gives up after three in a row that LinkedIn could not do", async () => {
    const many = ["One", "Two", "Three", "Four"].map((n, i) => item({ id: id("pqrs"[i] ?? ""), entity: "companies", name: `${n} Trading` }));
    const fake = linkedin({});
    hyplug(many);
    show({ left: 4 });
    await press("Look up 4 companies");
    expect((await screen.findByRole("alert")).textContent).toBe("LinkedIn is not answering just now. Try again in a while.");
    expect(fake.calls()).toEqual(["One Trading", "Two Trading", "Three Trading"]);
  });

  it("looks up at most 25 at a time, going on where it was, and only those ticked when some are", async () => {
    const many = Array.from({ length: 60 }, (_, i) => item({ id: id(String.fromCharCode(97 + Math.floor(i / 26)) + String.fromCharCode(97 + (i % 26))), entity: "companies", name: `Company ${String(i + 1)}x` }));
    const fake = linkedin(Object.fromEntries(many.map((m) => [m.name, finds()])));
    hyplug(many);
    show({ left: 60 });
    await press("Look up the first 25");
    await waitFor(() => { expect(screen.getAllByText("LinkedIn found no company by this name.")).toHaveLength(25); });
    await press("Look up more");
    await waitFor(() => { expect(fake.calls()).toHaveLength(50); });
    expect(fake.calls()[49]).toBe("Company 50x");
    await press("Look up more"); // the last ten are on the list's second page and end of its first
    await waitFor(() => { expect(fake.calls()).toHaveLength(60); });
    cleanup();
    show({ left: 60, ticked: [many[2]?.id ?? "", many[7]?.id ?? ""] });
    await press("Look up the 2 ticked");
    await waitFor(() => { expect(fake.calls().slice(60)).toEqual(["Company 3x", "Company 8x"]); });
  });

  it("goes past the ticked ones that have a page, and can look up others once those are done", async () => {
    const many = Array.from({ length: 27 }, (_, i) => item({ id: id(String.fromCharCode(97 + Math.floor(i / 26)) + String.fromCharCode(97 + (i % 26))), entity: "companies", name: `Company ${String(i + 1)}x`, linkedinUrl: i < 26 ? HARBOUR.url : null }));
    const fake = linkedin({ "Company 27x": finds() });
    hyplug(many);
    const view = renderWithClient(<FindLinkedinPages left={1} narrow={{}} q="" ticked={many.map((m) => m.id)} running={false} gap={() => Promise.resolve()} />);
    fireEvent.click(screen.getByRole("button", { name: "Find LinkedIn pages" }));
    await press("Look up 25 of the 27 ticked");
    expect(await screen.findByText("All of these have been looked up.")).toBeTruthy();
    expect(fake.calls()).toEqual(["Company 27x"]);
    view.rerender(<FindLinkedinPages left={1} narrow={{ category: "none" }} q="" ticked={[]} running={false} gap={() => Promise.resolve()} />);
    expect(screen.getByRole("button", { name: "Look up more" }), "another list is not looked up yet").toBeTruthy();
  });

  it("saves the page alone when LinkedIn does not show its details, and without a detail HyPlug refuses", async () => {
    linkedin({ "Bluewater Logistics": finds(BLUEWATER_FOUND), Harbour: finds({ ...HARBOUR, name: "Harbour" }), [HARBOUR.url]: { result: { ...BLUEWATER_ABOUT, company_url: HARBOUR.url, about: "", headquarters: "" } } });
    const { saves } = hyplug([NO_PAGE, NO_PAGE_2], (body) => (body.set?.some((s) => s.field === "website")
      ? failure("VALIDATION_FAILED", "Check the fields.", { fields: [{ field: "website", message: "is not a web address" }] }) : undefined));
    show();
    await press("Look up 2 companies");
    await press("Save 2 pages");
    expect(await (await row(NO_PAGE.name)).findByText("Saved: its LinkedIn page. LinkedIn did not show the page’s details just now.")).toBeTruthy();
    expect(await (await row(NO_PAGE_2.name)).findByText("Saved: its LinkedIn page, industry and size.")).toBeTruthy();
    expect(saves().map((b) => b.set?.map((s) => s.field))).toEqual([["linkedinUrl"], ["website", "linkedinUrl", "industry", "size"], ["linkedinUrl", "industry", "size"]]);
  });

  it("keeps one that could not be saved chosen, says why, and saves it on asking again without reading its page twice", async () => {
    const fake = linkedin({ "Bluewater Logistics": finds(BLUEWATER_FOUND), Harbour: finds({ ...HARBOUR, name: "Harbour" }), [BLUEWATER_FOUND.url]: { result: BLUEWATER_ABOUT }, [HARBOUR.url]: { result: BLUEWATER_ABOUT } });
    let tries = 0;
    const { saves } = hyplug([NO_PAGE, NO_PAGE_2], (_, recordId) => {
      if (recordId === NO_PAGE_2.id) return failure("JOBADDER_NOT_WAITING", "This one is not waiting any more.", undefined, 409);
      return ++tries === 1 ? failure("CONFLICT_STALE_VERSION", "Someone else changed this record. Open it again.", undefined, 409) : undefined;
    });
    show();
    await press("Look up 2 companies");
    await press("Save 2 pages");
    const first = await row(NO_PAGE.name);
    expect(await first.findByText("Not saved: someone else changed it just then.")).toBeTruthy();
    expect(await (await row(NO_PAGE_2.name)).findByText("This one is not waiting any more.")).toBeTruthy();
    expect(fake.calls().slice(2)).toEqual([BLUEWATER_FOUND.url, HARBOUR.url]);
    expect(screen.getByRole("status").textContent).toContain("1 company could not be saved: its row says why, and Save tries again.");
    await press("Save 1 page");
    expect(await first.findByText(/^Saved: its LinkedIn page, website/)).toBeTruthy();
    expect(first.queryByText(/^Not saved/)).toBeNull();
    expect(saves()).toHaveLength(3);
    expect(fake.calls(), "its page is read once").toHaveLength(4);
  });

  it("stops when HyPlug does not answer, keeping all that is chosen", async () => {
    const fake = linkedin({ "Bluewater Logistics": finds(BLUEWATER_FOUND), Harbour: finds({ ...HARBOUR, name: "Harbour" }), [BLUEWATER_FOUND.url]: { result: BLUEWATER_ABOUT } });
    hyplug([NO_PAGE, NO_PAGE_2], () => Promise.reject(new TypeError("Failed to fetch")));
    show();
    await press("Look up 2 companies");
    await press("Save 2 pages");
    expect((await screen.findByRole("alert")).textContent).toBe("HyPlug did not answer just now. What is chosen here is kept: press Save again in a moment.");
    expect(screen.getByRole("button", { name: "Save 2 pages" })).toBeTruthy();
    expect(fake.calls().slice(2), "the other's page is not read for nothing").toEqual([BLUEWATER_FOUND.url]);
  });

  it("leaves another page that someone put on it meanwhile", async () => {
    linkedin({ "Bluewater Logistics": finds(BLUEWATER_FOUND), Harbour: finds({ ...HARBOUR, name: "Harbour" }), [BLUEWATER_FOUND.url]: { result: BLUEWATER_ABOUT }, [HARBOUR.url]: { result: BLUEWATER_ABOUT } });
    const { get, saves } = hyplug([NO_PAGE, NO_PAGE_2]);
    show();
    await press("Look up 2 companies");
    const asBefore = get.getMockImplementation() as unknown as (path: string, init: { params?: { path?: { recordId?: string } } }) => unknown;
    const theirs = "https://www.linkedin.com/company/bluewater-group";
    get.mockImplementation(((path: string, init: { params?: { path?: { recordId?: string } } }) => {
      const recordId = init.params?.path?.recordId;
      if (recordId === NO_PAGE.id) return Promise.resolve(ok(companyRecord(NO_PAGE, { linkedinUrl: theirs })));
      if (recordId === NO_PAGE_2.id) return Promise.resolve(ok(companyRecord(NO_PAGE_2, { linkedinUrl: "https://my.linkedin.com/company/Harbour-Group" }))); // the same one
      return asBefore(path, init);
    }) as never);
    await press("Save 2 pages");
    const first = await row(NO_PAGE.name);
    expect(await first.findByText(/^Someone chose another LinkedIn page for it meanwhile: it is left as it is\./)).toBeTruthy();
    expect(first.getByRole("link", { name: "See that page" }).getAttribute("href")).toBe(theirs);
    expect(await (await row(NO_PAGE_2.name)).findByText(/^Saved: /)).toBeTruthy();
    expect(saves()).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
  });

  it("stops at once, leaving what was found to save", async () => {
    const fake = linkedin({ "Bluewater Logistics": finds(BLUEWATER_FOUND), Harbour: null });
    hyplug([NO_PAGE, NO_PAGE_2]);
    show();
    await press("Look up 2 companies");
    expect(await screen.findByText("Looking on LinkedIn: 1 of 2 done. You can go on working in another tab.")).toBeTruthy();
    await waitFor(() => { expect(fake.calls()).toHaveLength(2); });
    await press("Stop");
    expect(screen.queryByText(NO_PAGE_2.name)).toBeNull();
    expect(screen.getByRole("button", { name: "Save 1 page" })).toBeTruthy();
    await waitFor(() => { expect(fake.asked.at(-1)?.action).toBe("cancel"); });
    vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    await press("Close");
    expect(screen.getByRole("button", { name: "Save 1 page" }), "asked first").toBeTruthy();
    await press("Close");
    expect(screen.queryByRole("region", { name: "Find LinkedIn pages" })).toBeNull();
  });

  it("warns when two would become one company, and says when HyPlug has it already", async () => {
    linkedin({ "Bluewater Logistics": finds(BLUEWATER_FOUND), Harbour: finds(BLUEWATER_FOUND), [BLUEWATER_FOUND.url]: { result: BLUEWATER_ABOUT } });
    hyplug([NO_PAGE, NO_PAGE_2], () => ok(companyRecord(NO_PAGE, {}, { inHyplug: { id: "comp_01macb0000000000000000000m", by: "linkedin" } })));
    show();
    await press("Look up 2 companies");
    const second = await row(NO_PAGE_2.name);
    fireEvent.click(await second.findByRole("button", { name: /^Bluewater Logistics/ }));
    expect(second.getByText(`Also chosen for ${NO_PAGE.name}: Make live would make them one company.`)).toBeTruthy();
    await press("Save 2 pages");
    const here = await (await row(NO_PAGE.name)).findByRole("link", { name: "Already in HyPlug" });
    expect(here.getAttribute("href")).toBe("#/companies/comp_01macb0000000000000000000m");
  });

  it("needs the companion, and says how to get it", async () => {
    linkedin({}, "1.5.0");
    hyplug([NO_PAGE]);
    show({ left: 1 });
    expect((await screen.findByRole("link", { name: "Update the companion" })).getAttribute("href")).toBe("#/companion");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Look up 1 company" }).disabled).toBe(true);
  });

  it("is not offered once every company has a page", () => {
    renderWithClient(<FindLinkedinPages left={0} narrow={{}} q="" ticked={[]} running={false} />);
    expect(screen.queryByRole("button", { name: "Find LinkedIn pages" })).toBeNull();
  });
});
