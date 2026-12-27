// The person's name in the top bar opens their menu: Your account, Settings,
// Help and Sign out (no longer on the bar itself).
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { nameOf } from "./bola/guide/findTarget";
import { ProfileMenu } from "./ProfileMenu";

afterEach(() => { cleanup(); });

it("opens Your account, Settings, Help and Sign out from the person's name, marking the page shown", () => {
  const signOut = vi.fn();
  render(<ProfileMenu name="Avery Tan" detail="recruiter · Demo company" initials="AT" current="help" onSignOut={signOut} />);
  const name = screen.getByText("Avery Tan");
  const button = name.closest("summary") as HTMLElement;
  // Called by the words on it (its picture's letters left out), so that it can be asked for by them.
  expect(nameOf(button)).toMatch(/^Your account: Avery Tan\s*recruiter · Demo company$/);
  const menu = name.closest("details") as HTMLDetailsElement;
  expect(menu.open).toBe(false);
  fireEvent.click(name);
  expect(menu.open).toBe(true);
  const list = screen.getByRole("group", { name: "Your account" });
  expect([...list.querySelectorAll("a, button")].map((el) => el.textContent)).toEqual(["Your account", "Settings", "Help", "Sign out"]);
  expect([...list.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["#/account", "#/settings", "#/help"]);
  expect(within(list).getByRole("link", { name: "Help" }).getAttribute("aria-current")).toBe("page");
  expect(within(list).getByRole("link", { name: "Settings" }).getAttribute("aria-current")).toBeNull();

  fireEvent.click(within(list).getByRole("link", { name: "Settings" }));
  expect(menu.open, "closed on choosing").toBe(false);

  fireEvent.click(name);
  fireEvent.keyDown(list, { key: "Escape" });
  expect(menu.open, "Escape closes it").toBe(false);

  fireEvent.click(name);
  fireEvent.click(within(list).getByRole("button", { name: "Sign out" }));
  expect(signOut).toHaveBeenCalledOnce();
  expect(menu.open).toBe(false);
});
