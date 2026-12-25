import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { failure, renderWithClient } from "../../test-utils";
import { ARIF, bar, box, DANA, dialogsWork, goes, id, item, list, making, MEI, NORTHWIND, press, queries, serve } from "./waitingFixtures";
import { WaitingList } from "./WaitingList";

beforeAll(dialogsWork);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = (running = false) => renderWithClient(<WaitingList running={running} holding />);
/** The bodies of the runs started. */
const runs = (post: ReturnType<typeof making>) =>
  post.mock.calls.filter((c) => c[0] === "/v1/jobadder/transfer/runs").map((c) => (c[1] as { body: unknown }).body);
/** The confirm, once what goes with it is known. */
const confirm = async (title: string) => {
  const dialog = await screen.findByRole("dialog", { name: title });
  await waitFor(() => { expect(within(dialog).queryByText(/^Checking/)).toBeNull(); });
  return { dialog, yes: within(dialog).getByRole<HTMLButtonElement>("button", { name: "Make live" }) };
};

describe("making only some waiting records live", () => {
  it("asks first, from the row's own button, saying what goes with it", async () => {
    serve();
    const post = making({ goes: goes({ companies: 1, contacts: 1 }) });
    show();
    await press("Make Dana Lim live");
    const { dialog, yes } = await confirm("Make Dana Lim live?");
    expect(within(dialog).getByRole("status").textContent).toBe("Goes into HyPlug: 1 company and 1 contact. A contact goes live with their company.");
    expect(within(dialog).queryByRole("checkbox")).toBeNull();
    expect(runs(post)).toEqual([]);
    fireEvent.click(yes);
    const said = await screen.findByText("Going live: 1 company and 1 contact. Its progress shows under Runs, below.");
    expect(document.activeElement).toBe(said);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(runs(post)).toEqual([{ action: "release", chosen: { entity: "contacts", ids: [id("a")], withAll: false } }]);
  });

  it("makes those ticked live, a company with all that waits with it only when asked", async () => {
    serve(() => list([NORTHWIND, item({ id: id("f"), entity: "companies", name: "Bluewater Foods" })]));
    const post = making({ count: 2, goes: goes({ companies: 2 }), withAll: goes({ companies: 2, contacts: 14, jobs: 1 }) });
    show();
    fireEvent.click(await screen.findByRole("tab", { name: /^Companies/ }));
    fireEvent.click(await box("Select Northwind Trading Sdn Bhd"));
    fireEvent.click(await box("Select Bluewater Foods"));
    fireEvent.click(within(bar() as HTMLElement).getByRole("button", { name: "Make live" }));
    const { dialog, yes } = await confirm("Make 2 companies live?");
    expect(within(dialog).getByRole("status").textContent).toBe("Goes into HyPlug: 2 companies.");
    const all = within(dialog).getByRole<HTMLInputElement>("checkbox");
    expect(all.checked).toBe(false);
    expect(all.closest("label")?.textContent).toContain("Also all that waits with these companies: 14 contacts and 1 job");
    fireEvent.click(all);
    expect(within(dialog).getByRole("status").textContent).toBe("Goes into HyPlug: 2 companies, 14 contacts and 1 job.");
    fireEvent.click(yes);
    await screen.findByText(/^Going live: 2 companies, 14 contacts and 1 job\./);
    expect(runs(post)).toEqual([{ action: "release", chosen: { entity: "companies", ids: [id("c"), id("f")], withAll: true } }]);
    expect(bar()).toBeNull(); // nothing ticked any more
  });

  it("makes all that match live by the search and the number shown", async () => {
    serve((q) => list([DANA, ARIF], { matched: q.q ? 2 : 55 }));
    const post = making({ count: 55, goes: goes({ contacts: 55 }) });
    show();
    fireEvent.click(await box("Select all on this page"));
    await press("Select all 55 that match");
    fireEvent.click(within(bar() as HTMLElement).getByRole("button", { name: "Make live" }));
    fireEvent.click((await confirm("Make 55 contacts live?")).yes);
    await screen.findByText(/^Going live: 55 contacts\./);
    expect(runs(post)).toEqual([{ action: "release", chosen: { entity: "contacts", match: { matched: 55 }, withAll: false } }]);
  });

  it("says what stays as its company is left out, and makes nothing live when that is all", async () => {
    serve();
    making({ stays: 1 });
    show();
    await press("Make Dana Lim live");
    const { dialog, yes } = await confirm("Make Dana Lim live?");
    expect(within(dialog).getByText(/^It stays in the archive: what it belongs to is left out\./)).toBeTruthy();
    expect(yes.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows why it was refused, and has them ticked anew from the list as it is now", async () => {
    const get = serve();
    making({ goes: goes({ contacts: 1 }) }, () => failure("JOBADDER_NOT_WAITING", "1 of these is not waiting any more.", undefined, 409));
    show();
    fireEvent.click(await box("Select Dana Lim"));
    fireEvent.click(within(bar() as HTMLElement).getByRole("button", { name: "Make live" }));
    const { dialog, yes } = await confirm("Make 1 contact live?");
    const before = queries(get).length;
    fireEvent.click(yes);
    expect(await within(dialog).findByText("1 of these is not waiting any more.")).toBeTruthy();
    await waitFor(() => { expect(queries(get).length).toBeGreaterThan(before); });
    expect(yes.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(bar()).toBeNull();
  });

  it("is offered in the record's details, but not for what would stay, what is left out, or while a run goes on", async () => {
    serve((q) => (q.view === "left_out" ? list([MEI]) : list([DANA, { ...ARIF, stays: "company_left_out" }], { leftOut: goes({ contacts: 1 }) })));
    making({ goes: goes({ contacts: 1 }) });
    show();
    expect((await screen.findByRole<HTMLButtonElement>("button", { name: "Make Arif Rahman live" })).disabled).toBe(true);
    await press("Dana Lim");
    const details = await screen.findByRole("dialog", { name: "Contact: Dana Lim" });
    fireEvent.click(within(details).getByRole("button", { name: "Make live" }));
    fireEvent.click((await confirm("Make Dana Lim live?")).yes);
    await screen.findByText(/^Going live: 1 contact\./);
    expect(screen.queryByRole("dialog")).toBeNull();
    await press("Left out 1");
    await screen.findByRole("button", { name: "Mei Tan" });
    expect(screen.queryByRole("button", { name: /^Make .* live$/ })).toBeNull();
    fireEvent.click(await box("Select Mei Tan"));
    expect(within(bar() as HTMLElement).queryByRole("button", { name: "Make live" })).toBeNull();
    cleanup();
    serve();
    show(true);
    expect((await screen.findByRole<HTMLButtonElement>("button", { name: "Make Dana Lim live" })).disabled).toBe(true);
  });
});
