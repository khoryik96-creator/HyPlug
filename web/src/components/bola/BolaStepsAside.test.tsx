import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { Bola } from "./Bola";
import { START_SIZE as BALL } from "./bolaSize";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const ALLOWED: Permission[] = ["assistant:use"];
// Where the company page's "Owner:" label is drawn (jsdom draws nothing: each element says where it is).
const OWNER = { left: 0, top: 460, right: 160, bottom: 500 };

beforeEach(() => {
  localStorage.removeItem("hyplug.bola.spot");
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/assistant" ? { enabled: true, usedPercent: 10 } : { items: [] }))) as never);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const r = this.classList.contains("owner") ? OWNER : { left: 0, top: 0, right: 0, bottom: 0 };
    return { ...r, x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top, toJSON: () => r };
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function Page({ owner }: { owner: boolean }) {
  return (
    <>
      <main>{owner && <span className="owner">Owner: <strong>Dana Lim</strong></span>}</main>
      <Bola permissions={ALLOWED} />
    </>
  );
}

const ballAt = () => {
  const b = screen.getByRole("button", { name: "Bola" });
  return { x: parseFloat(b.style.left), y: parseFloat(b.style.top) };
};
const onOwner = (p: { x: number; y: number }) => p.x < OWNER.right && p.x + BALL > OWNER.left && p.y < OWNER.bottom && p.y + BALL > OWNER.top;

describe("Bola's ball on a page (1.240.0)", () => {
  it("never rests on the page's Owner: label, and goes back to where it was let go once that is clear", async () => {
    const view = renderWithClient(<Page owner />);
    const ball = screen.getByRole("button", { name: "Bola" });
    // Let go at (8, 470): over the label (the ball is grabbed at its top left, as drawn here).
    fireEvent.pointerDown(ball, { clientX: 0, clientY: 0, button: 0, pointerType: "mouse", timeStamp: 1000 });
    fireEvent.pointerMove(window, { clientX: 40, clientY: 300, timeStamp: 1016 });
    fireEvent.pointerMove(window, { clientX: 8, clientY: 470, timeStamp: 1032 });
    fireEvent.pointerUp(window, { clientX: 8, clientY: 470, timeStamp: 1048 });
    expect(screen.getByRole("button", { name: "Bola" }).className).toContain("floating");
    const beside = ballAt();
    expect(onOwner(beside), JSON.stringify(beside)).toBe(false);
    expect(Math.hypot(beside.x - 8, beside.y - 470), "the nearest clear spot").toBeLessThan(80);
    view.rerender(<Page owner={false} />);
    await waitFor(() => { expect(ballAt()).toEqual({ x: 8, y: 470 }); });
  });

  it("steps off the label when a page with it opens under a ball resting there", async () => {
    const view = renderWithClient(<Page owner={false} />);
    const ball = screen.getByRole("button", { name: "Bola" });
    fireEvent.pointerDown(ball, { clientX: 0, clientY: 0, button: 0, pointerType: "mouse", timeStamp: 1000 });
    fireEvent.pointerMove(window, { clientX: 40, clientY: 300, timeStamp: 1016 });
    fireEvent.pointerMove(window, { clientX: 8, clientY: 470, timeStamp: 1032 });
    fireEvent.pointerUp(window, { clientX: 8, clientY: 470, timeStamp: 1048 });
    expect(ballAt()).toEqual({ x: 8, y: 470 });
    view.rerender(<Page owner />);
    await waitFor(() => { expect(onOwner(ballAt())).toBe(false); });
  });

  it("looks at the page again when the page changes, not when only Bola's own ball changes", async () => {
    renderWithClient(<Page owner={false} />);
    const ball = screen.getByRole("button", { name: "Bola" });
    fireEvent.pointerDown(ball, { clientX: 0, clientY: 0, button: 0, pointerType: "mouse", timeStamp: 1000 });
    fireEvent.pointerMove(window, { clientX: 40, clientY: 300, timeStamp: 1016 });
    fireEvent.pointerUp(window, { clientX: 40, clientY: 300, timeStamp: 1032 });
    const looks = vi.spyOn(Element.prototype, "getBoundingClientRect");
    const settle = () => new Promise((r) => setTimeout(r, 300));
    const say = (text: string) => { const p = document.createElement("p"); p.textContent = text; document.querySelector("main")?.append(p); };
    say("Bluewater Logistics");
    await settle();
    looks.mockClear();
    screen.getByRole("button", { name: "Bola" }).append(document.createElement("i"));
    await settle();
    expect(looks, "Bola's own change").not.toHaveBeenCalled();
    say("Owner: Mei Tan");
    await waitFor(() => { expect(looks).toHaveBeenCalled(); });
  });
});
