import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { renderWithClient } from "../../test-utils";
import { ARIF, bar, box, change, confirm, DANA, dialogsWork, id, item, list, MEI, NORTHWIND, press, queries, sent, serve } from "./waitingFixtures";
import { WaitingList } from "./WaitingList";
import { MAX_TICKED, SelectionBar, useTicks } from "./WaitingSelection";

beforeAll(dialogsWork);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = () => renderWithClient(<WaitingList running={false} holding />);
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
    render(<SelectionBar selection={result.current} matched={900} view="waiting" busy={false} onAct={() => undefined} onMakeLive={() => undefined} />);
    expect(screen.getByText("At most 500 can be ticked one by one. Use Select all that match.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Select all 900 that match" })).toBeTruthy();
  });
});
