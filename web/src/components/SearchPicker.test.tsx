import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithClient } from "../test-utils";
import { SearchPicker } from "./SearchPicker";

afterEach(cleanup);

const PEOPLE = [{ id: "cont_1", name: "Dana Lim" }, { id: "cont_2", name: "Dana Tan" }, { id: "cont_3", name: "Arif Rahman" }];

/** The picker in a form, as the forms have it. */
function show(over: Partial<Parameters<typeof SearchPicker>[0]> = {}) {
  const [onChange, onSubmit] = [vi.fn(), vi.fn((e: { preventDefault: () => void }) => { e.preventDefault(); })];
  renderWithClient(
    <form onSubmit={onSubmit}>
      <SearchPicker value={null} onChange={onChange} queryKey={["people"]} placeholder="Search people" noMatch="No one matches."
        search={(q) => Promise.resolve(PEOPLE.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())))} {...over} />
    </form>);
  const box = screen.getByPlaceholderText("Search people");
  return { onChange, box, type: (value: string) => { fireEvent.change(box, { target: { value } }); }, /** Whether the form would be submitted. */ enter: () => fireEvent.keyDown(box, { key: "Enter" }) };
}

describe("choosing a record by its name", () => {
  it("chooses the only one listed with Enter, and never submits the form while choosing", async () => {
    const onTyped = vi.fn();
    const p = show({ onTyped });
    p.type("dana");
    expect(p.enter()).toBe(false); // still searching
    await screen.findByRole("button", { name: "Dana Tan" });
    expect(p.enter()).toBe(false); // which of the two?
    expect(p.onChange).not.toHaveBeenCalled();
    p.type("dana t");
    await waitFor(() => { expect(screen.queryByRole("button", { name: "Dana Lim" })).toBeNull(); });
    await screen.findByRole("button", { name: "Dana Tan" });
    expect(p.enter()).toBe(false);
    expect(p.onChange).toHaveBeenCalledWith({ id: "cont_2", name: "Dana Tan" });
    expect(onTyped.mock.calls).toEqual([["dana"], ["dana t"]]);
  });

  it("leaves Enter in an empty search to the form", () => {
    expect(show().enter()).toBe(true);
  });

  it("does not choose with Enter where the name typed can be added as a new one", async () => {
    const p = show({ add: { label: (text) => `Add “${text}”`, onAdd: vi.fn() } });
    p.type("arif");
    await screen.findByRole("button", { name: "Arif Rahman" });
    expect(p.enter()).toBe(false);
    expect(p.onChange).not.toHaveBeenCalled();
  });
});
