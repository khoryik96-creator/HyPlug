import { afterEach, describe, expect, it, vi } from "vitest";

import { goTo, guardLeaving, mayLeave, stayIfGuarded } from "./leaveGuard";

afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ""; });

const link = (href: string) => {
  const a = document.createElement("a");
  a.href = href;
  a.textContent = "Somewhere";
  document.body.append(a);
  return a;
};
const click = (a: HTMLElement) => {
  const e = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
  a.dispatchEvent(e);
  return e;
};

describe("leaving a page that asks to stay", () => {
  it("stays, with the old address put back, while a guard says no", () => {
    const put = vi.spyOn(window.history, "replaceState").mockImplementation(() => undefined);
    let fine = false;
    const unguard = guardLeaving(() => fine);
    expect(mayLeave()).toBe(false);
    expect(stayIfGuarded({ oldURL: "http://localhost/#/candidates/cand_1/screening", newURL: "http://localhost/#/candidates" })).toBe(true);
    expect(put).toHaveBeenCalledWith(window.history.state, "", "http://localhost/#/candidates/cand_1/screening");
    fine = true;
    expect(stayIfGuarded({ oldURL: "x", newURL: "y" })).toBe(false);
    fine = false;
    unguard();
    expect(mayLeave()).toBe(true); // a guard removed asks nothing more
  });

  it("stops a link inside HyPlug before it goes into the history, and asks once when the person leaves", () => {
    const ask = vi.fn().mockReturnValue(false);
    const unguard = guardLeaving(ask);
    const a = link("#/candidates");
    expect(click(a).defaultPrevented).toBe(true); // stayed: no new history entry
    ask.mockReturnValue(true);
    expect(click(a).defaultPrevented).toBe(false);
    expect(stayIfGuarded({ oldURL: "http://localhost/#/x", newURL: "http://localhost/#/candidates" })).toBe(false);
    expect(ask).toHaveBeenCalledTimes(2); // not again when the address changes
    unguard();
    ask.mockClear();
    click(a);
    expect(ask).not.toHaveBeenCalled(); // no guard: links are not watched
  });

  it("goes from code (Bola's open) asking once, and not again when the address changes", () => {
    window.location.hash = "#/calls";
    const asked = vi.fn(() => false);
    const unguard = guardLeaving(asked);
    expect(goTo("#/candidates/cand_2")).toBe(false);
    expect(window.location.hash).toBe("#/calls");
    asked.mockReturnValue(true);
    expect(goTo("#/candidates/cand_2")).toBe(true);
    expect(window.location.hash).toBe("#/candidates/cand_2");
    expect(stayIfGuarded({ oldURL: "http://localhost/#/calls", newURL: "http://localhost/#/candidates/cand_2" })).toBe(false);
    expect(asked, "once for the refusal, once to go: the change of address does not ask again").toHaveBeenCalledTimes(2);
    unguard();
    window.location.hash = "";
  });
});
