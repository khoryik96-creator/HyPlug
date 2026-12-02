import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { Schemas } from "../api/client";
import { NewAdMenu } from "./NewAdMenu";

afterEach(() => { cleanup(); });

const jd = { id: "jdf_1", fileName: "Finance Manager JD.pdf", status: "read" } as Schemas["JdFile"];
const menu = (kept: Schemas["JdFile"][] = [jd]) => {
  const on = { onFromJd: vi.fn(), onBlank: vi.fn(), onFile: vi.fn() };
  render(<><NewAdMenu kept={kept} {...on} /><p>Elsewhere</p></>);
  fireEvent.click(screen.getByRole("button", { name: "New ad" }));
  return on;
};

it("works like a menu from the keyboard", () => {
  const on = menu();
  const items = screen.getAllByRole("menuitem");
  expect(document.activeElement, "the first choice has the focus").toBe(items[0]);
  fireEvent.keyDown(items[0] as HTMLElement, { key: "ArrowDown" });
  expect(document.activeElement).toBe(items[1]);
  fireEvent.keyDown(items[1] as HTMLElement, { key: "End" });
  expect(document.activeElement).toBe(items[2]);
  fireEvent.keyDown(items[2] as HTMLElement, { key: "ArrowDown" });
  expect(document.activeElement, "round to the top").toBe(items[0]);
  fireEvent.keyDown(items[0] as HTMLElement, { key: "ArrowUp" });
  expect(document.activeElement).toBe(items[2]);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("menu")).toBeNull();
  expect(document.activeElement, "back on New ad").toBe(screen.getByRole("button", { name: "New ad" }));
  expect(on.onBlank).not.toHaveBeenCalled();
});

it("closes on a click elsewhere, and skips a JD still being read", () => {
  menu([]);
  expect(screen.queryByRole("menuitem", { name: /From the job's JD/ })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: /Blank ad/ }));
  fireEvent.mouseDown(screen.getByText("Elsewhere"));
  expect(screen.queryByRole("menu")).toBeNull();
});
