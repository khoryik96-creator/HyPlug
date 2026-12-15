import { readFileSync } from "node:fs";
import { join } from "node:path";

import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../api/client";
import { RECRUITER, renderWithClient } from "../../test-utils";
import { rowsHigh, SHOWN_ROWS } from "./fiveRows";
import { ROWS, serveToday } from "./todayFixtures";
import { TodayList } from "./TodayList";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const PERMS: Permission[] = [...RECRUITER, "today:read", "emails:send", "notes:create", "pipeline:update", "leads:manage"];

/** jsdom lays nothing out: each row is 60px high, stacked from the list's top. */
function laidOut() {
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) { return this.tagName === "LI" ? 60 : 0; });
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
    return this.tagName === "LI" && this.parentElement ? [...this.parentElement.children].indexOf(this) * 60 : 0;
  });
}

async function shown(rows = ROWS) {
  serveToday(PERMS, rows);
  renderWithClient(<TodayList permissions={PERMS} />);
  await screen.findByRole("heading", { name: /^Today/ });
  return screen.getByRole("list");
}

describe("the Today list's five rows", () => {
  it("is as high as its first five rows, whatever their heights, and has nothing to cap when they all fit", () => {
    const list = document.createElement("ul");
    for (const [top, height] of [[0, 50], [50, 90], [140, 50], [190, 120], [310, 50], [360, 50]]) {
      const li = document.createElement("li");
      Object.defineProperty(li, "offsetTop", { value: top });
      Object.defineProperty(li, "offsetHeight", { value: height });
      list.append(li);
    }
    expect(SHOWN_ROWS).toBe(5);
    expect(rowsHigh(list)).toBe("360px");
    list.lastElementChild?.remove();
    expect(rowsHigh(list), "five rows: no cap").toBe("");
  });

  it("is never taller than 60% of the screen: on a phone five rows are taller than it", () => {
    const css = readFileSync(join(__dirname, "today.css"), "utf8");
    expect(css).toMatch(/\.td-rows\[data-capped\] \{ max-height: min\(var\(--rows-high\), 60vh\);/);
  });

  it("shows five of its nine rows and scrolls to the rest", async () => {
    laidOut();
    const list = await shown();
    expect(screen.getAllByRole("listitem")).toHaveLength(9);
    expect(list.style.getPropertyValue("--rows-high")).toBe("300px");
    expect(list.hasAttribute("data-capped"), "it scrolls").toBe(true);
  });

  it("is not capped with five rows or fewer, so a row's menu is never cut off", async () => {
    laidOut();
    const list = await shown(ROWS.slice(0, 5));
    expect(list.style.getPropertyValue("--rows-high")).toBe("");
    expect(list.hasAttribute("data-capped")).toBe(false);
  });

  it("opens a row's Later menu upwards when it would run past the list's foot", async () => {
    laidOut();
    const list = await shown();
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const bottom = this === list ? 300 : this.getAttribute("role") === "menu" ? 340 : 0;
      return { bottom, top: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) };
    });
    fireEvent.click(screen.getAllByRole("button", { name: /^Later:/ })[0] as HTMLElement);
    expect(screen.getByRole("menu").className).toBe("menu-list up");
  });

  it("opens it downwards when it fits", async () => {
    laidOut();
    await shown();
    fireEvent.click(screen.getAllByRole("button", { name: /^Later:/ })[0] as HTMLElement);
    expect(screen.getByRole("menu").className).toBe("menu-list");
  });
});
