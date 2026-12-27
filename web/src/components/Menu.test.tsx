import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Menu } from "./Menu";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** Opens the page's menu. */
function opened(container: HTMLElement) {
  const details = container.querySelector("details");
  if (!details) throw new Error("no menu");
  details.open = true;
  fireEvent(details, new Event("toggle"));
  return details;
}

describe("Menu", () => {
  it("closes with Esc, from its button too, and says the key was used", () => {
    const { container } = render(<Menu label="Call">{() => <button type="button">Ring</button>}</Menu>);
    const details = opened(container), summary = screen.getByText("Call");
    expect(fireEvent.keyDown(summary, { key: "Escape" }), "nothing else is to act on it").toBe(false);
    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(summary);
    expect(fireEvent.keyDown(summary, { key: "Escape" }), "closed: the key is the page's").toBe(true);
  });

  it("opens under its button, or over it where there is no room under it", () => {
    let top = 100;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(500, top, 34, 34));
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(150);
    const place = () => {
      const { container } = render(<Menu label="Call">{() => <button type="button">Ring</button>}</Menu>);
      const list = opened(container).querySelector<HTMLElement>(".menu-list");
      cleanup();
      return list?.style.top;
    };
    expect(place()).toBe("138px");
    top = window.innerHeight - 60;
    expect(place(), "its 150 px over the button").toBe(`${String(top - 154)}px`);
  });

  it("opens, runs an item and closes", () => {
    const chosen = vi.fn();
    const { container } = render(<Menu label="Invoice">{(close) => <button type="button" onClick={() => { close(); chosen(); }}>PDF</button>}</Menu>);
    const details = container.querySelector("details");
    if (!details) throw new Error("no menu");
    details.open = true;
    fireEvent(details, new Event("toggle"));
    expect(details.open).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "PDF" }));
    expect(chosen).toHaveBeenCalled();
    expect(details.open).toBe(false);
  });

  it("closes on a click outside it", () => {
    const { container } = render(<><Menu label="Invoice">{() => <button type="button">PDF</button>}</Menu><p>elsewhere</p></>);
    const details = container.querySelector("details");
    if (!details) throw new Error("no menu");
    details.open = true;
    fireEvent(details, new Event("toggle"));
    fireEvent.pointerDown(screen.getByRole("button", { name: "PDF" }));
    expect(details.open, "a click inside keeps it open").toBe(true);
    fireEvent.pointerDown(screen.getByText("elsewhere"));
    expect(details.open).toBe(false);
  });
});
