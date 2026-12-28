// A call's box shows what the AI has written for it so far after the person's
// own text, which stays theirs to type in.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { CallBox } from "./CallBox";
import { Field } from "./Field";

afterEach(() => { cleanup(); });

function Box({ was = "", coming, told = vi.fn() }: { was?: string; coming?: string; told?: (v: string) => void }) {
  const [v, setV] = useState(was);
  return <Field label="RFL"><CallBox rows={2} value={v} coming={coming} onValue={(t) => { told(t); setV(t); }} /></Field>;
}
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "RFL" });
/** What shows after the box's own text, and where it starts. */
const coming = () => document.querySelector(".call-box-coming");

it("shows the lines the AI has written so far under what was typed, which alone is the box's text", () => {
  const told = vi.fn();
  const { rerender } = render(<Box was="Referee sounded keen" told={told} />);
  expect(coming(), "nothing is being sorted").toBeNull();
  rerender(<Box coming={"- No growth\n- Boss left"} told={told} />);
  expect(box().value).toBe("Referee sounded keen");
  expect(coming()?.textContent, "where the lines will stand: under it").toBe("Referee sounded keen\n- No growth\n- Boss left");
  expect(coming()?.querySelector(".own")?.textContent, "its own text only holds the place").toBe("Referee sounded keen\n");
  expect(coming()?.getAttribute("aria-hidden"), "read out once it is in the box").toBe("true");
  expect(told).not.toHaveBeenCalled();
  // Typing goes on meanwhile: the lines move down with it, and are no part of it.
  fireEvent.change(box(), { target: { value: "Referee sounded keen\nCalls back Friday " } });
  expect(told).toHaveBeenLastCalledWith("Referee sounded keen\nCalls back Friday ");
  expect(coming()?.querySelector(".own")?.textContent).toBe("Referee sounded keen\nCalls back Friday \n");
});

it("starts at the top of an empty box, and is as high as its text", () => {
  render(<Box coming="- No growth" />);
  expect(coming()?.querySelector(".own")?.textContent).toBe("");
  expect(coming()?.textContent).toBe("- No growth");
  fireEvent.change(box(), { target: { value: "One\ntwo\nthree" } });
  expect(box().closest(".call-box")?.getAttribute("data-text"), "the copy that gives it its height").toBe("One\ntwo\nthree");
});
