import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { hashParam } from "../hashQuery";
import { GlobalSearch } from "./GlobalSearch";

afterEach(() => { cleanup(); vi.restoreAllMocks(); window.location.hash = ""; });

const ALL: Permission[] = ["candidates:read", "contacts:read", "companies:read", "jobs:read"];

/** HyPlug's searches: a candidate and a contact with that phone; no company; a job. */
function serve() {
  return vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { q?: string } } }) => {
    const q = init?.params?.query?.q ?? "";
    if (path === "/v1/candidates/find") {
      return Promise.resolve(ok({ skipped: 0, searches: [{ text: q, error: null, note: null, more: false, similar: [],
        items: [{ id: "cand_1", fullName: "Siti Aminah", currentTitle: "Finance Manager", currentCompany: "Contoh Berhad", email: "siti@example.com", phone: "+60123456789", employer: null, score: null }] }] }));
    }
    if (path === "/v1/contacts") {
      return Promise.resolve(ok({ items: [{ id: "cont_1", fullName: "Ben Tan", title: "HR Director", companyName: "Contoh Berhad", email: null, mobile: "+60123456789", phone: null }], nextCursor: null }));
    }
    if (path === "/v1/companies") return Promise.resolve(ok({ items: [], nextCursor: null }));
    if (path === "/v1/jobs") return Promise.resolve(ok({ items: [{ id: "jo_1", title: "Finance Manager", companyName: "Contoh Berhad", location: "KL", status: "open" }], nextCursor: null }));
    return Promise.resolve(ok({}));
  }) as never);
}
const box = () => screen.getByRole("combobox", { name: "Search everything" });

