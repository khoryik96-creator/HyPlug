import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { candidatesKey } from "../api/keys";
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
    if (path === "/v1/jobadder/people") return Promise.resolve(ok({ items: [], more: false }));
    if (path === "/v1/jobs") return Promise.resolve(ok({ items: [{ id: "jo_1", title: "Finance Manager", companyName: "Contoh Berhad", location: "KL", status: "open" }], nextCursor: null }));
    return Promise.resolve(ok({}));
  }) as never);
}
const box = () => screen.getByRole("combobox", { name: "Search everything" });

describe("the search for everything", () => {
  it("finds candidates, contacts, companies and jobs at once, grouped, from a phone number as typed", async () => {
    const get = serve();
    renderWithClient(<GlobalSearch permissions={ALL} />);
    expect(box().getAttribute("placeholder"), "an empty box, no placeholder text (1.213.1)").toBeNull();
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

  it("does not open a result for an Enter left waiting once the person has moved on (review of 1.137.0)", async () => {
    // The candidates (a person named as typed) come only when let through; the rest find nothing.
    const held: (() => void)[] = [];
    vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { q?: string } } }) => {
      const q = init?.params?.query?.q ?? "";
      if (path !== "/v1/candidates/find") return Promise.resolve(ok({ items: [], nextCursor: null }));
      const person = { id: `cand_${q.replace(/\W/g, "").toLowerCase()}`, fullName: q, currentTitle: null, currentCompany: null, email: null, phone: null, employer: null, score: null };
      return new Promise((resolve) => { held.push(() => { resolve(ok({ skipped: 0, searches: [{ text: q, kind: "name", company: null, error: null, note: null, more: false, similar: [], items: [person] }] })); }); });
    }) as never);
    const letThrough = async () => { await act(async () => { held.splice(0).forEach((f) => { f(); }); await new Promise((r) => { setTimeout(r, 0); }); }); };
    const enter = () => { fireEvent.submit(box().closest("form") as HTMLFormElement); };
    const moves: [string, () => void][] = [
      ["Escape", () => { fireEvent.keyDown(box(), { key: "Escape" }); }],
      ["a click elsewhere (a link in the menu)", () => { fireEvent.mouseDown(document.body); }],
      ["typing on, back to the same words", () => { fireEvent.change(box(), { target: { value: "Siti A" } }); fireEvent.change(box(), { target: { value: "Siti" } }); }],
    ];
    for (const [move, make] of moves) {
      renderWithClient(<GlobalSearch permissions={ALL} />);
      fireEvent.focus(box());
      fireEvent.change(box(), { target: { value: "Siti" } });
      enter(); // before the search has run
      make();
      await letThrough();
      expect(window.location.hash, move).toBe("");
      cleanup();
    }

    // See all for what is typed, while an Enter waits: the list stays.
    renderWithClient(<GlobalSearch permissions={ALL} />);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "Siti" } });
    await waitFor(() => { expect(held).toHaveLength(1); });
    await letThrough();
    const candidates = await screen.findByRole("region", { name: "Candidates" });
    fireEvent.change(box(), { target: { value: "Siti Rahman" } });
    enter();
    fireEvent.click(within(candidates).getByRole("link", { name: "See all" }));
    await waitFor(() => { expect(window.location.hash).toBe("#/candidates?q=Siti%20Rahman"); });
    await letThrough();
    expect(window.location.hash, "the list stays").toBe("#/candidates?q=Siti%20Rahman");

    // Nothing moved: the Enter opens the first result once it is in.
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "Ann Lim" } });
    enter();
    await letThrough();
    expect(window.location.hash).toBe("#/candidates/cand_annlim");
  });

  it("opens with Enter what the search finds now, not a result cached before a change (review of 1.137.0)", async () => {
    // People added after a first search found nobody; while hold is on, the next candidate search waits until let through.
    const people = new Set<string>();
    let hold = false;
    let letThrough = (): void => undefined;
    const asked: string[] = [];
    vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { q?: string } } }) => {
      const q = init?.params?.query?.q ?? "";
      if (path !== "/v1/candidates/find") return Promise.resolve(ok({ items: [], nextCursor: null }));
      asked.push(q);
      const items = people.has(q) ? [{ id: `cand_${q.replace(/\W/g, "").toLowerCase()}`, fullName: q, currentTitle: null, currentCompany: null, email: null, phone: null, employer: null, score: null }] : [];
      const answer = ok({ skipped: 0, searches: [{ text: q, kind: "name", company: null, error: null, note: null, more: false, similar: [], items }] });
      return hold ? new Promise((resolve) => { letThrough = () => { resolve(answer); }; }) : Promise.resolve(answer);
    }) as never);
    const { client } = renderWithClient(<GlobalSearch permissions={ALL} />);
    const enter = () => { fireEvent.submit(box().closest("form") as HTMLFormElement); };
    const searchedThenAdded = async (name: string) => {
      fireEvent.focus(box());
      fireEvent.change(box(), { target: { value: name } });
      await screen.findByText(`Nothing matches “${name}”.`);
      fireEvent.change(box(), { target: { value: "Ben" } });
      await screen.findByText("Nothing matches “Ben”.");
      people.add(name);
      await act(async () => { await client.invalidateQueries({ queryKey: candidatesKey }); }); // as adding a candidate does
    };

    await searchedThenAdded("Siti Aminah");
    fireEvent.change(box(), { target: { value: "Siti Aminah" } }); // pasted, and Enter at once
    enter();
    await waitFor(() => { expect(window.location.hash).toBe("#/candidates/cand_sitiaminah"); });

    // Enter once the old result shows, while it is being searched again: the new result, once in.
    await searchedThenAdded("Ann Lim");
    hold = true;
    fireEvent.change(box(), { target: { value: "Ann Lim" } });
    await waitFor(() => { expect(asked.filter((q) => q === "Ann Lim")).toHaveLength(2); }); // shown as cached, and searched again
    enter();
    act(() => { letThrough(); });
    await waitFor(() => { expect(window.location.hash).toBe("#/candidates/cand_annlim"); });
  });

  it("keeps saying nothing matches, not searching, while a search that found nothing is searched again (review of 1.137.0)", async () => {
    // Added since the first search; the candidates searched again wait until let through; the rest find nothing.
    const people = new Set<string>();
    let hold = false;
    let letThrough = (): void => undefined;
    const asked: string[] = [];
    vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { q?: string } } }) => {
      const q = init?.params?.query?.q ?? "";
      if (path !== "/v1/candidates/find") return Promise.resolve(ok({ items: [], nextCursor: null }));
      asked.push(q);
      const items = people.has(q) ? [{ id: "cand_7", fullName: q, currentTitle: null, currentCompany: null, email: null, phone: null, employer: null, score: null }] : [];
      const answer = ok({ skipped: 0, searches: [{ text: q, kind: "name", company: null, error: null, note: null, more: false, similar: [], items }] });
      return hold ? new Promise((resolve) => { letThrough = () => { resolve(answer); }; }) : Promise.resolve(answer);
    }) as never);
    renderWithClient(<GlobalSearch permissions={ALL} />);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "Nur Hana" } });
    await screen.findByText("Nothing matches “Nur Hana”.");
    fireEvent.change(box(), { target: { value: "Ben" } });
    await screen.findByText("Nothing matches “Ben”.");
    people.add("Nur Hana");
    hold = true;
    fireEvent.change(box(), { target: { value: "Nur Hana" } }); // typed again: shown as cached, and searched again
    await waitFor(() => { expect(asked.filter((q) => q === "Nur Hana")).toHaveLength(2); });
    expect(screen.getByText("Nothing matches “Nur Hana”.")).toBeTruthy();
    expect(screen.queryByText("Searching…"), "no flash of searching over what was found").toBeNull();
    act(() => { letThrough(); });
    expect(await screen.findByRole("option", { name: /Nur Hana/ })).toBeTruthy(); // the new answer, once in
    expect(screen.queryByText(/Nothing matches/)).toBeNull();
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

describe("people kept from JobAdder (1.196.0)", () => {
  it("are found too, badged with when they were last active, and open on their archive page", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/jobadder/people"
      ? { more: false, items: [{ id: "jap_1", jobadderId: "7", fullName: "Aina Rahman", email: "aina@example.test", phone: null,
        currentTitle: "Finance Manager", currentEmployer: "Contoh Foods", lastActiveAt: "2024-03-05T10:00:00Z" }] }
      : path === "/v1/candidates/find" ? { skipped: 0, searches: [{ text: "aina", error: null, note: null, more: false, similar: [], items: [] }] }
        : { items: [], nextCursor: null }))) as never);
    renderWithClient(<GlobalSearch permissions={["candidates:read"]} />);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "aina" } });
    const group = await screen.findByRole("region", { name: "From JobAdder" });
    const row = within(group).getByRole("option", { name: /Aina Rahman/ });
    expect(row.textContent).toContain("From JobAdder · last active 2024");
    expect(row.textContent).toContain("Finance Manager · Contoh Foods · aina@example.test");
    fireEvent.click(row);
    expect(window.location.hash).toBe("#/jobadder/jap_1");
  });
});
