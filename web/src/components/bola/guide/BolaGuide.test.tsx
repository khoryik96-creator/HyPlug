import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BolaGuide } from "./BolaGuide";
import type { Step, Tour } from "./guideTypes";

const tour = (...steps: Step[]): Tour => ({ id: "t", title: "Format a CV", steps });
const FILES: Step = { at: { role: "tab", name: "CV & files" }, press: true, say: "Their CVs are here." };
const EXTRA: Step = { at: { role: "button", name: "Format another" }, press: true, maybe: true, say: "One more." };
const BLIND: Step = { at: { role: "tick", name: "Blind CV" }, say: "Tick this." };
const MAKE: Step = { at: { role: "button", name: "Format CV" }, say: "Then press this." };

const pressed = vi.fn();
/** A page with a tab that opens a form, as a candidate's does. */
function Page() {
  const [open, setOpen] = useState(false);
  return (
    <main>
      <button type="button" role="tab" onClick={() => { pressed("tab"); setOpen((o) => !o); }}>CV &amp; files</button>
      {open && <form onSubmit={(e) => { e.preventDefault(); pressed("made"); }}><label><input type="checkbox" /> Blind CV (no name)</label><button type="submit">Format CV</button></form>}
    </main>
  );
}

beforeEach(() => {
  // JSDOM draws nothing: everything there is on screen, in one place. Reduced motion: Bola does not fly, so the tests do not wait.
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), addEventListener: () => undefined, removeEventListener: () => undefined }));
  window.location.hash = "#/candidates";
  pressed.mockClear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const says = (words: string | RegExp) => screen.findByText(words, { selector: ".bola-guide-say" }, { timeout: 4000 });
const press = (name: string) => { fireEvent.click(screen.getByRole("button", { name, hidden: true })); };

describe("Bola flying through a tutorial", () => {
  it("opens what leads on, passes by what this page does not have, and leaves the making to the person", async () => {
    const onEnd = vi.fn();
    render(<><Page /><BolaGuide tour={tour(FILES, EXTRA, BLIND, MAKE)} onEnd={onEnd} /></>);
    await says("Their CVs are here.");
    expect(screen.getByText("1 of 4")).toBeTruthy(); // the one this page may not have is counted until it is passed by
    press("Go on");
    await says("Tick this.");
    expect(screen.getByText("2 of 3")).toBeTruthy();
    press("Next");
    await says("Then press this.");
    press("Got it");
    await waitFor(() => { expect(onEnd).toHaveBeenCalledTimes(1); });
    expect(pressed.mock.calls).toEqual([["tab"]]); // Bola opened the tab, once, and pressed nothing else
  });

  it("goes on when the person presses it themselves, and does not press it again", async () => {
    render(<><Page /><BolaGuide tour={tour(FILES, BLIND, MAKE)} onEnd={() => undefined} /></>);
    await says("Their CVs are here.");
    fireEvent.click(screen.getByRole("tab"));
    await says("Tick this.");
    fireEvent.click(screen.getByRole("checkbox"));
    await says("Then press this.");
    expect(pressed.mock.calls).toEqual([["tab"]]);
  });

  it("takes the light along: what was shown is not lit while the next thing is looked for", async () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 200, 80, 40));
    render(<><Page /><BolaGuide tour={tour(FILES, { at: { role: "button", name: "Not here yet" }, say: "Never." })} onEnd={() => undefined} /></>);
    await says("Their CVs are here.");
    const light = () => document.querySelector<HTMLElement>(".bola-guide-light")?.style;
    expect([light()?.width, light()?.height]).toEqual(["92px", "52px"]); // the tab, and a little around it
    press("Go on");
    await waitFor(() => { expect([light()?.width, light()?.height]).toEqual(["12px", "12px"]); }); // under the ball
  });

  it("is not begun anew when the page around it renders again", async () => {
    const { rerender } = render(<><Page /><BolaGuide tour={ONE} onEnd={() => undefined} /></>);
    await says("Their CVs are here.");
    press("Go on");
    await says("Tick this.");
    rerender(<><Page /><BolaGuide tour={ONE} onEnd={() => undefined} /></>);
    await act(async () => { await new Promise((r) => { setTimeout(r, 300); }); });
    expect(screen.getByText("Tick this.").className).toBe("bola-guide-say");
    expect(screen.getByText("2 of 2")).toBeTruthy();
    expect(pressed).toHaveBeenCalledTimes(1);
  });
  const ONE = tour(FILES, BLIND);

  it("waits for the person to open a record, and carries on there", async () => {
    const list: Step = { at: { role: "record", name: "#/candidates/cand_" }, pick: "candidate", say: "Open the one you want." };
    render(<><table><tbody><tr><td><a href="#/candidates/cand_1">Dana Lim</a></td></tr></tbody></table><BolaGuide tour={tour(list, { say: "This is their page." })} onEnd={() => undefined} /></>);
    await says("Open the one you want.");
    act(() => { window.location.hash = "#/jobs"; }); // elsewhere: still waiting
    await act(async () => { await new Promise((r) => { setTimeout(r, 50); }); });
    expect(screen.queryByText("This is their page.")).toBeNull();
    press("Open this one");
    await says("This is their page.");
    expect(window.location.hash).toBe("#/candidates/cand_1");
  });

  it("says so when the person keeps the page (a call being recorded)", async () => {
    const way: Step = { at: { role: "link", name: "Jobs" }, press: true, opens: "#/jobs", say: "Jobs is up here." };
    render(<><a href="#/jobs" onClick={(e) => { e.preventDefault(); }}>Jobs</a><BolaGuide tour={tour(way, BLIND)} onEnd={() => undefined} /></>);
    await says("Jobs is up here.");
    press("Go on");
    await says(/You chose to stay on this page/);
    expect(screen.queryByRole("button", { name: "Next", hidden: true })).toBeNull();
  });

  it("closes with Escape, and a press on its words does not shut a menu that is open under them", async () => {
    const onEnd = vi.fn(), outside = vi.fn();
    document.addEventListener("click", outside);
    render(<><Page /><BolaGuide tour={tour(BLIND_ON_TAB, MAKE)} onEnd={onEnd} /></>);
    await says("Look here.");
    fireEvent.click(screen.getByText("Look here."));
    document.removeEventListener("click", outside);
    expect(outside).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => { expect(onEnd).toHaveBeenCalled(); });
  });
  const BLIND_ON_TAB: Step = { at: { role: "tab", name: "CV & files" }, say: "Look here." };

  it("says what is missing when it is not on the page", { timeout: 15_000 }, async () => {
    render(<BolaGuide tour={tour({ ...MAKE, missing: "There is no CV yet." })} onEnd={() => undefined} />);
    expect(await screen.findByText("There is no CV yet.", {}, { timeout: 12_000 })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close", hidden: true })).toBeTruthy();
  });
});
