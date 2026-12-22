import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { WaitingList } from "./WaitingList";

beforeAll(() => {
  if (typeof HTMLDialogElement.prototype.showModal !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
  }
  if (typeof HTMLDialogElement.prototype.close !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.open = false; } });
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type Item = Schemas["JobadderWaitingItem"];
type List = Schemas["JobadderWaitingList"];
type Query = { entity: string; bucket?: string; q?: string; after?: number };

const item = (over: Partial<Item>): Item => ({
  id: "jar_01macb0000000000000000000a", jobadderId: "1101", entity: "contacts", name: "Dana Lim", company: null, position: null, email: null,
  phone: null, website: null, industry: null, location: null, status: null, date: null, job: null, lastActive: null, jobs: null, placements: null,
  bucket: null, score: null, reasons: [], keptBack: false, stays: null, forgotten: false, edited: false, leftOut: null, ...over,
});

const DANA = item({ company: "Northwind Trading Sdn Bhd", position: "Head of Talent", email: "dana.lim@northwind.example", phone: "+60 12-555 1101",
  lastActive: "2023-11-01", jobs: 2, placements: 1, bucket: "keep", score: 92, reasons: ["active in the last 3 years", "1 placement on their jobs"] });
const ARIF = item({ id: "jar_01macb0000000000000000000b", jobadderId: "1102", name: "Arif Rahman", email: "arif.rahman@gmail.com", bucket: "check",
  jobs: 0, placements: 0, reasons: ["a personal email (gmail.com), not their company's"] });
const NORTHWIND = item({ id: "jar_01macb0000000000000000000c", entity: "companies", jobadderId: "1001", name: "Northwind Trading Sdn Bhd",
  industry: "Wholesale", location: "Petaling Jaya, Selangor", website: "https://www.northwind.example" });

const list = (items: Item[], over: Partial<List> = {}): List => ({
  counts: { companies: 2, contacts: 55, jobs: 1, placements: 1 }, leftOut: { companies: 0, contacts: 0, jobs: 0, placements: 0 },
  buckets: { keep: 1, check: 1, moved: 1, dead: 52, unsorted: 0 },
  items, matched: items.length, next: null, ...over,
});

/** Answers each kind's list by its query, and a record's details. */
function serve(answer: (q: Query) => List = (q) => (q.entity === "companies" ? list([NORTHWIND]) : list([DANA, ARIF]))) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string, init: { params: { query?: Query; path?: { recordId: string } } }) => {
    if (path === "/v1/jobadder/transfer/waiting/{recordId}") {
      return Promise.resolve(ok({ item: DANA, fields: [{ path: ["firstName"], value: "Dana" }, { path: ["company", "companyId"], value: "1001" }] }));
    }
    return Promise.resolve(ok(answer(init.params.query ?? { entity: "contacts" })));
  }) as never);
}

const queries = (get: ReturnType<typeof serve>) =>
  get.mock.calls.filter((c) => c[0] === "/v1/jobadder/transfer/waiting").map((c) => (c[1] as { params: { query: Query } }).params.query);

/** The list, once its first answer is in. */
const shown = async () => (await screen.findByRole("tab", { name: "Contacts 55" })).closest("section") as HTMLElement;

describe("the JobAdder Waiting list", () => {
  it("is not shown when nothing waits", async () => {
    const get = serve(() => list([], { counts: { companies: 0, contacts: 0, jobs: 0, placements: 0 }, buckets: { keep: 0, check: 0, moved: 0, dead: 0, unsorted: 0 } }));
    renderWithClient(<WaitingList running={false} holding />);
    await waitFor(() => { expect(screen.queryByRole("region", { name: "Waiting list" })).toBeNull(); });
    expect(get).toHaveBeenCalled();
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
      contacts: [item({ stays: "no_company" }), item({ ...ARIF, stays: "in_bin" })],
      jobs: [item({ entity: "jobs", name: "Driver", stays: "no_company" })],
      placements: [item({ entity: "placements", name: "JobAdder 7", stays: "no_start_date", forgotten: true }),
        item({ entity: "placements", id: "jar_01macb0000000000000000000d", name: "Mei Tan", stays: "no_job" })],
    };
    serve((q) => list(rows[q.entity] ?? []));
    renderWithClient(<WaitingList running={false} holding />);
    expect(await screen.findByText("Stays in the archive: they have no company that goes live")).toBeTruthy();
    expect(screen.getByText("Stays in the archive: they or their company are in HyPlug’s Bin")).toBeTruthy();
    expect(screen.getByText(/A row that says it stays in the archive is not brought in, whatever you tick/)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Companies 2" }));
    expect(await screen.findByText("Stays in the archive: it is in HyPlug’s Bin")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Jobs 1" }));
    expect(await screen.findByText("Stays in the archive: it has no company that goes live")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Placements 1" }));
    expect(await screen.findByText("Stays in the archive: it has no start date")).toBeTruthy();
    expect(screen.getByText("Stays in the archive: it has no job that goes live")).toBeTruthy();
    expect(screen.getByText("Candidate deleted for good in HyPlug")).toBeTruthy();
  });

  it("says what is left once an earlier Make live brought in the rest", async () => {
    serve();
    renderWithClient(<WaitingList running={false} holding={false} />);
    expect(await screen.findByText(/The contacts an earlier Make live left in the archive: their bucket was not ticked/)).toBeTruthy();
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
