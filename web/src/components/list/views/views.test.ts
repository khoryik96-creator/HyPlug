import { describe, expect, it } from "vitest";

import { EMPTY } from "../../search/candidateSearch";
import { companyFilter, NO_COMPANY_FILTERS } from "../companyFilters";
import { contactFilter, NO_CONTACT_FILTERS, NOT_SET } from "../contactFilters";
import { candidateViews, companyViews, contactViews } from "./readyViews";
import { isNarrowed, isReady, readSaved, sameFind, sameFilters, type Shown } from "./views";

const ALL = { notes: true, jobs: true, pipeline: true, leads: true };
const NONE = { notes: false, jobs: false, pipeline: false, leads: false };
const shown = (more: Partial<Shown<typeof EMPTY>> = {}): Shown<typeof EMPTY> => ({ q: "", byMeaning: false, filters: EMPTY, owners: [], folder: null, sort: "newest", ...more });
const labels = (views: { label: string }[]) => views.map((v) => v.label);

describe("a list's views", () => {
  it("offer what the person may see, and the roles and categories the agency has, as it calls them", () => {
    expect(labels(candidateViews(ALL))).toEqual(["All", "Looking out", "Free within a month", "On a job now", "Not spoken to in 90 days"]);
    expect(labels(candidateViews({ ...ALL, pipeline: false, notes: false }))).toEqual(["All", "Looking out", "Free within a month"]);
    const roles = [{ key: "hiring_manager", label: "Boss" }, { key: "hr", label: "People team" }, { key: "director", label: "Director" }];
    expect(labels(contactViews(ALL, roles))).toEqual(["All", "People team", "Hiring managers", "With open jobs", "Quiet for 60 days", "Has left"]);
    expect(labels(contactViews(NONE, [{ key: "director", label: "Director" }]))).toEqual(["All", "Has left"]);
    const categories = ["signed_client", "vip_client", "prospective_client", "unknown"].map((key) => ({ key, label: key }));
    expect(labels(companyViews(ALL, categories))).toEqual(["All", "Signed", "VIP", "Prospects", "Hiring, no job with us", "Quiet for 60 days"]);
    expect(labels(companyViews({ ...ALL, leads: false, notes: false }, []))).toEqual(["All"]);
  });

  it("are on when the list shows their filters and no more, whatever is typed", () => {
    const [all, looking] = candidateViews(ALL);
    if (!all || !looking) throw new Error("views");
    const on = shown({ filters: { ...EMPTY, availability: ["looking"] } });
    expect([isReady(all, shown()), isReady(looking, on), isReady(looking, { ...on, q: "sales" })]).toEqual([true, true, true]);
    expect([isReady(all, on), isReady(looking, { ...on, owners: ["me"] }), isReady(looking, { ...on, folder: "fld_1" })]).toEqual([false, false, false]);
  });

  it("ask the server for no more than what is chosen, by its names", () => {
    expect([contactFilter(NO_CONTACT_FILTERS, undefined), companyFilter(NO_COMPANY_FILTERS, null)]).toEqual([{}, {}]);
    expect(contactFilter({ role: NOT_SET, status: "active", stale: true, withOpenJobs: true, quietDays: 60 }, "fld_1"))
      .toEqual({ roleNotSet: true, status: "active", stale: true, withOpenJobs: true, quietDays: 60, folder: "fld_1" });
    expect(companyFilter({ ...NO_COMPANY_FILTERS, category: "vip_client", hiringElsewhere: true, quietDays: 30 }, "fld_1"))
      .toEqual({ category: "vip_client", hiringElsewhere: true, quietDays: 30, folder: "fld_1" });
  });

  it("find the same whatever the order of the filters, or of the list", () => {
    const a = shown({ filters: { ...EMPTY, availability: ["looking", "passive"] }, owners: ["me", "usr_2"], sort: "name" });
    const b = shown({ filters: { ...EMPTY, availability: ["passive", "looking"] }, owners: ["usr_2", "me"] });
    expect(sameFind(a, b)).toBe(true);
    expect(sameFind({ ...a, q: " sales " }, { ...b, q: "sales" })).toBe(true);
    expect(sameFind({ ...a, q: "sales" }, b)).toBe(false);
    expect(sameFind({ ...a, byMeaning: true }, b), "nothing typed to look for by meaning").toBe(true);
    expect(sameFind({ ...a, q: "sales", byMeaning: true }, { ...b, q: "sales" })).toBe(false);
    expect(sameFind({ ...a, folder: "fld_1" }, b)).toBe(false);
    expect(sameFilters(EMPTY, { ...EMPTY })).toBe(true);
  });

  it("can be saved once anything is typed or chosen; the order alone is nothing to save", () => {
    expect([shown(), shown({ q: "  " }), shown({ sort: "name" })].map((s) => isNarrowed(s, EMPTY))).toEqual([false, false, false]);
    expect([shown({ q: "sales" }), shown({ owners: ["me"] }), shown({ folder: "fld_1" }), shown({ filters: { ...EMPTY, onJob: true } })].map((s) => isNarrowed(s, EMPTY))).toEqual([true, true, true, true]);
  });

  it("saved ones come back whole, less what this version does not know", () => {
    const kept = shown({ q: "sales", byMeaning: true, filters: { ...EMPTY, availability: ["looking"], quietDays: 90, onJob: true }, owners: ["me"], folder: "fld_1", sort: "name" });
    expect(readSaved(JSON.parse(JSON.stringify(kept)), EMPTY)).toEqual(kept);
    expect(readSaved({ filters: { role: "hr", quietDays: "60", moon: "full", withOpenJobs: 1 }, owners: ["me", 7], q: 3, folder: "" }, NO_CONTACT_FILTERS))
      .toEqual({ q: "", byMeaning: false, filters: { ...NO_CONTACT_FILTERS, role: "hr" }, owners: ["me"], folder: null, sort: "" });
    expect(readSaved(null, NO_COMPANY_FILTERS).filters).toEqual(NO_COMPANY_FILTERS);
    expect(readSaved([1], NO_COMPANY_FILTERS).filters).toEqual(NO_COMPANY_FILTERS);
  });
});
