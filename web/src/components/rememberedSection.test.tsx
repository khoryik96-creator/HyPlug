import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useRememberedSection } from "./rememberedSection";

afterEach(() => { sessionStorage.clear(); vi.restoreAllMocks(); });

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

  it("works without storage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    const r = open("job:jo_1");
    act(() => { r.current[1]("activity"); });
    expect(r.current[0]).toBe("activity");
  });
});
