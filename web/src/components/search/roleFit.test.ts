import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { ok } from "../../test-utils";
import { apartLine, heldLine, MEANING_WAIT_MS, runSearch } from "./roleFit";

const asked = { role: "business analyst", skillsMatch: "all" as const, limit: 51 };
const page = (meaning?: string) => ok({ items: [], nextCursor: null, terms: [], ranking: meaning ? { role: "business analyst", fits: 0, apart: 0, more: false, meaning } : null });

describe("a search for a role", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("asks again while the role is read by meaning, and gives the closer order", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValueOnce(page("reading")).mockResolvedValueOnce(page("reading")).mockResolvedValue(page("ready"));
    const got = runSearch(asked);
    await vi.runAllTimersAsync();
    expect((await got).ranking?.meaning).toBe("ready");
    expect(post).toHaveBeenCalledTimes(3);
  });

  it("asks meanwhile without salaries, which are counted as shown each time", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValueOnce(page("reading")).mockResolvedValueOnce(page("reading")).mockResolvedValue(page("ready"));
    const got = runSearch({ ...asked, includeSalary: true });
    await vi.runAllTimersAsync();
    expect((await got).ranking?.meaning).toBe("ready");
    expect(post.mock.calls.map((c) => (c[1] as { body: { includeSalary?: boolean } }).body.includeSalary)).toEqual([true, undefined, undefined, true]);
  });

  it("never waits long: after a moment the order by title and level is given as it is", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(page("reading"));
    const started = Date.now();
    const got = runSearch(asked);
    await vi.runAllTimersAsync();
    expect((await got).ranking?.meaning).toBe("reading");
    expect(Date.now() - started).toBeLessThanOrEqual(MEANING_WAIT_MS);
    expect(post.mock.calls.length).toBeGreaterThan(2);
  });

  it("a slow search is not asked again when its answer would come too late", async () => {
    const post = vi.spyOn(api, "POST").mockImplementation((() => new Promise((resolve) => { window.setTimeout(() => { resolve(page("reading")); }, 900); })) as never);
    const started = Date.now();
    const got = runSearch(asked);
    await vi.runAllTimersAsync();
    expect((await got).ranking?.meaning).toBe("reading");
    expect(Date.now() - started).toBe(900);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("asks once without a role, or without a meaning model", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(page());
    await runSearch({ boolean: "snowflake", skillsMatch: "all", limit: 51 });
    expect(post).toHaveBeenCalledTimes(1);
    post.mockResolvedValue(page("unavailable"));
    await runSearch(asked);
    expect(post).toHaveBeenCalledTimes(2);
  });
});

describe("how someone stands to the role, in words", () => {
  const fit = (f: Partial<Schemas["CandidateRoleFit"]>) => ({ apart: false, ...f });

  it("says when they held it", () => {
    expect(heldLine(fit({ held: "now", title: "Business Analyst", when: "now" }))).toBe("Business Analyst now");
    expect(heldLine(fit({ held: "past", title: "Business Analyst", when: "until 2019" }))).toBe("was Business Analyst until 2019");
    expect(heldLine(fit({ held: "past", title: "Business Analyst", when: "earlier" }))).toBe("was Business Analyst earlier");
    expect(heldLine(fit({ held: "mentioned" }))).toBe("");
  });

  it("says those put apart in one line, by what they are", () => {
    const senior = fit({ apart: true, mismatch: "Far more senior" }), other = fit({ apart: true, mismatch: "Another job function" });
    const junior = fit({ apart: true, mismatch: "More junior" });
    expect(apartLine(6, [senior, other])).toBe("6 more senior or in another role");
    expect(apartLine(1, [senior])).toBe("1 more senior");
    expect(apartLine(3, [junior, senior, other])).toBe("3 more senior, more junior or in another role");
    expect(apartLine(2000, [])).toBe("2,000 at another level or in another role");
  });
});
