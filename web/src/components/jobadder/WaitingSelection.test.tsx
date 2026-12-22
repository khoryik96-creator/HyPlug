import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { failure, renderWithClient } from "../../test-utils";
import { goesWith } from "./LeaveOutDialog";
import { ARIF, change, DANA, dialogsWork, DRIVER, id, item, list, MEI, NORTHWIND, queries, sent, serve } from "./waitingFixtures";
import { WaitingList } from "./WaitingList";
import { MAX_TICKED, SelectionBar, useTicks } from "./WaitingSelection";

beforeAll(dialogsWork);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const box = (name: string) => screen.findByRole<HTMLInputElement>("checkbox", { name });
const press = async (name: string) => { fireEvent.click(await screen.findByRole("button", { name })); };
const bar = () => screen.queryByRole("group", { name: "Ticked" });
const show = (running = false) => renderWithClient(<WaitingList running={running} holding />);
/** The confirm's own Leave out, once what goes with it is known. */
const confirm = async (title: string) => {
  const dialog = await screen.findByRole("dialog", { name: title });
  const yes = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Leave out" });
  await waitFor(() => { expect(yes.disabled).toBe(false); });
  return { dialog, yes };
};
const page2 = item({ id: id("h"), name: "Farah Aziz" });
const twoPages = (q: { after?: number }) => (q.after ? list([page2], { matched: 325 }) : list([DANA, ARIF], { matched: 325, next: 50 }));

describe("ticking records of the Waiting list", () => {
  it("keeps the ticks across pages, and leaves those records out in one go", async () => {
    serve(twoPages);
    const post = change();
    show();
    expect(bar()).toBeNull();
    fireEvent.click(await box("Select Arif Rahman"));
    expect(screen.queryByRole("dialog")).toBeNull(); // the box ticks, it does not open the record
    expect(within(bar() as HTMLElement).getByText("1 selected")).toBeTruthy();
    await press("Next");
    fireEvent.click(await box("Select Farah Aziz"));
    expect(within(bar() as HTMLElement).getByText("2 selected")).toBeTruthy();
    fireEvent.click(within(bar() as HTMLElement).getByRole("button", { name: "Leave out" }));
    const { yes } = await confirm("Leave out 2 contacts?");
    fireEvent.click(yes);
    expect(await screen.findByText("2 contacts left out.")).toBeTruthy();
    expect(sent(post, "leave-out")).toEqual([{ entity: "contacts", ids: [ARIF.id, page2.id] }]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(bar()).toBeNull();
  });

  it("ticks and unticks the page with the box in the heading, which shows when some are ticked", async () => {
    serve();
    show();
    const all = await box("Select all on this page");
    fireEvent.click(await box("Select Dana Lim"));
    expect(all.checked).toBe(false);
    expect(all.indeterminate).toBe(true);
    fireEvent.click(all);
    expect((await box("Select Arif Rahman")).checked).toBe(true);
    expect(all.indeterminate).toBe(false);
    expect(within(bar() as HTMLElement).queryByRole("button", { name: /Select all/ })).toBeNull(); // all that match are ticked
    fireEvent.click(all);
    expect(bar()).toBeNull();
  });

  it("clears the ticks on another bucket, search, view or tab", async () => {
    serve((q) => (q.entity === "companies" ? list([NORTHWIND]) : list(q.view ? [MEI] : [DANA])));
    show();
    const again = async () => { fireEvent.click(await box("Select Dana Lim")); expect(bar()).toBeTruthy(); };
    await again();
    await press("Keep 1");
    expect(bar()).toBeNull();
    await again();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "dana" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(bar()).toBeNull();
    await again();
    fireEvent.click(screen.getByRole("tab", { name: "Companies 2" }));
    fireEvent.click(screen.getByRole("tab", { name: "Contacts 55" }));
    expect(bar()).toBeNull();
    await again();
    await press("Left out 0");
    expect(bar()).toBeNull();
  });

  it("takes all that match by the search and bucket, never by their ids", async () => {
    const get = serve(twoPages);
    const post = change();
    show();
    await press("Dead 52");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "lim" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => { expect(queries(get)).toContainEqual({ entity: "contacts", bucket: "dead", q: "lim" }); });
    await waitFor(() => { expect(screen.getByRole("table").parentElement?.getAttribute("aria-busy")).toBe("false"); });
    fireEvent.click(await box("Select Dana Lim"));
    await press("Select all 325 that match");
    expect(within(bar() as HTMLElement).getByText("All 325 that match are selected")).toBeTruthy();
    expect((await box("Select Arif Rahman")).checked).toBe(true);
    fireEvent.click(within(bar() as HTMLElement).getByRole("button", { name: "Leave out" }));
    const { yes } = await confirm("Leave out 325 contacts?");
    fireEvent.click(yes);
    expect(await screen.findByText("325 contacts left out.")).toBeTruthy();
    const match = { entity: "contacts", match: { bucket: "dead", q: "lim", matched: 325 } };
    expect(sent(post, "leave-out/check")).toEqual([match]);
    expect(sent(post, "leave-out")).toEqual([match]);
  });

  it("goes back to the page's other rows when one of all that match is unticked", async () => {
    serve(twoPages);
    show();
    fireEvent.click(await box("Select Dana Lim"));
    await press("Select all 325 that match");
    fireEvent.click(await box("Select Dana Lim"));
    expect(within(bar() as HTMLElement).getByText("1 selected")).toBeTruthy();
    expect((await box("Select Dana Lim")).checked).toBe(false);
    expect((await box("Select Arif Rahman")).checked).toBe(true);
  });

  it("keeps the bar, and what was just done, in sight under the page's top bar", async () => {
    const top = document.createElement("header");
    top.className = "topbar";
    Object.defineProperty(top, "offsetHeight", { value: 90 }); // two rows, on a phone
    document.body.append(top);
    try {
      serve();
      show();
      fireEvent.click(await box("Select Dana Lim"));
      expect(bar()?.closest<HTMLElement>(".jobadder-waiting-kind")?.style.getPropertyValue("--waiting-top")).toBe("94px");
    } finally {
      top.remove();
    }
  });

  it("ticks at most 500 one by one, and says so", () => {
    const page = Array.from({ length: 501 }, (_, i) => `jar_${String(i).padStart(26, "0")}`);
    const { result } = renderHook(() => useTicks(page));
    act(() => { result.current.tick(page, true); });
    expect(result.current.ids.size).toBe(MAX_TICKED);
    render(<SelectionBar selection={result.current} matched={900} view="waiting" busy={false} onAct={() => undefined} />);
    expect(screen.getByText("At most 500 can be ticked one by one. Use Select all that match.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Select all 900 that match" })).toBeTruthy();
  });
});

