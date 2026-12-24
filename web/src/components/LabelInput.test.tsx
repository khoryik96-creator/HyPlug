import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { type SyntheticEvent, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { failure, ok, renderWithClient } from "../test-utils";
import { LabelInput } from "./LabelInput";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** The tags in a form with something beside them, and what the company used before. */
function tags(start: string[] = [], used: unknown = ok({ tags: ["Relocate", "Hybrid only", "Audit"], skills: [], industries: [], specializations: [], certifications: [] })) {
  const get = vi.spyOn(api, "GET").mockResolvedValue(used);
  const onChange = vi.fn();
  const onSubmit = vi.fn((e: SyntheticEvent) => { e.preventDefault(); });
  function Tags() {
    const [value, setValue] = useState(start);
    return <form onSubmit={onSubmit}><LabelInput value={value} onChange={(v) => { setValue(v); onChange(v); }} /><button type="submit">Elsewhere</button></form>;
  }
  renderWithClient(<Tags />);
  return { get, onChange, onSubmit };
}
const add = () => screen.getByRole("button", { name: "Add a tag" });
const box = () => screen.getByLabelText<HTMLInputElement>("A new tag, or one used before");
const type = (value: string) => { fireEvent.change(box(), { target: { value } }); };
const chips = () => screen.queryAllByRole("button", { name: /^Remove / }).map((b) => b.getAttribute("aria-label")?.replace("Remove ", ""));

describe("the tag box", () => {
  it("adds what is typed on Enter or a comma, stays open for the next, and never adds one twice", () => {
    const { onChange, onSubmit } = tags(["Big 4"]);
    fireEvent.click(add());
    expect(document.activeElement, "ready to type").toBe(box());
    type("  Own   transport ");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(chips(), "its spaces tidied").toEqual(["Big 4", "Own transport"]);
    expect(box().value, "still open, empty again").toBe("");
    type("Relocate,");
    expect(chips()).toEqual(["Big 4", "Own transport", "Relocate"]);
    type("Audit, relocate, Contr"); // pasted
    expect(chips(), "what stands before a comma, less what is there").toEqual(["Big 4", "Own transport", "Relocate", "Audit"]);
    expect(box().value, "the rest is still being typed").toBe("Contr");
    onChange.mockClear();
    type("BIG 4");
    expect(screen.getByText("BIG 4 is one of theirs already.")).toBeTruthy();
    fireEvent.keyDown(box(), { key: "Enter" });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onChange, "nothing new: nothing to save").not.toHaveBeenCalled();
    expect(onSubmit, "Enter never sends the form around it").not.toHaveBeenCalled();
  });

  it("takes a pasted list in full, and lets one tag be as long as the server takes it", () => {
    tags();
    fireEvent.click(add());
    const list = ["Contract", "Night shift", "Speaks Mandarin", "Hybrid only", "Own transport", "Relocate"];
    type(`${list.join(", ")},${"x".repeat(70)}`);
    expect(chips()).toEqual(list);
    expect(box().value, "60 characters").toBe("x".repeat(60));
    expect(box().maxLength, "no limit on the box itself: it would cut the list").toBe(-1);
  });

  it("does not take the Enter that picks a word while writing Chinese or Malay with an input method", () => {
    const { onChange } = tags();
    fireEvent.click(add());
    type("审计");
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith(["审计"]);
  });

  it("offers the ones used before that match, less theirs, and what is typed when it is new", async () => {
    const { get } = tags(["Relocate"]);
    expect(get, "not asked for before the box is open").not.toHaveBeenCalled();
    fireEvent.click(add());
    const used = await screen.findByRole("list", { name: "Used before" });
    expect(within(used).getAllByRole("button").map((b) => b.textContent)).toEqual(["Hybrid only", "Audit"]);
    type("aud");
    expect(within(screen.getByRole("list", { name: "Used before" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Audit"]);
    expect(screen.getByRole("button", { name: "+ Add “aud”" }), "a new one can be pressed too").toBeTruthy();
    type("audit");
    expect(screen.queryByRole("button", { name: "+ Add “audit”" }), "the same word, spelled as before").toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Audit" }));
    expect(chips()).toEqual(["Relocate", "Audit"]);
    expect(screen.queryByLabelText("A new tag, or one used before"), "picked: closed").toBeNull();
    expect(document.activeElement, "the cursor is back where it was").toBe(add());
  });

  it("goes through what can be picked with the arrow keys, as the browser's own list of suggestions did", async () => {
    const { onChange } = tags(["Big 4"]);
    fireEvent.click(add());
    await screen.findByRole("list", { name: "Used before" });
    type("a");
    const press = (key: string, more = {}) => { fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more }); return document.activeElement?.textContent; };
    expect(["ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp"].map((key) => press(key)), "and stops at the last")
      .toEqual(["+ Add “a”", "Relocate", "Audit", "Audit", "Relocate"]);
    press("ArrowUp");
    press("ArrowUp");
    expect(document.activeElement, "back to typing").toBe(box());
    press("ArrowDown", { isComposing: true });
    press("Escape", { isComposing: true });
    expect(document.activeElement, "an input method's own keys are left to it").toBe(box());
    press("ArrowDown");
    press("ArrowDown");
    fireEvent.click(document.activeElement ?? document.body); // Enter on it
    expect(onChange.mock.calls).toEqual([[["Big 4", "Relocate"]]]);
  });

  it("closes on Escape adding nothing, and adds what is typed when going elsewhere on the page", () => {
    const { onChange } = tags(["Relocate"]);
    fireEvent.click(add());
    type("Audit");
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(screen.queryByLabelText("A new tag, or one used before")).toBeNull();
    expect(document.activeElement).toBe(add());
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(add());
    expect(box().value, "starts afresh").toBe("");
    type("Audit");
    fireEvent.mouseDown(screen.getByRole("button", { name: "Elsewhere" }));
    expect(onChange.mock.calls).toEqual([[["Relocate", "Audit"]]]);
    fireEvent.click(add());
    type("Hybrid only");
    act(() => { screen.getByRole("button", { name: "Elsewhere" }).focus(); }); // Tab out of it
    expect(onChange).toHaveBeenLastCalledWith(["Relocate", "Audit", "Hybrid only"]);
    expect(screen.queryByLabelText("A new tag, or one used before")).toBeNull();
  });

  it("removes one with ×, and works without the ones used before", async () => {
    const { get, onChange } = tags(["Relocate", "Audit"], failure("SERVICE_UNAVAILABLE", "Try again shortly.", undefined, 503));
    fireEvent.click(screen.getByRole("button", { name: "Remove Relocate" }));
    expect(onChange).toHaveBeenCalledWith(["Audit"]);
    fireEvent.click(add());
    await waitFor(() => { expect(get).toHaveBeenCalled(); });
    expect(screen.queryByRole("list", { name: "Used before" })).toBeNull();
    type("Contract");
    fireEvent.click(screen.getByRole("button", { name: "+ Add “Contract”" }));
    expect(chips()).toEqual(["Audit", "Contract"]);
  });
});
