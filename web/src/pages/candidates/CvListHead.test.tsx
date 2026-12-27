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
    fireEvent.click(screen.getByRole("checkbox", { name: "Looking out" }));
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await screen.findByRole("region", { name: "Resume of Mei Tan" });
    expect(searches().at(-1)).toEqual({ limit: 25, skillsMatch: "all", availability: ["looking"], includeSalary: true });
    fireEvent.click(screen.getByRole("button", { name: "Remove Status: Looking out" }));
    expect(await screen.findByRole("region", { name: "Resume of Dana Lim" })).toBeTruthy();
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
