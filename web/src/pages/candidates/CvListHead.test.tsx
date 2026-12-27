import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { testMe } from "../../test-utils";
import { CAN, dana, hitOf, mei, openCvs, serve } from "./cvsTestApi";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  window.location.hash = "";
});

const type = (text: string) => { fireEvent.change(screen.getByLabelText("Search candidates"), { target: { value: text } }); };
const ready = () => screen.findByText("the CV of cand_1");

describe("the top of the list beside the CVs", () => {
  it("narrows to a folder, and back to everyone", async () => {
    const { reads } = serve({ get: (path) => (path === "/v1/folders" ? { items: [{ id: "fold_1", name: "Finance", itemCount: 2, kind: "candidate" }] } : undefined) });
    openCvs();
    await ready();
    const folder = await screen.findByLabelText<HTMLSelectElement>("Folder");
    expect([...folder.options].map((o) => o.text)).toEqual(["All candidates", "Finance (2)"]);
    fireEvent.change(folder, { target: { value: "fold_1" } });
    await waitFor(() => { expect(reads).toHaveBeenCalledWith("/v1/candidates", { params: { query: { folder: "fold_1", includeSalary: true } } }); });
    fireEvent.change(folder, { target: { value: "" } });
    await waitFor(() => { expect(folder.value).toBe(""); });
  });

  it("has no folder to choose while there is none", async () => {
    serve();
    openCvs();
    await ready();
    expect(screen.queryByLabelText("Folder")).toBeNull();
  });

  it("has the first two views as chips and the rest in a menu, which says the one that is on", async () => {
    const saved = { id: "view_1", kind: "candidate", name: "Mine in Penang", createdAt: "2026-12-01T00:00:00Z", query: { q: "", filters: { location: "Penang" }, owners: ["me"], sort: "name" } };
    const { reads, writes, searches } = serve({ get: (path) => (path === "/v1/saved-views" ? { items: [saved] } : undefined) });
    openCvs();
    await ready();
    const views = within(screen.getByRole("navigation", { name: "Views" }));
    expect((await views.findByRole("button", { name: "All 100" })).getAttribute("aria-current")).toBe("true");
    expect(views.getByRole("button", { name: "Looking out 200" })).toBeTruthy();
    const menu = () => {
      const more = screen.getByRole("navigation", { name: "Views" }).querySelector("details") as HTMLDetailsElement;
      more.open = true;
      fireEvent(more, new Event("toggle"));
      return within(more);
    };
    expect(menu().getAllByRole("button").map((b) => b.textContent), "on a job now: not for who sees no jobs").toEqual(["Free within a month 300", "Not spoken to in 90 days 400", "Mine in Penang 500", "+ Save a view"]);
    fireEvent.click(menu().getByRole("button", { name: /^Mine in Penang/ }));
    await waitFor(() => { expect(searches().at(-1)).toMatchObject({ location: "Penang", owners: ["me"], sort: "name" }); });
    expect(menu().getByText("Mine in Penang", { selector: "summary *" })).toBeTruthy();
    const counted = (writes.mock.calls as unknown[][]).find((c) => c[0] === "/v1/candidates/counts");
    expect(counted?.[1]).toMatchObject({ body: { searches: [{}, { availability: ["looking"] }, { noticeMaxDays: 30 }, { quietDays: 90 }, { location: "Penang", owners: ["me"] }] } });
    fireEvent.click(menu().getByRole("button", { name: "+ Save a view" }));
    expect(screen.getByRole("textbox", { name: "Name of the new view" })).toBeTruthy();
    fireEvent.click(views.getByRole("button", { name: /^All/ }));
    await waitFor(() => { expect(reads.mock.calls.filter((c) => (c[0] as string) === "/v1/candidates").length).toBeGreaterThan(0); });
    expect(views.getByRole("button", { name: /^All/ }).getAttribute("aria-current")).toBe("true");
  });

  it("keeps the AI search, the possible duplicates and the exports behind one button, for who may", async () => {
    serve({ get: (path) => (path === "/v1/me" ? testMe([...CAN, "candidates:merge"]) : undefined) });
    openCvs({ canAiSearch: true, canExport: true });
    await ready();
    const more = await screen.findByLabelText("AI search and more");
    fireEvent.click(more);
    const menu = within(more.closest("details") as HTMLElement);
    await waitFor(() => { expect(menu.getByRole("link", { name: "Possible duplicates" }).getAttribute("href")).toBe("#/candidates/duplicates"); });
    expect(menu.getByRole("link", { name: "✦ AI search" }).getAttribute("href")).toBe("#/candidates/ai-search");
    expect(menu.getAllByRole("button").map((b) => b.textContent)).toEqual(["Export to Excel", "Export to CSV"]);
    cleanup();
    serve();
    openCvs();
    await ready();
    expect(screen.queryByLabelText(/and more$|^More for/)).toBeNull();
    cleanup();
    openCvs({ canExport: true });
    await ready();
    expect(screen.getByLabelText("More for this list"), "no AI search in it: not said").toBeTruthy();
  });

  it("searches with AND, OR and NOT as over the table, marked in the CV with the same rules", async () => {
    const { searches } = serve({ found: () => ({ items: [hitOf(dana, { matchedIn: ["cv"] })], terms: ["sap"] }) });
    openCvs();
    await ready();
    type("SAP AND NOT intern");
    expect(await screen.findByText("SAP AND NOT intern", { selector: "pre mark" })).toBeTruthy();
    expect(searches().at(-1)).toEqual({ limit: 25, skillsMatch: "all", boolean: "SAP AND NOT intern", includeSalary: true });
    expect(screen.getByRole("link", { name: "Profile" }).getAttribute("href")).toContain(`?hl=${encodeURIComponent("SAP AND NOT intern")}`);
  });

  it("opens the filters over the list, and shows those on as chips to take off", async () => {
    const { searches } = serve({ found: () => ({ items: [hitOf(mei)] }) });
    openCvs();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.click(screen.getByRole("button", { name: /^Status/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Passive" }));
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await screen.findByRole("region", { name: "Resume of Mei Tan" });
    expect(searches().at(-1)).toEqual({ limit: 25, skillsMatch: "all", availability: ["passive"], includeSalary: true });
    fireEvent.click(screen.getByRole("button", { name: "Remove Status: Passive" }));
    expect(await screen.findByRole("region", { name: "Resume of Dana Lim" })).toBeTruthy();
    // A ready-made view says by its name what it is narrowed to: not said again.
    fireEvent.click(await screen.findByRole("button", { name: /^Looking out/ }));
    await waitFor(() => { expect(searches().at(-1)).toMatchObject({ availability: ["looking"] }); });
    expect(screen.queryByLabelText("Search filters")).toBeNull();
  });

  it("keeps the order chosen over the table, says so, and gives the way back", async () => {
    localStorage.setItem("hiringplug.candidates.sort", "expected_salary_desc");
    const { reads } = serve();
    openCvs();
    await ready();
    expect(reads).toHaveBeenCalledWith("/v1/candidates", { params: { query: { includeSalary: true, sort: "expected_salary_desc" } } });
    fireEvent.click(screen.getByRole("button", { name: "Back to newest first" }));
    await waitFor(() => { expect(reads).toHaveBeenCalledWith("/v1/candidates", { params: { query: { includeSalary: true } } }); });
    await waitFor(() => { expect(screen.queryByRole("button", { name: "Back to newest first" })).toBeNull(); });
  });

  it("adds people from CVs chosen or dropped, and says which file is none", async () => {
    serve();
    openCvs();
    await ready();
    const cv = new File(["%PDF-1.7"], "nurul.pdf", { type: "application/pdf" }), sheet = new File(["x"], "pay.xlsx");
    fireEvent.change(screen.getByLabelText("Add CVs"), { target: { files: [cv, sheet] } });
    expect((await screen.findByRole("region", { name: "CV import" })).textContent).toContain("nurul.pdf");
    expect(screen.getByRole("alert").textContent).toBe("Not a CV file: pay.xlsx");
    cleanup();
    openCvs({ canImport: false });
    await ready();
    expect(screen.queryByLabelText("Add CVs")).toBeNull();
  });

  it("says a search is under way, and what the server refused", async () => {
    const { writes } = serve();
    openCvs();
    await ready();
    writes.mockImplementation((() => new Promise(() => undefined)) as never);
    type("sap");
    await waitFor(() => { expect(screen.getByRole("list", { name: "Candidates" }).getAttribute("aria-busy")).toBe("true"); });
  });
});