describe("the search for everything", () => {
  it("finds candidates, contacts, companies and jobs at once, grouped, from a phone number as typed", async () => {
    const get = serve();
    renderWithClient(<GlobalSearch permissions={ALL} />);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "012-345 6789" } });
    const results = await screen.findByRole("listbox", { name: "Results" });
    expect(await within(results).findByRole("option", { name: /Siti Aminah/ })).toBeTruthy();
    expect(within(within(results).getByRole("region", { name: "Contacts" })).getByRole("option", { name: /Ben Tan/ })).toBeTruthy();
    expect(within(results).queryByRole("region", { name: "Companies" })).toBeNull(); // nothing found there: not shown
    expect(within(within(results).getByRole("region", { name: "Candidates" })).getByRole("link", { name: "See all" }).getAttribute("href"))
      .toBe("#/candidates?q=012-345%206789");
    // Each search as the dashboard's: the number as typed, the server matching it however it is written.
    expect(get).toHaveBeenCalledWith("/v1/candidates/find", { params: { query: { q: "012-345 6789" } } });
  });

  it("goes through the results with the arrows, and opens one with Enter", async () => {
    serve();
    renderWithClient(<GlobalSearch permissions={ALL} />);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "Contoh" } });
    await screen.findByRole("option", { name: /Ben Tan/ });
    for (let i = 0; i < 3; i++) fireEvent.keyDown(box(), { key: "ArrowDown" }); // the dashboard's order: candidates, jobs, companies, contacts
    expect(screen.getByRole("option", { selected: true }).textContent).toContain("Ben Tan");
    fireEvent.submit(box().closest("form") as HTMLFormElement);
    expect(window.location.hash).toBe("#/contacts/cont_1");
    expect(screen.queryByRole("listbox")).toBeNull(); // closed once opened
  });

  it("is reached with Ctrl+K, or / when not typing, and Escape closes its results", async () => {
    serve();
    renderWithClient(<><GlobalSearch permissions={ALL} /><input aria-label="Notes" /></>);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(document.activeElement).toBe(box());
    (document.activeElement as HTMLElement).blur();
    const notes = screen.getByLabelText("Notes");
    notes.focus();
    fireEvent.keyDown(notes, { key: "/" });
    expect(document.activeElement, "typing a / in a box stays there").toBe(notes);
    fireEvent.keyDown(document.body, { key: "/" });
    expect(document.activeElement).toBe(box());
    fireEvent.change(box(), { target: { value: "Siti" } });
    await screen.findByRole("listbox");
    fireEvent.keyDown(box(), { key: "Escape" });
    await waitFor(() => { expect(screen.queryByRole("listbox")).toBeNull(); });
  });

  it("searches only what the person may read, and is not there for someone who may read none of it", async () => {
    const get = serve();
    const view = renderWithClient(<GlobalSearch permissions={["jobs:read"]} />);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "Finance" } });
    await screen.findByRole("option", { name: /Finance Manager/ });
    expect(get.mock.calls.map((c) => c[0])).toEqual(["/v1/jobs"]);
    view.rerender(<GlobalSearch permissions={["notes:read"]} />);
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("opens with Enter what was typed, not what was shown for the text a moment before (review of 1.136.0)", async () => {
    const person = (id: string, fullName: string) => ({ id, fullName, currentTitle: null, currentCompany: null, email: null, phone: null, employer: null, score: null });
    const people: Record<string, ReturnType<typeof person>[]> = {
      "Siti": [person("cand_1", "Siti Aminah")], "Siti Rahman": [person("cand_2", "Siti Rahman")], "Accountant": [person("cand_3", "Ann Lim")],
    };
    let jobsFirst: (() => void) | undefined;
    vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { q?: string } } }) => {
      const q = init?.params?.query?.q ?? "";
      if (path === "/v1/candidates/find") {
        const answer = ok({ skipped: 0, searches: [{ text: q, kind: "name", company: null, error: null, note: null, more: false, similar: [], items: people[q] ?? [] }] });
        // The candidates for "Accountant" come after the jobs.
        return q === "Accountant" ? new Promise((resolve) => { jobsFirst = () => { resolve(answer); }; }) : Promise.resolve(answer);
      }
      if (path === "/v1/contacts") return Promise.resolve(ok({ items: q === "Ben Tan" ? [{ id: "cont_1", fullName: "Ben Tan", title: null, companyName: null, email: null, mobile: null, phone: null }] : [], nextCursor: null }));
      if (path === "/v1/jobs") return Promise.resolve(ok({ items: q === "Accountant" ? [{ id: "jo_1", title: "Accountant", companyName: "Contoh Berhad", location: "KL", status: "open" }] : [], nextCursor: null }));
      return Promise.resolve(ok({ items: [], nextCursor: null }));
    }) as never);
    renderWithClient(<GlobalSearch permissions={ALL} />);
    const enter = () => { fireEvent.submit(box().closest("form") as HTMLFormElement); };
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "Siti" } });
    await screen.findByRole("option", { name: /Siti Aminah/ });
    fireEvent.change(box(), { target: { value: "Siti Rahman" } });
    enter(); // before the search for it has run
    await waitFor(() => { expect(window.location.hash).toBe("#/candidates/cand_2"); });

    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "Ben Tan" } }); // pasted, and Enter at once
    enter();
    await waitFor(() => { expect(window.location.hash).toBe("#/contacts/cont_1"); });

    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "Accountant" } });
    await screen.findByRole("option", { name: /Accountant/ });
    fireEvent.keyDown(box(), { key: "ArrowDown" }); // the job, while the candidates are still coming
    expect(screen.getByRole("option", { selected: true }).textContent).toContain("Accountant");
    act(() => { jobsFirst?.(); });
    await waitFor(() => { expect(screen.getByRole("region", { name: "Candidates" })).toBeTruthy(); });
    expect(screen.getByRole("option", { selected: true }).textContent, "the row picked stays picked").toContain("Contoh Berhad");
    enter();
    expect(window.location.hash).toBe("#/jobs/jo_1");
  });

  it("shows each candidate search's own results, and why one found nothing (review of 1.136.0)", async () => {
    const person = (id: string, fullName: string) => ({ id, fullName, currentTitle: null, currentCompany: null, email: null, phone: null, employer: null, score: null });
    const search = (text: string, more: Record<string, unknown>) => ({ text, kind: "name", company: null, error: null, note: null, more: false, similar: [], items: [], ...more });
    const sitis = [1, 2, 3, 4, 5].map((n) => person(`cand_${String(n)}`, `Siti ${String(n)}`));
    vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { q?: string } } }) => {
      const q = init?.params?.query?.q ?? "";
      if (path !== "/v1/candidates/find") return Promise.resolve(ok({ items: [], nextCursor: null }));
      if (q === "0123") return Promise.resolve(ok({ skipped: 0, searches: [search("0123", { kind: "phone", error: "Enter a complete phone number. You can include + and a country code." })] }));
      return Promise.resolve(ok({ skipped: 1, searches: [
        search("Siti", { items: sitis, more: true }),
        search("Ben Tan", { items: [person("cand_9", "Ben Tan"), sitis[0]] }),
        search("012 345 6789", { kind: "phone", items: [sitis[1]], note: "No country code was typed: read as a Malaysian number." }),
        search("Nobody", {}),
      ] }));
    }) as never);
    const duplicate = vi.spyOn(console, "error");
    renderWithClient(<GlobalSearch permissions={ALL} />);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "0123" } });
    expect(await screen.findByText("Enter a complete phone number. You can include + and a country code.")).toBeTruthy();
    expect(screen.queryByText(/Nothing matches/)).toBeNull();

    fireEvent.change(box(), { target: { value: "Siti, Ben Tan, 012 345 6789, Nobody, a, b, c" } });
    const ben = await screen.findByRole("group", { name: "Candidates: Ben Tan" });
    expect(within(ben).getAllByRole("option").map((o) => o.textContent)).toEqual(["Ben Tan", "Siti 1"]);
    expect(within(screen.getByRole("group", { name: "Candidates: Siti" })).getAllByRole("option")).toHaveLength(5);
    expect(screen.getByText("No country code was typed: read as a Malaysian number.")).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Candidates: Nobody" })).getByText("No candidates match “Nobody”.")).toBeTruthy();
    expect(screen.getByText("1 more search was left out: six at a time.")).toBeTruthy();
    expect(duplicate.mock.calls.flat().join(" ")).not.toMatch(/same key/);
  });

  it("opens from its magnifier (a laptop's bar shows only that until used)", () => {
    serve();
    renderWithClient(<GlobalSearch permissions={ALL} />);
    fireEvent.mouseDown(screen.getByRole("search", { name: "Search everything" }));
    expect(document.activeElement).toBe(box());
  });
});


it("list pages read the search from the address (See all)", () => {
  expect(hashParam("q", "#/candidates?q=edran%20lenovo")).toBe("edran lenovo");
  expect(hashParam("q", "#/candidates")).toBe("");
});
