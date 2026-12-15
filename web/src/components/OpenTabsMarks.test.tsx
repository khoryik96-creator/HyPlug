// The strip's look (1.204.0): a soft group per kind, starting with its icon
// and how many are open, the tabs white chips inside, every mark they had
// still on them; work going on behind that can be started again (Find HR)
// orange; a record open already and opened again from elsewhere moved to
// the left of its kind's row, glowing sky blue a moment.
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient, testMe } from "../test-utils";
import { FINISHED_BUSY, forgetPages, holdPage, releasePage } from "./keptPages";
import { AGAIN_MS, OpenTabs } from "./OpenTabs";
import { INLINE, markTabDone, MAX_TABS, nameTab, newestFirst, openTab, resetTabs, toLeft } from "./openRecords";

beforeEach(() => {
  resetTabs();
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/me" ? ok(testMe(["notifications:read"]))
    : ok({ unseen: 0, morningEmail: false, mutedKinds: [], asOf: "2026-12-15T02:00:00Z", items: [] as Schemas["Notification"][] }))) as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); forgetPages(); });

const strip = () => screen.getByRole("navigation", { name: "Open records" });
/** The chips in the row (not those in the "+N" and "All open" lists). */
const row = () => [...strip().querySelectorAll<HTMLElement>(".open-tab-group > .open-tab")];
const names = () => row().map((t) => t.querySelector(".open-tab-name")?.textContent);
const chip = (name: RegExp) => row().find((t) => name.test(t.querySelector(".open-tab-name")?.textContent ?? ""));
const link = (name: RegExp) => chip(name)?.querySelector("a") as HTMLAnchorElement;
/** Opens these records as tabs, named, without going to them. */
function have(records: [string, string][]) {
  act(() => { for (const [href, name] of records) { openTab(href, href.includes("/jobs/") ? "job" : "candidate"); nameTab(href, name); } });
}

