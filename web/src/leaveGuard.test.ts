import { afterEach, describe, expect, it, vi } from "vitest";

import { guardLeaving, mayLeave, stayIfGuarded } from "./leaveGuard";

afterEach(() => { vi.restoreAllMocks(); });

describe("leaving a page that asks to stay", () => {
  it("stays, with the old address put back, while a guard says no", () => {
    const put = vi.spyOn(window.history, "replaceState").mockImplementation(() => undefined);
    let fine = false;
    const unguard = guardLeaving(() => fine);
    expect(mayLeave()).toBe(false);
    expect(stayIfGuarded({ oldURL: "http://localhost/#/candidates/cand_1/screening" })).toBe(true);
    expect(put).toHaveBeenCalledWith(window.history.state, "", "http://localhost/#/candidates/cand_1/screening");
    fine = true;
    expect(stayIfGuarded({ oldURL: "x" })).toBe(false);
    fine = false;
    unguard();
    expect(mayLeave()).toBe(true); // a guard removed asks nothing more
  });
});
