import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setTitleCounts } from "./pageTitle";
import { DONE_ICON, FAILED_ICON, FRAME_MS, FRAMES, HIDDEN_STEP, importingIcon, setTabIcon, tabIconState, tabIconTurning } from "./tabIcon";

const none = { importing: 0, done: 0, failed: 0 };
const icon = () => document.querySelector<HTMLLinkElement>('link[rel~="icon"]');

beforeEach(() => {
  document.head.innerHTML = '<link rel="icon" type="image/svg+xml" href="/favicon.svg" />';
});

afterEach(() => {
  setTabIcon(none);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the browser tab's icon", () => {
  it("shows importing over failed, failed over done, and HyPlug's own with nothing to show", () => {
    expect(tabIconState({ importing: 1, done: 2, failed: 1 })).toBe("importing");
    expect(tabIconState({ importing: 0, done: 2, failed: 1 })).toBe("failed");
    expect(tabIconState({ importing: 0, done: 2, failed: 0 })).toBe("done");
    expect(tabIconState(none)).toBe("normal");
  });

  it("swaps the page's own icon link's address, and puts /favicon.svg back", () => {
    const link = icon();
    setTabIcon({ importing: 0, done: 1, failed: 0 });
    expect(icon()).toBe(link);
    expect(link?.getAttribute("href")).toBe(DONE_ICON);
    setTabIcon({ importing: 0, done: 1, failed: 1 });
    expect(link?.getAttribute("href")).toBe(FAILED_ICON);
    setTabIcon(none);
    expect(link?.getAttribute("href")).toBe("/favicon.svg");
    expect(document.querySelectorAll('link[rel~="icon"]')).toHaveLength(1);
  });

  it("draws each icon as an SVG, the ring at a new turn in each frame", () => {
    for (const url of [DONE_ICON, FAILED_ICON, importingIcon(0)]) expect(url.startsWith("data:image/svg+xml,%3Csvg")).toBe(true);
    const frames = new Set(Array.from({ length: FRAMES }, (_, n) => importingIcon(n)));
    expect(frames.size).toBe(FRAMES);
    expect(importingIcon(FRAMES)).toBe(importingIcon(0));
  });

  it("turns the ring only while one is importing", () => {
    vi.useFakeTimers();
    setTabIcon({ importing: 1, done: 0, failed: 0 });
    expect(icon()?.getAttribute("href")).toBe(importingIcon(0));
    expect(tabIconTurning()).toBe(true);
    vi.advanceTimersByTime(FRAME_MS);
    expect(icon()?.getAttribute("href")).toBe(importingIcon(1));
    vi.advanceTimersByTime(FRAME_MS * (FRAMES - 1));
    expect(icon()?.getAttribute("href")).toBe(importingIcon(0)); // round again
    setTabIcon({ importing: 2, done: 0, failed: 0 }); // still importing: keeps turning, not restarted
    expect(tabIconTurning()).toBe(true);
    vi.advanceTimersByTime(FRAME_MS);
    expect(icon()?.getAttribute("href"), "the frame counts on from where it was").toBe(importingIcon(1));
    setTabIcon({ importing: 0, done: 2, failed: 0 });
    expect(tabIconTurning()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(FRAME_MS * 3);
    expect(icon()?.getAttribute("href")).toBe(DONE_ICON);
  });

  it("holds the ring still for someone who asks for reduced motion", () => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(prefers-reduced-motion: reduce)", media: q }));
    setTabIcon({ importing: 1, done: 0, failed: 0 });
    expect(icon()?.getAttribute("href")).toBe(importingIcon(0));
    expect(tabIconTurning()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops the ring where it is when reduced motion is turned on while importing", () => {
    vi.useFakeTimers();
    let reduce = false;
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduce && q === "(prefers-reduced-motion: reduce)", media: q }));
    setTabIcon({ importing: 1, done: 0, failed: 0 });
    vi.advanceTimersByTime(FRAME_MS * 2);
    expect(icon()?.getAttribute("href")).toBe(importingIcon(2));
    reduce = true;
    vi.advanceTimersByTime(FRAME_MS * 5);
    expect(icon()?.getAttribute("href")).toBe(importingIcon(2));
    expect(tabIconTurning()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("turns a quarter turn a step in a background tab, where the browser runs the timer about once a second", () => {
    vi.useFakeTimers();
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    setTabIcon({ importing: 1, done: 0, failed: 0 });
    vi.advanceTimersByTime(FRAME_MS);
    expect(icon()?.getAttribute("href")).toBe(importingIcon(HIDDEN_STEP));
    expect(HIDDEN_STEP * 360 / FRAMES).toBe(90);
    hidden.mockReturnValue(false); // shown again: one frame a step
    vi.advanceTimersByTime(FRAME_MS);
    expect(icon()?.getAttribute("href")).toBe(importingIcon(HIDDEN_STEP + 1));
    hidden.mockRestore();
  });

  it("follows the bell's counts given to the title, title and icon together", () => {
    setTitleCounts({ importing: 0, done: 0, failed: 1 });
    expect(document.title).toBe("(1) HyPlug");
    expect(icon()?.getAttribute("href")).toBe(FAILED_ICON);
    setTitleCounts(none); // the bell opened
    expect(document.title).toBe("HyPlug");
    expect(icon()?.getAttribute("href")).toBe("/favicon.svg");
  });

  it("makes an icon link when the page has none", () => {
    document.head.innerHTML = "";
    setTabIcon({ importing: 0, done: 1, failed: 0 });
    expect(icon()?.getAttribute("href")).toBe(DONE_ICON);
    setTabIcon(none);
    expect(icon()?.getAttribute("href")).toBe("/favicon.svg");
  });
});