describe("the open records strip, grouped", () => {
  it("starts each kind's group with its icon and how many of it are open, those under +N too", () => {
    have(Array.from({ length: 7 }, (_, n) => [`#/candidates/cand_0${String(n)}`, `Person ${String(n)}`] as [string, string]));
    have([["#/jobs/jo_01acc", "Accountant"]]);
    renderWithClient(<OpenTabs hash="#/dashboard" />);
    const people = screen.getByRole("group", { name: "Candidates" });
    const head = people.querySelector(".open-tab-group-head");
    expect(head?.querySelector("svg.open-tab-icon")).not.toBeNull();
    expect(head?.textContent).toBe("7");
    expect(head?.getAttribute("title")).toBe("7 candidates open");
    expect(within(people).getByText("+3")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Jobs" }).querySelector(".open-tab-group-head")?.getAttribute("title")).toBe("1 job open");
    expect(people.className).toContain("kind-candidate");
  });

  it("keeps every mark on the chips: on screen, picked, unseen, finished, live and busy", () => {
    have([["#/candidates/cand_01a", "Aina"], ["#/candidates/cand_01b", "Badrul"], ["#/candidates/cand_01c", "Chong"], ["#/candidates/cand_01d", "Devi"]]);
    act(() => {
      openTab("#/candidates/cand_01e", "candidate", true); nameTab("#/candidates/cand_01e", "Elena");
      markTabDone("#/candidates/cand_01c", "cv_formatted:1");
      holdPage("#/candidates/cand_01d/screening", "t", "A call is being recorded");
      holdPage("#/candidates/cand_01b", "t", "Finding HR people on LinkedIn", "busy");
    });
    renderWithClient(<OpenTabs hash="#/candidates/cand_01a" />);
    fireEvent.click(link(/Elena/), { ctrlKey: true });
    expect(chip(/Aina/)?.className).toContain("current");
    expect(chip(/Elena/)?.className).toContain("picked");
    expect(chip(/Elena/)?.className).toContain("unseen");
    expect(chip(/Elena/)?.querySelector(".open-tab-dot.new")).not.toBeNull();
    expect(chip(/Chong/)?.className).toContain("done");
    expect(chip(/Devi/)?.className).toContain("live");
    expect(chip(/Devi/)?.querySelector('.open-tab-dot.live[aria-label="A call is being recorded"]')).not.toBeNull();
    expect(chip(/Badrul/)?.className).toContain("busy");
    expect(chip(/Badrul/)?.className).not.toContain("live");
    expect(chip(/Badrul/)?.querySelector('.open-tab-dot.busy[aria-label="Finding HR people on LinkedIn"]')).not.toBeNull();
  });

  it("rings +N orange for a busy page under it, and asks to stop it before closing; once finished it closes without asking", () => {
    have(Array.from({ length: 7 }, (_, n) => [`#/candidates/cand_0${String(n)}`, `Person ${String(n)}`] as [string, string]));
    act(() => { holdPage("#/candidates/cand_00", "t", "Finding HR people on LinkedIn", "busy"); });
    renderWithClient(<OpenTabs hash="#/dashboard" />);
    expect(screen.getByText("+3").className).toBe("busy");
    const p0 = () => strip().querySelector('.open-tab-more a[href="#/candidates/cand_00"]')?.closest(".open-tab"); // under "+3"
    const closeP0 = () => { fireEvent.click(p0()?.querySelector(".open-tab-close") as HTMLElement); };
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    expect(p0()?.className).toContain("busy");
    closeP0();
    expect(ask).toHaveBeenCalledWith("Finding HR people on LinkedIn. Close and stop it?");
    act(() => { releasePage("#/candidates/cand_00", "t"); }); // ended while elsewhere: green
    expect(p0()?.className).toContain("done");
    expect(p0()?.querySelector(`[aria-label="${FINISHED_BUSY}"]`)).not.toBeNull();
    expect(screen.getByText("+3").className).toBe("done");
    ask.mockClear();
    closeP0();
    expect(ask).not.toHaveBeenCalled();
    expect(p0()).toBeUndefined();
  });
});

describe("a record opened again (1.204.0)", () => {
  it("moves to the left of its kind's row and glows sky blue a moment; gone to from its tab, it stays put", () => {
    vi.useFakeTimers();
    have([["#/candidates/cand_01a", "Aina"], ["#/candidates/cand_01b", "Badrul"], ["#/candidates/cand_01c", "Chong"], ["#/jobs/jo_01j", "Accountant"]]);
    const view = renderWithClient(<OpenTabs hash="#/candidates/cand_01c" />);
    expect(chip(/Chong/)?.className, "not as the app opens").not.toContain("again");
    view.rerender(<OpenTabs hash="#/candidates" />); // the list…
    view.rerender(<OpenTabs hash="#/candidates/cand_01b" />); // …and Badrul again from it
    expect(names()).toEqual(["Badrul", "Aina", "Chong", "Accountant"]);
    expect(chip(/Badrul/)?.className).toContain("again");
    act(() => { vi.advanceTimersByTime(AGAIN_MS); });
    expect(chip(/Badrul/)?.className).not.toContain("again");

    fireEvent.click(link(/Chong/)); // its own tab
    view.rerender(<OpenTabs hash="#/candidates/cand_01c" />);
    expect(names(), "the row does not shuffle").toEqual(["Badrul", "Aina", "Chong", "Accountant"]);
    expect(chip(/Chong/)?.className).not.toContain("again");

    view.rerender(<OpenTabs hash="#/candidates/cand_01d" />); // a new one: at the end, as before
    expect(names()).toEqual(["Badrul", "Aina", "Chong", "Candidate…", "Accountant"]);
  });

  it("comes left of a full row too, and from a link Ctrl-clicked elsewhere", () => {
    have(Array.from({ length: 7 }, (_, n) => [`#/candidates/cand_0${String(n)}`, `Person ${String(n)}`] as [string, string]));
    renderWithClient(<><OpenTabs hash="#/dashboard" /><a href="#/candidates/cand_04" data-testid="listed">Person 4</a></>);
    expect(names().slice(0, INLINE)).toEqual(["Person 6", "Person 5", "Person 4", "Person 3"]);
    act(() => { screen.getByTestId("listed").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true })); });
    expect(names().slice(0, INLINE)).toEqual(["Person 4", "Person 6", "Person 5", "Person 3"]);
    expect(chip(/^Person 4/)?.className).toContain("again");
  });

  it("counts as the latest opened: never the first under +N as its row fills, nor the first closed at the cap", () => {
    const view = renderWithClient(<OpenTabs hash="#/candidates/cand_01a" />);
    for (const id of ["b", "c"]) view.rerender(<OpenTabs hash={`#/candidates/cand_01${id}`} />);
    view.rerender(<OpenTabs hash="#/candidates" />);
    view.rerender(<OpenTabs hash="#/candidates/cand_01a" />); // the oldest, opened again from the list
    for (const id of ["d", "e", "f"]) view.rerender(<OpenTabs hash={`#/candidates/cand_01${id}`} />); // the row fills: "+2"
    const people = () => screen.getByRole("group", { name: "Candidates" });
    const inRow = () => row().map((t) => t.querySelector("a")?.getAttribute("href"));
    expect(within(people()).getByText("+2")).toBeTruthy();
    expect(inRow(), "opened again after b and c: in the row, they under +2").toContain("#/candidates/cand_01a");
    expect(inRow()).not.toContain("#/candidates/cand_01b");
    for (let n = 10; n < 10 + MAX_TABS - 6; n++) view.rerender(<OpenTabs hash={`#/jobs/jo_01j${String(n)}`} />); // 30 open
    view.rerender(<OpenTabs hash="#/jobs/jo_01jlast" />); // one more: the one opened longest ago closes
    const open = [...strip().querySelectorAll(".open-tab a")].map((a) => a.getAttribute("href"));
    expect(open).not.toContain("#/candidates/cand_01b");
    expect(open).toContain("#/candidates/cand_01a");
    expect(screen.getByText(`All open (${String(MAX_TABS)})`)).toBeTruthy();
  });

  it("never closes the tab of the page on screen at the cap, when records are opened behind it", () => {
    window.location.hash = "#/candidates/cand_01here";
    renderWithClient(<OpenTabs hash="#/candidates/cand_01here" />);
    act(() => { for (let n = 10; n < 10 + MAX_TABS; n++) openTab(`#/jobs/jo_01j${String(n)}`, "job", true, true); }); // Ctrl-clicked from it
    const open = [...strip().querySelectorAll(".open-tab a")].map((a) => a.getAttribute("href"));
    expect(open, "the page you are on keeps its tab").toContain("#/candidates/cand_01here");
    expect(open).not.toContain("#/jobs/jo_01j10"); // the oldest of the others went
    expect(screen.getByText(`All open (${String(MAX_TABS)})`)).toBeTruthy();
    window.location.hash = "";
  });

  it("ranks tabs by when they were opened, the oldest kept before 1.204.0 by their place (pure)", () => {
    const list = [{ h: "old1" }, { h: "late", at: 9 }, { h: "old2" }, { h: "mid", at: 3 }];
    expect(newestFirst(list).map((t) => t.h)).toEqual(["late", "mid", "old2", "old1"]);
  });

  it("is put where its row shows it first (pure)", () => {
    const t = (href: string, kind: "candidate" | "job" = "candidate") => ({ href, kind });
    const [a, b, j, c] = [t("a"), t("b"), t("j", "job"), t("c")];
    expect(toLeft([a, b, j, c], c).map((x) => x.href)).toEqual(["c", "a", "b", "j"]);
    expect(toLeft([j, a], a).map((x) => x.href)).toEqual(["j", "a"]);
    const full = Array.from({ length: INLINE + 2 }, (_, n) => t(`p${String(n)}`));
    expect(toLeft(full, full[1] as (typeof full)[number]).at(-1)?.href, "a full row shows its newest on the left").toBe("p1");
  });
});
