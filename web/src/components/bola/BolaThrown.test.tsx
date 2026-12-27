import { act, cleanup, fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { Bola } from "./Bola";
import { START_SIZE as BALL } from "./bolaSize";
import { type Vec } from "./bolaThrow";
import { useBolaThrow } from "./useBolaThrow";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const ALLOWED: Permission[] = ["assistant:use"];

function serve() {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled: true, usedPercent: 10 }));
    if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items: [] }));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
}

// Reduced motion: a thrown ball rests where it is let go (no flight to wait for).
function calm() {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
}

/** Drags the ball from where it is to (x, y) and lets go there. */
function drag(ball: HTMLElement, x: number, y: number, t = 1000) {
  fireEvent.pointerDown(ball, { clientX: 300, clientY: 20, button: 0, pointerType: "mouse", timeStamp: t });
  fireEvent.pointerMove(window, { clientX: 320, clientY: 60, timeStamp: t + 16 });
  fireEvent.pointerMove(window, { clientX: x, clientY: y, timeStamp: t + 32 });
  fireEvent.pointerUp(window, { clientX: x, clientY: y, timeStamp: t + 48 });
}

beforeEach(() => { localStorage.removeItem("hyplug.bola.spot"); localStorage.removeItem("hyplug.bola.side"); calm(); serve(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("throwing Bola's ball", () => {
  it("is dragged out of the top bar and rests where it is let go, kept in this browser; a drag never opens the chat", () => {
    renderWithClient(<Bola permissions={ALLOWED} />);
    const ball = screen.getByRole("button", { name: "Bola" });
    drag(ball, 200, 500);
    const thrown = screen.getByRole("button", { name: "Bola" });
    expect(thrown.className).toContain("floating");
    expect(thrown.style.top).not.toBe("");
    fireEvent.doubleClick(thrown);
    expect(screen.queryByRole("dialog", { name: "Bola" }), "the drag's own clicks are not a double-click").toBeNull();
    expect(localStorage.getItem("hyplug.bola.spot")).not.toBeNull();
    expect(localStorage.getItem("hyplug.bola.side"), "it rests on the left: the chat opens there").toBe("left");
  });

  it("still opens the chat with a double-click where it rests, docked on its side", async () => {
    renderWithClient(<Bola permissions={ALLOWED} />);
    drag(screen.getByRole("button", { name: "Bola" }), 200, 500);
    await new Promise((r) => { setTimeout(r, 550); }); // past the drag's own clicks
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    expect(chat.className).toContain("left");
    expect(screen.queryByRole("button", { name: "Bola" }), "the open chat stands in for the ball, never on top of it").toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Minimise" }));
    expect(screen.getByRole("button", { name: "Bola" }).className, "folded down, the ball is back where it rested").toContain("floating");
    fireEvent.click(screen.getByRole("button", { name: "Open the chat" }));
    expect(screen.queryByRole("button", { name: "Bola" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to a ball" }));
    const back = screen.getByRole("button", { name: "Bola" });
    expect(back.className).toContain("floating");
    await waitFor(() => { expect(document.activeElement, "focus goes back to the ball").toBe(back); });
  });

  it("stays in sight while it is dragged with the chat open, and steps aside for the chat once it rests", async () => {
    renderWithClient(<Bola permissions={ALLOWED} />);
    const home = screen.getByRole("button", { name: "Bola" });
    fireEvent.doubleClick(home);
    await screen.findByRole("dialog", { name: "Bola" });
    fireEvent.pointerDown(home, { clientX: 300, clientY: 20, button: 0, pointerType: "mouse", timeStamp: 5000 });
    fireEvent.pointerMove(window, { clientX: 320, clientY: 60, timeStamp: 5016 });
    fireEvent.pointerMove(window, { clientX: 200, clientY: 500, timeStamp: 5032 });
    expect(screen.getByRole("button", { name: "Bola" }).className, "under the pointer while dragged").toContain("floating");
    fireEvent.pointerUp(window, { clientX: 200, clientY: 500, timeStamp: 5048 });
    expect(screen.queryByRole("button", { name: "Bola" }), "at rest, the open chat stands in for it").toBeNull();
    expect(screen.getByRole("dialog", { name: "Bola" }).className, "the chat moved to its side").toContain("left");
  });

  it("goes home when dropped on the top bar, and comes back where it rested after a reload", () => {
    renderWithClient(<Bola permissions={ALLOWED} />);
    drag(screen.getByRole("button", { name: "Bola" }), 900, 400);
    cleanup();
    renderWithClient(<Bola permissions={ALLOWED} />);
    const again = screen.getByRole("button", { name: "Bola" });
    expect(again.className, "where it rested before").toContain("floating");
    drag(again, 400, 10, 3000);
    const home = screen.getByRole("button", { name: "Bola" });
    expect(home.className).not.toContain("floating");
    expect(localStorage.getItem("hyplug.bola.spot")).toBeNull();
  });
});

describe("the way of a thrown ball, for its trail (1.279.0)", () => {
  it("is told from where it sets out, where it is dragged, and where it bounces off the window's edge", async () => {
    vi.unstubAllGlobals(); // it flies
    const went: [Vec, string | undefined, number][] = [];
    const landed = vi.fn();
    const { result } = renderHook(() => useBolaThrow(landed, (at, how, when) => { went.push([at, how, when]); }));
    const ball = document.createElement("button"); // at the top left corner
    act(() => { result.current.press({ clientX: 10, clientY: 10, button: 0, pointerType: "mouse", timeStamp: 0 }, ball); });
    fireEvent.pointerMove(window, { clientX: 11, clientY: 11 });
    expect(went, "a press that shakes is no drag").toHaveLength(0);
    fireEvent.pointerMove(window, { clientX: 300, clientY: 300 });
    expect(went[0]?.slice(0, 2), "from its place, by its middle").toEqual([{ x: BALL / 2, y: BALL / 2 }, "start"]);
    expect(went[1]?.slice(0, 2)).toEqual([{ x: 290 + BALL / 2, y: 290 + BALL / 2 }, undefined]);
    for (const x of [450, 600, 750]) { await new Promise((r) => { setTimeout(r, 16); }); fireEvent.pointerMove(window, { clientX: x, clientY: 400 }); }
    fireEvent.pointerUp(window, { clientX: 760, clientY: 400 });
    await waitFor(() => { expect(went.some(([, how]) => how === "bounce")).toBe(true); }, { timeout: 4000 });
    await waitFor(() => { expect(landed).toHaveBeenCalledTimes(1); }, { timeout: 8000 });
    expect(went.filter(([, how]) => how === "start"), "one stretch, the drag and the flight").toHaveLength(1);
    for (const [at] of went) expect(at.x >= 0 && at.x <= window.innerWidth && at.y >= 0 && at.y <= window.innerHeight).toBe(true);
    const flight = went.slice(5).map(([, , when]) => when);
    expect(flight.length).toBeGreaterThan(10);
    expect([...flight].sort((a, b) => a - b), "in order").toEqual(flight);
  }, 15_000);
});
