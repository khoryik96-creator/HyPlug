// A page held "busy" (work that can be started again, as Find HR's search)
// is kept like one held live, its tone said; once it ends unseen it says it
// has nothing to save, unless live work finished there meanwhile (1.203.0).
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { FINISHED, FINISHED_BUSY, forgetPages, holdPage, letGoPage, releasePage, showPage, useKeptPages } from "./keptPages";

afterEach(() => { forgetPages(); });

const P = "#/companies/comp_1";
const kept = () => renderHook(() => useKeptPages()).result.current;

describe("a page kept busy", () => {
  it("says its tone; live work there says so first", () => {
    act(() => { showPage("#/jobs/jo_1"); holdPage(P, "find", "Finding HR people on LinkedIn", "busy"); });
    expect(kept()).toEqual([{ key: P, why: "Finding HR people on LinkedIn", done: false, tone: "busy" }]);
    act(() => { holdPage(P, "typed", "What you typed is not saved yet"); });
    expect(kept()[0]).toMatchObject({ why: "What you typed is not saved yet", tone: "live" });
  });

  it("finished unseen: nothing to save, unless live work finished there too", () => {
    act(() => { showPage("#/jobs/jo_1"); holdPage(P, "find", "Finding", "busy"); releasePage(P, "find"); });
    expect(kept()).toEqual([{ key: P, why: FINISHED_BUSY, done: true, tone: "busy" }]);
    act(() => { showPage(P); showPage("#/jobs/jo_1"); });
    expect(kept()).toEqual([]);
    act(() => { holdPage(P, "find", "Finding", "busy"); holdPage(P, "sort", "The call is being sorted"); });
    act(() => { releasePage(P, "sort"); releasePage(P, "find"); }); // the call sorted, then the search ended
    expect(kept()).toEqual([{ key: P, why: FINISHED, done: true, tone: "live" }]);
    act(() => { showPage(P); showPage("#/jobs/jo_1"); holdPage(P, "typed", "Typed", "live"); holdPage(P, "sort", "Sorting"); });
    act(() => { releasePage(P, "sort"); letGoPage(P, "typed"); }); // sorted, then the typing given up: the sorted call stays
    expect(kept()).toEqual([{ key: P, why: FINISHED, done: true, tone: "live" }]);
  });
});
