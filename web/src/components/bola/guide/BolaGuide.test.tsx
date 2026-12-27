import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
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

  // Every form's own button reads as the one that opened it: "Add job" made a job (review of 1.266.0).
  it("never sends a form that is open already, though its button has the same name, and shows what is in it", async () => {
    const made = vi.fn();
    render(<><form onSubmit={(e) => { e.preventDefault(); made(); }}><label>Job title <input /></label><button type="submit">Add job</button></form>
      <BolaGuide tour={tour({ at: { role: "button", name: "Add job" }, press: true, say: "Add job opens the form." }, { at: { role: "box", name: "Job title" }, say: "Its title." },
        { at: { role: "button", name: "Add job", near: "form" }, say: "Press Add job when it is right." })} onEnd={() => undefined} /></>);
    await says("Its title.");
    press("Next");
    await says("Press Add job when it is right.");
    expect(made).not.toHaveBeenCalled();
  });

  it("presses nothing once it is stopped", { timeout: 8000 }, async () => {
    render(<><Page /><BolaGuide tour={tour(FILES, BLIND)} onEnd={() => undefined} /></>);
    await says("Their CVs are here.");
    fireEvent.keyDown(document.body, { key: "Escape" });
    await later(3200); // longer than the words are given to be read
    expect(pressed).not.toHaveBeenCalled();
    expect(document.querySelector(".bola-guide-words.shown")).toBeNull();
  });
  /** Bola flies, about a second, to where things are. */
  const flying = () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 200, 80, 40));
  };
  const later = (ms: number) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });

  it("follows a button the page draws anew before Bola is there, and presses the new one", async () => {
    flying();
    const clicked = vi.fn();
    const Drawn = () => {
      const [n, setN] = useState(0);
      useEffect(() => { const t = setTimeout(() => { setN(1); }, 250); return () => { clearTimeout(t); }; }, []);
      return <button key={n} type="button" onClick={() => { clicked(n); }}>Edit contact</button>;
    };
    render(<><Drawn /><BolaGuide tour={tour({ at: { role: "button", name: "Edit contact" }, press: true, say: "Edit contact opens it." }, { say: "Done." })} onEnd={() => undefined} /></>);
    await waitFor(() => { expect(document.querySelector(".bola-guide-words.shown .bola-guide-say")?.textContent).toBe("Edit contact opens it."); }, { timeout: 4000 });
    press("Go on");
    await says("Done.");
    expect(clicked.mock.calls).toEqual([[1]]);
  });

  it("carries on when the person opens a record before Bola has reached the list", async () => {
    flying();
    const list: Step = { at: { role: "record", name: "#/candidates/cand_" }, pick: "candidate", say: "Open the one you want.", missing: "There is no candidate here yet." };
    const { rerender } = render(<><a href="#/candidates/cand_1">Dana Lim</a><BolaGuide tour={PICK(list)} onEnd={() => undefined} /></>);
    await later(200);
    act(() => { window.location.hash = "#/candidates/cand_1"; });
    rerender(<>{null}<BolaGuide tour={PICK(list)} onEnd={() => undefined} /></>);
    await says("This is their page.");
  });
  // "Open reports": Reports is the first page under More, so high that Bola scrolled to it, and any scroll shuts that menu.
  it("does not scroll for what is in the top bar, and opens a page whose link has gone", async () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(700, 40, 80, 24));
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const steps = tour({ at: { role: "link", name: "Reports" }, press: true, opens: "#/reports", say: "Reports is here." }, { say: "These are the reports." });
    const { rerender } = render(<><header className="topbar"><a href="#/reports">Reports</a></header><BolaGuide tour={steps} onEnd={() => undefined} /></>);
    await says("Reports is here.");
    expect(scrolled).not.toHaveBeenCalled();
    rerender(<><header className="topbar" /><BolaGuide tour={steps} onEnd={() => undefined} /></>);
    press("Go on");
    await says("These are the reports.");
    expect(window.location.hash).toBe("#/reports");
    Reflect.deleteProperty(Element.prototype, "scrollIntoView"); // JSDOM has none
  });

  it("scrolls along a strip of tabs, as a phone shows only part of it", async () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(window.innerWidth + 40, 300, 80, 24));
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    render(<><Page /><BolaGuide tour={tour(FILES)} onEnd={() => undefined} /></>);
    await says("Their CVs are here.");
    expect(scrolled).toHaveBeenCalledWith({ block: "nearest", inline: "center" });
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  it("keeps what it shows in the window while the page above it is still loading, unless the person scrolls", async () => {
    let top = 300;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(100, top, 80, 24));
    const scrolled = vi.fn(() => { top = 300; });
    Element.prototype.scrollIntoView = scrolled;
    render(<><Page /><BolaGuide tour={tour(BLIND_ON_TAB)} onEnd={() => undefined} /></>);
    await says("Look here.");
    await later(100);
    expect(scrolled).not.toHaveBeenCalled();
    top = 5000; // number tiles, drawn above it
    await waitFor(() => { expect(scrolled).toHaveBeenCalledTimes(1); });
    fireEvent.wheel(document.body);
    top = 5000;
    await later(100);
    expect(scrolled).toHaveBeenCalledTimes(1);
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  it("has the keyboard, so Enter goes on, unless the person is typing", async () => {
    render(<><Page /><button type="button">In a dialog</button><input aria-label="Notes" /><BolaGuide tour={tour(BLIND_ON_TAB, FILES, BLIND, MAKE)} onEnd={() => undefined} /></>);
    screen.getByText("In a dialog").focus();
    await says("Look here.");
    await waitFor(() => { expect(document.activeElement?.textContent).toBe("Next"); });
    screen.getByLabelText("Notes").focus();
    fireEvent.click(screen.getByRole("button", { name: "Next", hidden: true })); // by a click that takes no focus here
    await says("Their CVs are here.");
    await later(100);
    expect(document.activeElement).toBe(screen.getByLabelText("Notes"));
  });

  // Seen on a phone: the dashboard's own job links were still there when Bola looked, gone when "Open this one" was pressed.
  it("never goes on without a record when the one it pointed at has gone with its page", { timeout: 8000 }, async () => {
    const list: Step = { at: { role: "record", name: "#/candidates/cand_" }, pick: "candidate", say: "Open the one you want." };
    const steps = tour(list, { say: "This is their page." });
    const { rerender } = render(<><a href="#/candidates/cand_1">Dana Lim</a><BolaGuide tour={steps} onEnd={() => undefined} /></>);
    await says("Open the one you want.");
    rerender(<>{null}<BolaGuide tour={steps} onEnd={() => undefined} /></>);
    press("Open this one");
    await later(300);
    expect(screen.queryByText("This is their page.")).toBeNull();
    rerender(<><a href="#/candidates/cand_2">Omar Aziz</a><BolaGuide tour={steps} onEnd={() => undefined} /></>); // the list, drawn
    press("Open this one");
    await says("This is their page.");
    expect(window.location.hash).toBe("#/candidates/cand_2");
  });
  let made: Tour | null = null;
  const PICK = (list: Step) => (made ??= tour(list, { say: "This is their page." }));

  it("waits for a page still loading before passing by what not every page has", { timeout: 9000 }, async () => {
    let loading = true;
    const Late = () => {
      const [on, setOn] = useState(false);
      useEffect(() => { const t = setTimeout(() => { loading = false; setOn(true); }, 2200); return () => { clearTimeout(t); }; }, []);
      return on ? <button type="button">New mail</button> : <p>Loading…</p>;
    };
    render(<><Late /><BolaGuide loading={() => loading} tour={tour({ at: { role: "button", name: "New mail" }, maybe: true, say: "New mail starts one." }, { say: "That is all." })} onEnd={() => undefined} /></>);
    await says("New mail starts one.");
  });

  it("says so too when a link that is not a page of the menu is kept from opening", { timeout: 9000 }, async () => {
    render(<><a href="#/settings" onClick={(e) => { e.preventDefault(); }}>Settings</a><BolaGuide tour={tour({ at: { role: "link", name: "Settings" }, press: true, say: "Settings is here." }, BLIND)} onEnd={() => undefined} /></>);
    await says("Settings is here.");
    press("Go on");
    await says(/You chose to stay on this page/);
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
