import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { hashParam } from "../hashQuery";
import { useRememberedSection } from "./rememberedSection";

afterEach(() => { cleanup(); sessionStorage.clear(); vi.restoreAllMocks(); window.location.hash = ""; });

type Tab = "details" | "jobs" | "activity";
const open = (record: string, fromAddress: Tab | null = null) => renderHook(() => useRememberedSection<Tab>(record, fromAddress, "details")).result;

describe("the section a record opens on (1.204.0)", () => {
  it("is the one last chosen on that record, for this browser tab; the address still wins", () => {
    expect(open("company:comp_1").current[0]).toBe("details");
    const first = open("company:comp_1");
    act(() => { first.current[1]("jobs"); });
    expect(first.current[0]).toBe("jobs");
    expect(open("company:comp_1").current[0]).toBe("jobs");
    expect(open("company:comp_2").current[0], "another record: its own").toBe("details");
    expect(open("company:comp_1", "activity").current[0], "named in the address").toBe("activity");
  });

  it("remembers the section the address opened: opened again without it, the record is back on it (1.204.1)", () => {
    const first = open("company:comp_1");
    act(() => { first.current[1]("jobs"); });
    expect(open("company:comp_1", "activity").current[0], "the bell's link").toBe("activity");
    expect(open("company:comp_1").current[0], "from its chip or a list: where it was last").toBe("activity");
  });

  it("follows a link to one of its sections with the record open already, also the same link again (1.299.0)", async () => {
    window.location.hash = "#/companies/comp_1";
    const page = renderHook(() => useRememberedSection<Tab>("company:comp_1", (hashParam("tab") || null) as Tab | null, "details")).result;
    expect(page.current[0]).toBe("details");
    const link = "#/companies/comp_1?tab=activity";
    window.location.hash = link;
    await waitFor(() => { expect(page.current[0]).toBe("activity"); });
    expect(open("company:comp_1").current[0], "and is back on it").toBe("activity");
    act(() => { page.current[1]("jobs"); });
    expect(page.current[0]).toBe("jobs");
    act(() => { window.dispatchEvent(new HashChangeEvent("hashchange")); }); // the page is at that address: a link gives it again (giveAgain)
    expect(page.current[0]).toBe("activity");
    expect(open("company:comp_1").current[0]).toBe("activity");
  });

  it("stays on its section at a link to its page alone, or to another record", async () => {
    window.location.hash = "#/companies/comp_1?tab=activity";
    const page = renderHook(() => useRememberedSection<Tab>("company:comp_1", (hashParam("tab") || null) as Tab | null, "details")).result;
    act(() => { page.current[1]("jobs"); });
    const moved = async (to: string) => {
      const told = new Promise((r) => { window.addEventListener("hashchange", r, { once: true }); });
      await act(async () => { window.location.hash = to; await told; });
    };
    await moved("#/companies/comp_1");
    expect(page.current[0]).toBe("jobs");
    await moved("#/companies/comp_2?tab=activity");
    expect(page.current[0], "until that one's page is drawn").toBe("jobs");
    expect(open("company:comp_1").current[0]).toBe("jobs");
  });

  it("works without storage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    const r = open("job:jo_1");
    act(() => { r.current[1]("activity"); });
    expect(r.current[0]).toBe("activity");
  });
});