describe("leaving records out of Make live", () => {
  it("asks first, from the row's own button, and takes focus to what was done", async () => {
    let gone = false;
    serve(() => (gone ? list([ARIF], { leftOut: { companies: 0, contacts: 1, jobs: 0, placements: 0 } }) : list([DANA, ARIF])));
    const post = change({ check: { jobsWithoutContact: 2 }, leave: () => { gone = true; return undefined; } });
    show();
    await press("Leave out Dana Lim");
    const { dialog, yes } = await confirm("Leave out Dana Lim?");
    expect(within(dialog).getByText("2 jobs go live without their contact.")).toBeTruthy();
    expect(within(dialog).getByText("Nothing is deleted. They stay in the archive and you can put them back.")).toBeTruthy();
    expect(sent(post, "leave-out")).toEqual([]);
    fireEvent.click(yes);
    const said = await screen.findByText("1 contact left out.");
    expect(document.activeElement).toBe(said);
    expect(screen.queryByRole("button", { name: "Dana Lim" })).toBeNull(); // read again: it went, and is counted
    expect(screen.getByRole("button", { name: "Left out 1" })).toBeTruthy();
  });

  it("does nothing on Cancel", async () => {
    serve();
    const post = change();
    show();
    await press("Leave out Dana Lim");
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sent(post, "leave-out")).toEqual([]);
  });

  it("says what stays in the archive with each kind, and nothing about what does not", () => {
    const none = { contacts: 0, jobs: 0, placements: 0, invoices: 0, jobsWithoutContact: 0 };
    const same = "A company with the same name already in HyPlug is not touched.";
    expect(goesWith("companies", { ...none, count: 1, contacts: 14, jobs: 2, placements: 1, invoices: 1 })).toEqual([
      "With it, 14 contacts, 2 jobs, 1 placement and 1 invoice stay in the archive too, until you put the company back.", same]);
    expect(goesWith("companies", { ...none, count: 3, contacts: 1 })).toEqual(["With them, 1 contact stays in the archive too, until you put the companies back.", same]);
    expect(goesWith("companies", { ...none, count: 1 })).toEqual([same]);
    expect(goesWith("jobs", { ...none, count: 1, placements: 1, invoices: 2 })).toEqual(["With it, 1 placement and 2 invoices stay in the archive too, until you put the job back."]);
    expect(goesWith("contacts", { ...none, count: 1, jobsWithoutContact: 1 })).toEqual(["1 job goes live without its contact."]);
    expect(goesWith("placements", { ...none, count: 4 })).toEqual([]);
  });

  it("shows why it was refused, reads the list again and has them ticked anew", async () => {
    const get = serve();
    const words = "1 of these is not waiting any more: it was made live, left out or cleared since. Nothing was changed. Reload the list and try again.";
    change({ leave: () => failure("JOBADDER_NOT_WAITING", words, { count: 1 }, 409) });
    show();
    fireEvent.click(await box("Select Dana Lim"));
    const before = queries(get).length;
    fireEvent.click(within(bar() as HTMLElement).getByRole("button", { name: "Leave out" }));
    const { dialog, yes } = await confirm("Leave out 1 contact?");
    fireEvent.click(yes);
    expect(await within(dialog).findByText(words)).toBeTruthy();
    expect(yes.disabled).toBe(true);
    expect(queries(get).length).toBeGreaterThan(before);
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(bar()).toBeNull();
    expect(screen.queryByText(/left out\.$/)).toBeNull();
  });

  it("cannot leave out when what goes with it cannot be told", async () => {
    serve();
    change({ check: {} }).mockImplementation((() => Promise.resolve(failure("JOBADDER_WAITING_CHANGED", "The list changed since you looked.", { matched: 3 }, 409))) as never);
    show();
    await press("Leave out Dana Lim");
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("The list changed since you looked.")).toBeTruthy();
    expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Leave out" }).disabled).toBe(true);
  });

  it("leaves a company out from its opened record, and closes it", async () => {
    serve(undefined, () => ({ item: NORTHWIND, inHyplug: null, version: 0, editedBy: null, editedAt: null, editable: [], fields: [] }));
    const post = change({ check: { contacts: 14 } });
    show();
    fireEvent.click(await screen.findByRole("tab", { name: "Companies 2" }));
    await press("Northwind Trading Sdn Bhd");
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Company: Northwind Trading Sdn Bhd" })).getByRole("button", { name: "Leave out" }));
    const { dialog, yes } = await confirm("Leave out Northwind Trading Sdn Bhd?");
    expect(within(dialog).getByText(/With it, 14 contacts stay in the archive too/)).toBeTruthy();
    fireEvent.click(yes);
    expect(await screen.findByText("1 company left out.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sent(post, "leave-out")).toEqual([{ entity: "companies", ids: [NORTHWIND.id] }]);
  });

  it("goes back a page once every row of the last one is left out", async () => {
    const get = serve((q) => (q.after ? list([page2], { matched: 51 }) : list([DANA], { matched: 51, next: 50 })));
    change();
    show();
    await press("Next");
    await press("Leave out Farah Aziz");
    fireEvent.click((await confirm("Leave out Farah Aziz?")).yes);
    expect(await screen.findByText("1 contact left out.")).toBeTruthy();
    expect(await screen.findByText("1–1 of 51")).toBeTruthy();
    expect(queries(get).length).toBeGreaterThan(2);
  });
});

