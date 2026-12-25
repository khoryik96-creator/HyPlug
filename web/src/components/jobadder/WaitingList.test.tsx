import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { failure, ok, renderWithClient } from "../../test-utils";
import { WaitingList } from "./WaitingList";
import { ARIF, CONTACT, DANA, dialogsWork, id, type Item, item, type List, list, MEI, NORTHWIND, queries, type Query, serve } from "./waitingFixtures";
import { waitingKey } from "./waitingQuery";

beforeAll(dialogsWork);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The list, once its first answer is in. */
const shown = async () => (await screen.findByRole("tab", { name: "Contacts 55" })).closest("section") as HTMLElement;

describe("the JobAdder Waiting list", () => {
  it("is not shown when nothing waits", async () => {
    const get = serve(() => list([], { counts: { companies: 0, contacts: 0, jobs: 0, placements: 0 }, buckets: { keep: 0, check: 0, moved: 0, dead: 0, unsorted: 0 } }));
    renderWithClient(<WaitingList running={false} holding />);
    await waitFor(() => { expect(screen.queryByRole("region", { name: "Waiting list" })).toBeNull(); }, { timeout: 5000 });
    expect(get).toHaveBeenCalled();
  });

  it("keeps the list, and a form open in it, when it cannot be read again", async () => {
    serve(undefined, () => CONTACT);
    const { client } = renderWithClient(<WaitingList running={false} holding />);
    fireEvent.click(await screen.findByRole("button", { name: "Dana Lim" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Edit" }));
    fireEvent.change(within(dialog).getByLabelText("Position"), { target: { value: "HR Director" } });
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(failure("INTERNAL", "Something went wrong.", {}, 500))) as never);
    await client.invalidateQueries({ queryKey: waitingKey });
    expect(await screen.findAllByText("Something went wrong.")).toHaveLength(1); // said once
    expect(within(dialog).getByLabelText<HTMLInputElement>("Position").value).toBe("HR Director");
    expect(screen.getByRole("tab", { name: "Contacts 55" })).toBeTruthy();
  });

  it("says that nothing goes live before Make live only while that is so", async () => {
    serve();
    const { rerender } = renderWithClient(<WaitingList running={false} holding />);
    const waiting = await shown();
    expect(waiting.textContent).toContain("Nothing goes into HyPlug until you press Make live.");
    rerender(<WaitingList running={false} holding={false} />);
    expect(waiting.textContent).not.toContain("Nothing goes into HyPlug until");
    expect(waiting.textContent).toContain("what is new in a later upload goes live by itself, unless its company or job waits here.");
  });

  it("lists the contacts with their bucket and why, and each kind with its count", async () => {
    serve();
    renderWithClient(<WaitingList running={false} holding />);
    const waiting = await shown();
    expect(within(waiting).getByRole("tab", { name: "Contacts 55" }).getAttribute("aria-selected")).toBe("true");
    expect(within(waiting).getByRole("tab", { name: "Companies 2" })).toBeTruthy();
    const table = await within(waiting).findByRole("table");
    const dana = within(table).getByRole("button", { name: "Dana Lim" }).closest("tr") as HTMLElement;
    expect(within(dana).getByText("Head of Talent")).toBeTruthy();
    expect(within(dana).getByText("Northwind Trading Sdn Bhd")).toBeTruthy();
    expect(within(dana).getByText("dana.lim@northwind.example")).toBeTruthy();
    expect(within(dana).getByText("1 Nov 2023")).toBeTruthy();
    expect(within(dana).getByText("2 jobs · 1 placement")).toBeTruthy();
    expect(within(dana).getByText("Keep")).toBeTruthy();
    expect(within(dana).getByText("active in the last 3 years; 1 placement on their jobs")).toBeTruthy();
    expect(within(waiting).getByRole("button", { name: "Dead 52" })).toBeTruthy();

    fireEvent.click(within(waiting).getByRole("tab", { name: "Companies 2" }));
    const nw = (await screen.findByRole("button", { name: "Northwind Trading Sdn Bhd" })).closest("tr") as HTMLElement;
    expect(within(nw).getByText("Wholesale")).toBeTruthy();
    expect(within(nw).getByText("Petaling Jaya, Selangor")).toBeTruthy();
  });

  it("gives each cell its column's heading, which a phone's cards show beside it", async () => {
    serve();
    renderWithClient(<WaitingList running={false} holding />);
    const row = (await screen.findByRole("button", { name: "Dana Lim" })).closest("tr") as HTMLElement;
    const heads = [...row.querySelectorAll("td[data-head]")].map((c) => c.getAttribute("data-head"));
    expect(heads).toEqual(["Company", "Email and phone", "Last active", "Sorted"]);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["", "Contact", ...heads, "Make live or leave out"]);
  });

  it("is shown for what was left out alone, with it on each tab under Left out", async () => {
    const get = serve((q) => list(q.view === "left_out" ? [MEI] : [], { counts: { companies: 0, contacts: 0, jobs: 0, placements: 0 },
      leftOut: { companies: 3, contacts: 14, jobs: 0, placements: 0 }, buckets: { keep: 0, check: 0, moved: 4, dead: q.view === "left_out" ? 10 : 0, unsorted: 0 } }));
    renderWithClient(<WaitingList running={false} holding={false} />);
    expect(await screen.findByText("No contacts waiting here.")).toBeTruthy();
    const both = screen.getByRole("group", { name: "Contacts waiting or left out" });
    expect(within(both).getByRole("button", { name: "Waiting 0" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(both).getByRole("button", { name: "Left out 14" }));
    const mei = (await screen.findByRole("button", { name: "Mei Tan" })).closest("tr") as HTMLElement;
    expect(within(mei).getByText("Left out by Farah Aziz, 22 Dec 2026")).toBeTruthy();
    expect(screen.getByRole("button", { name: "All 14" })).toBeTruthy(); // the buckets are of those left out
    expect(screen.getByRole("button", { name: "Dead 10" })).toBeTruthy();
    expect(queries(get)).toContainEqual({ entity: "contacts", view: "left_out" });

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "lim" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => { expect(queries(get)).toContainEqual({ entity: "contacts", view: "left_out", q: "lim" }); });
  });

  it("says when nothing left out matches, or is left out", async () => {
    serve((q) => (q.view ? list([]) : list([DANA])));
    renderWithClient(<WaitingList running={false} holding />);
    await screen.findByRole("button", { name: "Dana Lim" });
    fireEvent.click(screen.getByRole("button", { name: "Left out 0" }));
    expect(screen.queryByRole("button", { name: "Dana Lim" })).toBeNull(); // what waits is not shown, dimmed, as left out
    expect(await screen.findByText("Nothing left out here.")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "lim" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByText("No left out contacts match “lim”.")).toBeTruthy();
  });

  it("marks a record edited here", async () => {
    serve(() => list([item({ ...DANA, edited: true }), ARIF]));
    renderWithClient(<WaitingList running={false} holding />);
    const row = (await screen.findByRole("button", { name: "Dana Lim" })).closest("tr") as HTMLElement;
    expect(within(row).getByText("Edited")).toBeTruthy();
    expect(screen.getAllByText("Edited")).toHaveLength(1);
  });

  it("filters by bucket, searches and pages", async () => {
    const get = serve((q) => (q.after ? list([ARIF], { matched: 51 }) : list([DANA], { matched: 51, next: 50 })));
    renderWithClient(<WaitingList running={false} holding />);
    const waiting = await shown();
    fireEvent.click(within(waiting).getByRole("button", { name: "Check 1" }));
    await waitFor(() => { expect(queries(get)).toContainEqual({ entity: "contacts", bucket: "check" }); });
    expect(within(waiting).getByRole("button", { name: "Check 1" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(within(waiting).getByRole("searchbox", { name: "Search contacts by name or email" }), { target: { value: " gmail.com " } });
    fireEvent.click(within(waiting).getByRole("button", { name: "Search" }));
    await waitFor(() => { expect(queries(get)).toContainEqual({ entity: "contacts", bucket: "check", q: "gmail.com" }); });
    expect(await within(waiting).findByText("1–1 of 51")).toBeTruthy();
    fireEvent.click(within(waiting).getByRole("button", { name: "Next" }));
    await waitFor(() => { expect(queries(get)).toContainEqual({ entity: "contacts", bucket: "check", q: "gmail.com", after: 50 }); });
    expect(await within(waiting).findByRole("button", { name: "Arif Rahman" })).toBeTruthy();
    expect(within(waiting).getByText("51–51 of 51")).toBeTruthy();
  });

  it("goes back to the first page when fewer wait than when the page was asked for", async () => {
    let shrunk = false;
    const get = serve((q) => (q.after ? (shrunk ? list([]) : list([ARIF], { matched: 51 })) : list([DANA], { matched: 51, next: 50 })));
    renderWithClient(<WaitingList running={false} holding />);
    const waiting = await shown();
    shrunk = true;
    fireEvent.click(await within(waiting).findByRole("button", { name: "Next" }));
    fireEvent.click(await within(waiting).findByRole("button", { name: "Back to the first page" }));
    expect(await within(waiting).findByRole("button", { name: "Dana Lim" })).toBeTruthy();
    await waitFor(() => { expect(queries(get).filter((q) => q.after === undefined)).toHaveLength(2); }); // read again, not as it was
  });

  it("opens a record's every field on a click", async () => {
    const get = serve();
    renderWithClient(<WaitingList running={false} holding />);
    const waiting = await shown();
    fireEvent.click(await within(waiting).findByText("dana.lim@northwind.example"));
    const dialog = await screen.findByRole("dialog", { name: "Contact: Dana Lim" });
    expect(await within(dialog).findByText("company › companyId")).toBeTruthy();
    expect(within(dialog).getByText("1001")).toBeTruthy();
    expect(within(dialog).getByText(/Pay and fees are never shown/)).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/v1/jobadder/transfer/waiting/{recordId}", { signal: expect.any(AbortSignal) as AbortSignal, params: { path: { recordId: DANA.id } } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
  });

  it("says which would stay in the archive, and why, and whose details are gone", async () => {
    const rows: Partial<Record<string, Item[]>> = {
      companies: [item({ entity: "companies", name: "Kilat Express", stays: "in_bin" })],
      contacts: [item({ stays: "no_company" }), item({ ...ARIF, stays: "in_bin" }), item({ id: id("f"), stays: "company_left_out" })],
      jobs: [item({ entity: "jobs", name: "Driver", stays: "no_company" })],
      placements: [item({ entity: "placements", name: "JobAdder 7", stays: "no_start_date", forgotten: true }),
        item({ entity: "placements", id: id("d"), name: "Mei Tan", stays: "no_job" }),
        item({ entity: "placements", id: id("g"), name: "Farah Aziz", stays: "job_left_out" })],
    };
    serve((q) => list(rows[q.entity] ?? []));
    renderWithClient(<WaitingList running={false} holding />);
    expect(await screen.findByText("Stays in the archive: they have no company that goes live")).toBeTruthy();
    expect(screen.getByText("Stays in the archive: they or their company are in HyPlug’s Bin")).toBeTruthy();
    expect(screen.getByText("Stays in the archive: their company is left out")).toBeTruthy();
    expect(screen.getByText(/A row that says it stays in the archive is not brought in, whatever you tick/)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Companies 2" }));
    expect(await screen.findByText("Stays in the archive: it is in HyPlug’s Bin")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Jobs 1" }));
    expect(await screen.findByText("Stays in the archive: it has no company that goes live")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Placements 1" }));
    expect(await screen.findByText("Stays in the archive: it has no start date")).toBeTruthy();
    expect(screen.getByText("Stays in the archive: it has no job that goes live")).toBeTruthy();
    expect(screen.getByText("Stays in the archive: its job is left out")).toBeTruthy();
    expect(screen.getByText("Candidate deleted for good in HyPlug")).toBeTruthy();
  });

  it("says what is left once an earlier Make live brought in the rest", async () => {
    serve();
    renderWithClient(<WaitingList running={false} holding={false} />);
    expect(await screen.findByText(/What is still waiting in the archive after an earlier Make live/)).toBeTruthy();
    expect(screen.queryByText(/What Make live would bring/)).toBeNull();
  });
});

/** Answers each request when told to. */
function slowly() {
  const asked: { query: Query; signal: AbortSignal; answer: (l: List) => void }[] = [];
  const get = vi.spyOn(api, "GET").mockImplementation(((_: string, init: { signal: AbortSignal; params: { query: Query } }) =>
    new Promise((resolve) => { asked.push({ query: init.params.query, signal: init.signal, answer: (l) => { resolve(ok(l)); } }); })) as never);
  const last = async (query: Query) => {
    await waitFor(() => { expect(asked.at(-1)?.query).toEqual(query); });
    return asked.at(-1) as (typeof asked)[number];
  };
  return { get, asked, last };
}

describe("the JobAdder Waiting list while a page is on its way", () => {
  it("says it is loading at first, and in a tab opened for the first time", async () => {
    const { last } = slowly();
    renderWithClient(<WaitingList running={false} holding />);
    expect(within(screen.getByRole("region", { name: "Waiting list" })).getByText("Loading…")).toBeTruthy();
    (await last({ entity: "contacts" })).answer(list([DANA]));
    fireEvent.click(await screen.findByRole("tab", { name: "Companies 2" }));
    expect(within(screen.getByRole("tabpanel")).getByText("Loading…")).toBeTruthy();
    (await last({ entity: "companies" })).answer(list([NORTHWIND]));
    expect(await screen.findByRole("button", { name: "Northwind Trading Sdn Bhd" })).toBeTruthy();
    expect(screen.queryByText("Loading…")).toBeNull();
  });

  it("asks once for the contacts' first page, though the counts and the tab both read it", async () => {
    const { asked, last } = slowly();
    renderWithClient(<WaitingList running={false} holding />);
    (await last({ entity: "contacts" })).answer(list([DANA]));
    await screen.findByRole("button", { name: "Dana Lim" });
    expect(asked).toHaveLength(1);
  });

  it("dims the rows asked for before, says it is loading, and starts at the first row of the next page", async () => {
    const { last } = slowly();
    renderWithClient(<WaitingList running={false} holding />);
    (await last({ entity: "contacts" })).answer(list([DANA], { matched: 51, next: 50 }));
    const box = () => screen.getByRole("table").parentElement as HTMLElement;
    expect(await screen.findByText("1–1 of 51")).toBeTruthy();
    box().scrollTop = 900;
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(box().scrollTop).toBe(0);
    expect(box().getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("Loading…");
    (await last({ entity: "contacts", after: 50 })).answer(list([ARIF], { matched: 51 }));
    expect(await screen.findByText("51–51 of 51")).toBeTruthy();
    expect(box().getAttribute("aria-busy")).toBe("false");
    box().scrollTop = 900;
    fireEvent.click(screen.getByRole("button", { name: "Keep 1" }));
    expect(box().scrollTop).toBe(0);
    expect(screen.getByRole("status").textContent).toBe("Loading…");
  });

  it("leaves nothing out until the rows asked for are shown", async () => {
    const { last } = slowly();
    renderWithClient(<WaitingList running={false} holding />);
    (await last({ entity: "contacts" })).answer(list([DANA]));
    fireEvent.click(await screen.findByRole("button", { name: "Dead 52" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Dana Lim" })); // a row asked for before
    const act = within(screen.getByRole("group", { name: "Ticked" })).getByRole<HTMLButtonElement>("button", { name: "Leave out" });
    expect(act.disabled).toBe(true);
    (await last({ entity: "contacts", bucket: "dead" })).answer(list([ARIF]));
    await waitFor(() => { expect(act.disabled).toBe(false); });
  });

  it("lets go of a request nobody waits for any more", async () => {
    const { last } = slowly();
    renderWithClient(<WaitingList running={false} holding />);
    (await last({ entity: "contacts" })).answer(list([DANA]));
    fireEvent.click(await screen.findByRole("button", { name: "Keep 1" }));
    const keep = await last({ entity: "contacts", bucket: "keep" });
    expect(keep.signal.aborted).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Dead 52" }));
    await last({ entity: "contacts", bucket: "dead" });
    expect(keep.signal.aborted).toBe(true);
  });
});
