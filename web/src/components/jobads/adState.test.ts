import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { failure, ok, sentBody } from "../../test-utils";
import { type Ad, adStage, fresh, FRESH_MS, saveAd, SKEW_MS } from "./adState";
import { AD, LIVE, rewrite } from "./adTestKit";

afterEach(() => { vi.restoreAllMocks(); });

const AT = "2026-11-02T00:01:00Z", then = Date.parse(AT);

it("counts five minutes as just now, and allows the server's clock to be a little ahead", () => {
  expect(fresh(AT, then + FRESH_MS - 1)).toBe(true);
  expect(fresh(AT, then + FRESH_MS)).toBe(false);
  expect(fresh(AT, then - SKEW_MS + 1)).toBe(true);
  expect(fresh(AT, then - SKEW_MS)).toBe(false);
  expect(fresh(null, then)).toBe(false);
});

describe("where an ad stands", () => {
  const queued = rewrite({ status: "queued", publish: true, finishedAt: null });

  it("goes live by itself only as a draft shown blind whose rewrite is to put it up", () => {
    expect(adStage(AD, queued, then)).toMatchObject({ blinding: true, byItself: true, live: false });
    expect(adStage(AD, { ...queued, publish: false }, then).byItself, "kept as a draft").toBe(false);
    expect(adStage({ ...AD, publishBlind: false }, queued, then).byItself, "shown as written").toBe(false);
    expect(adStage({ ...AD, status: "closed" }, queued, then).byItself).toBe(false);
    expect(adStage(AD, rewrite({ publish: true }), then).byItself, "written already").toBe(false);
  });

  it("says why it did not go up by itself while it is still a draft", () => {
    const kept = rewrite({ publish: true, publishProblem: "Only open jobs can be advertised; this job is on hold." });
    expect(adStage(AD, kept, then).keptOff).toBe("Only open jobs can be advertised; this job is on hold.");
    expect(adStage(LIVE, kept, then).keptOff, "put up by a person since").toBeNull();
    expect(adStage(AD, { ...queued, publishProblem: "Old." }, then).keptOff, "being written again").toBeNull();
  });

  it("is live until its closing date, just so for five minutes", () => {
    expect(adStage({ ...LIVE, publishedAt: AT }, undefined, then + 1000)).toMatchObject({ live: true, liveFresh: true });
    expect(adStage(LIVE, undefined, then + FRESH_MS * 2)).toMatchObject({ live: true, liveFresh: false });
    expect(adStage({ ...LIVE, closesOn: "2020-01-01" }, undefined, then).live).toBe(false);
    expect(adStage({ ...AD, publishedAt: AT }, undefined, then), "taken down again").toMatchObject({ live: false, liveFresh: false });
    expect(adStage(AD, rewrite({ finishedAt: AT }), then + 1000).blindFresh).toBe(true);
  });
});

describe("saving a change of an ad", () => {
  const stale = () => failure("CONFLICT_STALE_VERSION", "Someone else changed this job ad.", undefined, 409);
  /** The first save is refused; the ad is `now` when read again. */
  const refusedOnce = (now: Ad) => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(now));
    return vi.spyOn(api, "PATCH").mockResolvedValueOnce(stale()).mockResolvedValue(ok({ ...now, version: now.version + 1 }));
  };

  it("sends it again when only the AI changed the ad meanwhile: its blind text came in, or it went live by itself", async () => {
    const blinded: Ad = { ...AD, version: 5, blindTitle: "Head of Finance", blindDescription: "Written by the AI.", blindEdited: true };
    for (const now of [blinded, { ...blinded, status: "published" as const, publishedAt: AT }]) {
      const patch = refusedOnce(now);
      await expect(saveAd(AD, { salaryText: "RM 10,000" })).resolves.toMatchObject({ version: 6 });
      expect(patch).toHaveBeenCalledTimes(2);
      expect(sentBody(patch)).toEqual({ version: 3, salaryText: "RM 10,000" });
      expect(sentBody(patch, 1)).toEqual({ version: 5, salaryText: "RM 10,000" });
      vi.restoreAllMocks();
    }
  });

  it("never writes over a colleague's change", async () => {
    const colleague = refusedOnce({ ...AD, version: 4, salaryText: "RM 11,000" });
    await expect(saveAd(AD, { title: "Finance Lead" })).rejects.toMatchObject({ code: "CONFLICT_STALE_VERSION" });
    expect(colleague).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
    const closed = refusedOnce({ ...AD, version: 4, status: "closed" });
    await expect(saveAd(AD, { status: "published" }), "closed by a colleague").rejects.toMatchObject({ code: "CONFLICT_STALE_VERSION" });
    expect(closed).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
    const edited = refusedOnce({ ...AD, version: 4, blindDescription: "Polished by hand." });
    await expect(saveAd(AD, { remakeBlind: true }), "a blind ad edited since is not made again").rejects.toMatchObject({ code: "CONFLICT_STALE_VERSION" });
    expect(edited).toHaveBeenCalledTimes(1);
  });

  it("gives any other refusal as it is", async () => {
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok(AD));
    vi.spyOn(api, "PATCH").mockResolvedValue(failure("JOB_AD_NOT_PUBLISHABLE", "Write the ad's text before publishing it.", undefined, 422));
    await expect(saveAd(AD, { status: "published" })).rejects.toMatchObject({ code: "JOB_AD_NOT_PUBLISHABLE" });
    expect(get).not.toHaveBeenCalled();
  });
});