describe("putting records back", () => {
  const both = () => serve((q) => (q.view ? list([MEI, item({ id: id("h"), name: "Farah Aziz", leftOut: { by: null, at: "2026-12-22T04:00:00Z" } })], { matched: 14 }) : list([DANA])));

  it("undoes a leave-out by its id", async () => {
    serve();
    const post = change();
    show();
    await press("Leave out Dana Lim");
    fireEvent.click((await confirm("Leave out Dana Lim?")).yes);
    await press("Undo");
    expect(await screen.findByText("Put back: 3 contacts.")).toBeTruthy();
    expect(sent(post, "put-back")).toEqual([{ change: "jlo_01macb0000000000000000000z" }]);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("puts one, those ticked or all that match back from the Left out view", async () => {
    both();
    const post = change();
    show();
    await press("Left out 0");
    expect(await screen.findByText("Left out 22 Dec 2026")).toBeTruthy(); // by someone no longer in HyPlug
    await press("Put back Mei Tan");
    expect(await screen.findByText("1 contact put back on the waiting list.")).toBeTruthy();
    fireEvent.click(await box("Select all on this page"));
    fireEvent.click(within(bar() as HTMLElement).getByRole("button", { name: "Put back" }));
    expect(await screen.findByText("2 contacts put back on the waiting list.")).toBeTruthy();
    fireEvent.click(await box("Select Mei Tan"));
    await press("Select all 14 that match");
    fireEvent.click(within(bar() as HTMLElement).getByRole("button", { name: "Put back" }));
    expect(await screen.findByText("14 contacts put back on the waiting list.")).toBeTruthy();
    expect(sent(post, "put-back")).toEqual([{ entity: "contacts", ids: [MEI.id] }, { entity: "contacts", ids: [MEI.id, id("h")] }, { entity: "contacts", match: { matched: 14 } }]);
    expect(screen.queryByRole("dialog")).toBeNull(); // nothing to ask first
  });

  it("puts back from the opened record, which cannot be edited while left out", async () => {
    serve((q) => list(q.view ? [MEI] : [DANA]), () => ({ item: MEI, inHyplug: null, version: 1, editedBy: null, editedAt: null, fields: [],
      editable: [{ field: "email", value: null, sent: null, shown: null, sentShown: null, changed: false, required: false, hidesMoney: false, locked: false }] }));
    let refuse = true;
    const post = change({ put: () => (refuse ? failure("JOBADDER_TRANSFER_BUSY", "A run is going.", {}, 409) : undefined) });
    show();
    await press("Left out 0");
    await press("Mei Tan");
    const dialog = await screen.findByRole("dialog", { name: "Contact: Mei Tan" });
    expect(within(dialog).getByText("Left out by Farah Aziz, 22 Dec 2026. Put it back to edit it.")).toBeTruthy();
    await waitFor(() => { expect(within(dialog).queryByText("Loading…")).toBeNull(); });
    expect(within(dialog).queryByRole("button", { name: "Edit" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Put back" }));
    expect(await within(dialog).findByText("A run is going.")).toBeTruthy(); // said where it was pressed
    refuse = false;
    fireEvent.click(within(dialog).getByRole("button", { name: "Put back" }));
    expect(await screen.findByText("1 contact put back on the waiting list.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sent(post, "put-back")).toHaveLength(2);
  });

  it("says when an Undo comes too late, and offers it no more", async () => {
    serve();
    change({ put: () => failure("JOBADDER_NOT_WAITING", "These were already put back.", { count: 0 }, 409) });
    show();
    await press("Leave out Dana Lim");
    fireEvent.click((await confirm("Leave out Dana Lim?")).yes);
    await press("Undo");
    expect(await screen.findByText("These were already put back.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });
});

describe("while a run is going", () => {
  it("leaves nothing out, puts nothing back and says why", async () => {
    serve((q) => (q.entity === "jobs" ? list([DRIVER]) : list([DANA])));
    show(true);
    expect((await screen.findByRole<HTMLButtonElement>("button", { name: "Leave out Dana Lim" })).disabled).toBe(true);
    expect(screen.getByText("A run is going: changes can be made once it is done.")).toBeTruthy();
    fireEvent.click(await box("Select Dana Lim"));
    expect(within(bar() as HTMLElement).getByRole<HTMLButtonElement>("button", { name: "Leave out" }).disabled).toBe(true);
    await press("Dana Lim");
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Leave out" }).disabled).toBe(true);
  });
});
