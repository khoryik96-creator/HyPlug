import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ElementType, Fragment, StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FavDropdown } from "./FavDropdown";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const choices = ["Java", "Python"].map((v) => ({ value: v, label: v }));

describe("FavDropdown", () => {
  it("starts afresh after a click elsewhere", () => {
    render(<><FavDropdown aria-label="Add an IT skill" text="Add" noun="IT skills" choices={choices} onPick={() => undefined} /><p>elsewhere</p></>);
    fireEvent.click(screen.getByRole("button", { name: "Add an IT skill" }));
    fireEvent.change(screen.getByLabelText("Find IT skills"), { target: { value: "xyz" } });
    expect(screen.getByText("None match.")).toBeTruthy();
    fireEvent.mouseDown(screen.getByText("elsewhere"));
    fireEvent.click(screen.getByRole("button", { name: "Add an IT skill" }));
    expect(screen.getByLabelText<HTMLInputElement>("Find IT skills").value, "the old search is gone").toBe("");
    expect(screen.getByRole("button", { name: "Java" })).toBeTruthy();
  });

  it("gives the focus back to its button on Escape", () => {
    render(<FavDropdown aria-label="Add an IT skill" text="Add" noun="IT skills" choices={choices} onPick={() => undefined} />);
    const button = screen.getByRole("button", { name: "Add an IT skill" });
    fireEvent.click(button);
    fireEvent.keyDown(screen.getByLabelText("Find IT skills"), { key: "Escape" });
    expect(screen.queryByLabelText("Find IT skills")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  const countries = [
    { value: "MY", label: "Malaysia (MY)" }, { value: "SA", label: "Saudi Arabia (SA)", also: "ksa|saudi" }, { value: "GB", label: "United Kingdom (GB)", also: "uk|great britain" },
    { value: "UA", label: "Ukraine (UA)" }, { value: "AE", label: "United Arab Emirates (AE)", also: "uae|emirates" },
  ];
  /** The dropdown in a form, opened; type() types a word letter by letter, as people do. */
  function inAForm(Mode: ElementType = Fragment) {
    const onPick = vi.fn();
    const onSubmit = vi.fn((e: React.SyntheticEvent) => { e.preventDefault(); });
    render(<Mode><form onSubmit={onSubmit}><FavDropdown aria-label="Add a country" text="Add" noun="countries" choices={countries} onPick={onPick} /></form></Mode>);
    const button = screen.getByRole("button", { name: "Add a country" });
    fireEvent.click(button);
    const box = () => screen.getByLabelText<HTMLInputElement>("Find countries");
    const type = (word: string) => { for (let n = 1; n <= word.length; n++) fireEvent.change(box(), { target: { value: word.slice(0, n) } }); };
    return { onPick, onSubmit, button, box, type, shown: () => screen.queryAllByRole("listitem").map((x) => x.textContent) };
  }

  it("picks nothing while typing, and finds an item by its other names", () => {
    const { onPick, type, shown } = inAForm();
    type("saudi");
    expect(onPick).not.toHaveBeenCalled();
    expect(shown()).toEqual(["Saudi Arabia (SA)"]);
    type("uae");
    expect(shown()).toEqual(["United Arab Emirates (AE)"]);
    fireEvent.click(screen.getByRole("button", { name: "United Arab Emirates (AE)" }));
    expect(onPick.mock.calls).toEqual([["AE"]]);
  });

  it("picks the match on Enter and never sends the form around it", () => {
    const { onPick, onSubmit, button, box, type } = inAForm();
    const enter = () => fireEvent.keyDown(box(), { key: "Enter" });
    expect(enter(), "the browser's own Enter is stopped").toBe(false);
    type("united");
    enter();
    expect(onPick.mock.calls, "the first that starts with it").toEqual([["GB"]]);
    expect(document.activeElement, "back on the button").toBe(button);
    fireEvent.click(button);
    type("uk");
    enter();
    expect(onPick.mock.lastCall, "the one of that very name, not Ukraine").toEqual(["GB"]);
    fireEvent.click(button);
    type("arabia");
    enter();
    expect(onPick.mock.lastCall, "the only one left").toEqual(["SA"]);
    fireEvent.click(button);
    type("a");
    enter();
    type("nowhere");
    enter();
    expect(onPick).toHaveBeenCalledTimes(3);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it.each([0, 50])("opens its menu inside a narrow window (scrolled %i px sideways to its search box)", (scrolled) => {
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(390);
    vi.spyOn(window, "scrollX", "get").mockReturnValue(scrolled);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const left = 200 - scrolled + (parseFloat((this as HTMLElement).style.left) || 0);
      return { left, right: left + 360 } as DOMRect;
    });
    const { box } = inAForm(StrictMode);
    expect(box().closest<HTMLElement>(".fav-menu")?.style.left, "360 px wide: from 16 to 376").toBe("-184px");
  });
});
