import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { GLOW_MS, glowClicked } from "./topbarGlow";

afterEach(() => { cleanup(); vi.useRealTimers(); });

function Bar() {
  return (
    <div onClickCapture={glowClicked}>
      <a className="topbar-shortcut" href="#/calendar" aria-label="Calendar">C</a>
      <details><summary className="topbar-shortcut" aria-label="Notifications">N</summary><a href="#/x">An item</a></details>
    </div>
  );
}

it("lights the icon clicked for a few seconds, and again from the start on a second click", () => {
  vi.useFakeTimers();
  render(<Bar />);
  const calendar = screen.getByRole("link", { name: "Calendar" });
  fireEvent.click(calendar);
  expect(calendar.hasAttribute("data-glow")).toBe(true);
  act(() => { vi.advanceTimersByTime(GLOW_MS - 500); });
  fireEvent.click(calendar);
  act(() => { vi.advanceTimersByTime(GLOW_MS - 100); });
  expect(calendar.hasAttribute("data-glow"), "a second click starts it again").toBe(true);
  act(() => { vi.advanceTimersByTime(200); });
  expect(calendar.hasAttribute("data-glow")).toBe(false);
});

it("lights the icon itself, not an item in a list it opened", () => {
  render(<Bar />);
  fireEvent.click(screen.getByText("An item"));
  expect(document.querySelector("[data-glow]")).toBeNull();
  fireEvent.click(screen.getByText("N"));
  expect(screen.getByText("N").hasAttribute("data-glow")).toBe(true);
});
