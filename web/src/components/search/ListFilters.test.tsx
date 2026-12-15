// The Filters button of the company and contact lists: its panel stays on a
// phone's screen, and the button is lit while the panel is open.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { ListFilters } from "./ListFilters";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.head.innerHTML = "";
});

it("drops its panel under the button, moved to stay 16px inside a phone's screen", () => {
  const width = window.innerWidth;
  window.innerWidth = 390;
  // On a phone the button wraps under the search field, at the left: 40px from the edge, 60px wide.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const at = this.classList.contains("list-filters") ? { left: 40, right: 100 } : { left: 0, right: 0 };
    return { ...at, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) };
  });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.classList.contains("list-filters-panel") ? 300 : 0;
  });
  try {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    const panel = screen.getByRole("group", { name: "Filters" });
    expect(panel.style.left, "ending under the button it would start at -200px: moved to 16px, 24px left of the button").toBe("-24px");
  } finally {
    window.innerWidth = width;
  }
});

it("lights the Filters button while its panel is open", () => {
  const style = document.createElement("style");
  style.textContent = readFileSync(join(process.cwd(), "src", "listTop.css"), "utf8");
  document.head.append(style);
  render(<Harness />);
  const button = screen.getByRole("button", { name: "Filters" });
  const lit = () => [...(style.sheet?.cssRules ?? [])].filter((r): r is CSSStyleRule => r instanceof CSSStyleRule)
    .filter((r) => r.style.getPropertyValue("background") !== "" && !r.selectorText.includes(":hover") && button.matches(r.selectorText)).length;
  const shut = lit();
  fireEvent.click(button);
  expect(lit()).toBeGreaterThan(shut);
});

function Harness() {
  const [open, setOpen] = useState(false);
  return <ListFilters on={0} open={open} onOpen={setOpen} onClearAll={() => undefined}><select aria-label="Type" /></ListFilters>;
}
