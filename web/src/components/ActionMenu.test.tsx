import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { ActionMenu, MenuChoice } from "./ActionMenu";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const menu = (chosen = vi.fn()) => render(<>
  <ActionMenu label="Links" name="Links">
    {(close) => <>
      <MenuChoice note="On the careers page" onClick={() => { close(); chosen(); }}>Publish</MenuChoice>
      <a role="menuitem" href="https://example.com/careers" onClick={close}>Careers page</a>
    </>}
  </ActionMenu>
  <p>Elsewhere</p>
</>);

it("opens a named menu; a choice, Escape or a click elsewhere shuts it", () => {
  const chosen = vi.fn();
  menu(chosen);
  const button = screen.getByRole("button", { name: "Links" });
  expect(button.getAttribute("aria-haspopup")).toBe("menu");
  fireEvent.click(button);
  expect(button.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByRole("menu", { name: "Links" })).toBeTruthy();
  expect(screen.getByRole("menuitem", { name: /^Publish/ }).textContent).toBe("PublishOn the careers page");
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" });
  expect(document.activeElement, "a link is a choice too").toBe(screen.getByRole("menuitem", { name: "Careers page" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Careers page" }));
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.click(button);
  fireEvent.click(screen.getByRole("menuitem", { name: /^Publish/ }));
  expect(chosen).toHaveBeenCalledOnce();
  fireEvent.click(button);
  fireEvent.mouseDown(screen.getByText("Elsewhere"));
  expect(screen.queryByRole("menu")).toBeNull();
});

it("moves its list back inside the window, 16px from the edge (a phone)", () => {
  const at = (left: number, width: number) => vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockReturnValue({ left, right: left + width, top: 0, bottom: 0, width, height: 0, x: left, y: 0, toJSON: () => ({}) });
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 390 });
  menu();
  at(-60, 300);
  fireEvent.click(screen.getByRole("button", { name: "Links" }));
  expect(screen.getByRole("menu").style.transform, "off the left edge: moved right").toBe("translateX(76px)");
  fireEvent.keyDown(document, { key: "Escape" });
  at(200, 300);
  fireEvent.click(screen.getByRole("button", { name: "Links" }));
  expect(screen.getByRole("menu").style.transform, "off the right edge: moved left").toBe("translateX(-126px)");
  fireEvent.keyDown(document, { key: "Escape" });
  at(40, 300);
  fireEvent.click(screen.getByRole("button", { name: "Links" }));
  expect(screen.getByRole("menu").style.transform, "inside: left where it is").toBe("");
  Reflect.deleteProperty(document.documentElement, "clientWidth");
});

it("gives the focus back to its button once a choice is taken, as Escape does", () => {
  menu();
  const button = screen.getByRole("button", { name: "Links" });
  fireEvent.click(button);
  fireEvent.click(screen.getByRole("menuitem", { name: /^Publish/ }));
  expect(document.activeElement, "a button: not left on nothing").toBe(button);
  fireEvent.click(button);
  fireEvent.click(screen.getByRole("menuitem", { name: "Careers page" }));
  expect(document.activeElement, "a link").toBe(button);
});
