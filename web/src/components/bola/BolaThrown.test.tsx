import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { Bola } from "./Bola";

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
