import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";

import { addTo } from "./dictation/CallTranscript";
import { KeepCaretTextarea } from "./KeepCaretTextarea";

afterEach(() => { cleanup(); });

/** A box, and the words a sort adds to it (as the call forms add them). */
function Box() {
  const [v, setV] = useState("Referee sounded keen, ");
  return (
    <>
      <label>RFL<KeepCaretTextarea value={v} onValue={setV} /></label>
      <button type="button" onClick={() => { setV((now) => addTo(now, "No growth since the merger.")); }}>sorted 1</button>
      <button type="button" onClick={() => { setV((now) => addTo(now, "Team keeps shrinking.")); }}>sorted 2</button>
    </>
  );
}
const addSorted = (n: 1 | 2) => { fireEvent.click(screen.getByRole("button", { name: `sorted ${String(n)}` })); }; // the box keeps the focus

it("leaves the cursor where the person is typing when sorted words are added to the box", () => {
  render(<Box />);
  const box = screen.getByLabelText<HTMLTextAreaElement>("RFL");
  box.focus();
  box.setSelectionRange(9, 9); // after "Referee s"
  fireEvent.select(box);
  act(() => { addSorted(1); });
  expect(box.value).toBe("Referee sounded keen, \nNo growth since the merger.");
  expect([box.selectionStart, box.selectionEnd], "not moved to the end").toEqual([9, 9]);

  box.setSelectionRange(22, 22); // at the end of what they typed, after its space
  fireEvent.select(box);
  act(() => { addSorted(2); });
  expect(box.selectionStart, "their space kept, and the cursor after it").toBe(22);
});

it("adds a sorted line under what a box has, keeping what was typed as it is", () => {
  expect(addTo("", "No growth.")).toBe("No growth.");
  expect(addTo("Wants more pay.", "No growth.")).toBe("Wants more pay.\nNo growth.");
  expect(addTo("Wants more pay.\n", "No growth.")).toBe("Wants more pay.\nNo growth.");
});
