// How long LinkedIn is waited for: slow is said at ten seconds, HyPlug gives
// up at a limit (the companion told to stop), and a late answer is left unused.
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as problems from "../../problems";
import { fakeCompanion } from "../../test-utils";
import { GIVE_UP_MS, SLOW_AFTER_MS, useLinkedinAsk } from "./linkedinAsk";

let stopCompanion: (() => void) | undefined;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  cleanup();
  stopCompanion?.();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** What came of a question: "waiting", its answer, null (stopped) or the error's words. */
function outcome(asking: Promise<unknown>) {
  const o: { is: unknown } = { is: "waiting" };
  asking.then((v) => { o.is = v; }, (e: unknown) => { o.is = (e as Error).message; });
  return o;
}
const actions = (fake: ReturnType<typeof fakeCompanion>) => fake.asked.map((a) => a.action);

describe("asking LinkedIn something a person waits for", () => {
  it("is slow after ten seconds, given up well under a minute, and the companion is told to stop", async () => {
    const fake = fakeCompanion((action) => (action === "cancel" ? { result: true } : null));
    stopCompanion = fake.stop;
    const reported = vi.spyOn(problems, "reportCompanionFailure").mockImplementation(() => undefined);
    const { result } = renderHook(() => useLinkedinAsk(GIVE_UP_MS.search));
    let asked!: ReturnType<typeof outcome>;
    act(() => { asked = outcome(result.current.ask("companySearch", { name: "Northwind Trading" })); });
    await pass(SLOW_AFTER_MS - 100);
    expect(result.current.slow).toBe(false);
    await pass(200);
    expect(result.current.slow).toBe(true);
    expect(asked.is).toBe("waiting");
    await pass(GIVE_UP_MS.search - SLOW_AFTER_MS);
    expect(asked.is, "for LinkedinByHand, which says it in plain words").toMatch(/did not answer/);
    expect(result.current.slow).toBe(false);
    expect(actions(fake)).toEqual(["companySearch", "cancel"]);
    expect(fake.asked[1]?.args.operation_id, "that search, no other").toBe(fake.asked[0]?.args.operation_id);
    expect(reported, "still a problem to look at (Problems)").toHaveBeenCalledWith("companySearch", expect.stringMatching(/did not answer/), null);
  });

  it("waits less than a minute for a page, and longer only for a profile's PDF", () => {
    for (const what of ["search", "company", "contact"] as const) expect(GIVE_UP_MS[what], what).toBeLessThan(60_000);
    // The companion itself looks at a loaded page for 20 seconds, and for a PDF 75 (worker.js, profilepdf.js): given longer than that.
    expect(GIVE_UP_MS.search).toBeGreaterThan(20_000);
    expect(GIVE_UP_MS.pdf).toBeGreaterThan(75_000);
    expect(GIVE_UP_MS.pdf).toBeLessThan(120_000);
  });

  it("by hand stops it at once; what the companion sends later is left unused", async () => {
    const fake = fakeCompanion((action) => (action === "cancel" ? { result: true } : null));
    stopCompanion = fake.stop;
    const { result } = renderHook(() => useLinkedinAsk(GIVE_UP_MS.company));
    let asked!: ReturnType<typeof outcome>;
    act(() => { asked = outcome(result.current.ask("companyAbout", { company_url: "https://www.linkedin.com/company/contoh-logistik/" })); });
    await pass(12_000);
    act(() => { result.current.byHand(); });
    await pass(0);
    expect(asked.is).toBeNull();
    expect(result.current).toMatchObject({ slow: false, hand: true });
    expect(actions(fake)).toEqual(["companyAbout", "cancel"]);
    fake.reply(fake.asked[0]?.id ?? "", { result: { name: "Contoh Logistik" } });
    await pass(1_000);
    expect(asked.is).toBeNull();
    act(() => { void result.current.ask("companyAbout", {}); });
    expect(result.current.hand, "asked again: LinkedIn has a say again").toBe(false);
  });

  it("asked again while the companion lets go of the last one: tried again in a moment, not an error", async () => {
    let answers = 0;
    const fake = fakeCompanion((action) => {
      if (action === "cancel") return { result: true };
      answers += 1;
      return answers === 1 ? { error: "The companion is busy with another check. Wait for it, or stop it." } : { result: { companies: [] } };
    });
    stopCompanion = fake.stop;
    const { result } = renderHook(() => useLinkedinAsk(GIVE_UP_MS.search));
    let asked!: ReturnType<typeof outcome>;
    act(() => { asked = outcome(result.current.ask("companySearch", { name: "Contoh" })); });
    await pass(100);
    expect(asked.is).toBe("waiting");
    await pass(1_500);
    expect(asked.is).toEqual({ companies: [] });
  });

  it("while another box of this page is being answered, waits for its turn, however long that takes", async () => {
    let reading = "";
    const fake = fakeCompanion((action) => {
      if (reading) return { error: "The companion is busy with another check. Wait for it, or stop it." };
      return action === "profile" ? null : { result: { people: [] } };
    });
    stopCompanion = fake.stop;
    const picked = renderHook(() => useLinkedinAsk(GIVE_UP_MS.contact)), next = renderHook(() => useLinkedinAsk(GIVE_UP_MS.search));
    let profile!: ReturnType<typeof outcome>, people!: ReturnType<typeof outcome>;
    act(() => { profile = outcome(picked.result.current.ask("profile", { url: "https://www.linkedin.com/in/dana-lim" })); });
    await pass(100);
    reading = fake.asked[0]?.id ?? "";
    act(() => { people = outcome(next.result.current.ask("peoplePage", { query: "Farah" })); });
    await pass(12_000);
    expect(people.is).toBe("waiting");
    expect(next.result.current.slow, "said after ten seconds, as always").toBe(true);
    fake.reply(reading, { result: { name: "Dana Lim" } });
    reading = "";
    await pass(1_500);
    expect(profile.is, "the one before is read to its end").toEqual({ name: "Dana Lim" });
    expect(people.is).toEqual({ people: [] });
  });

  it("but no longer than the limit, and not once that box is stopped", async () => {
    const busy = "The companion is busy with another check. Wait for it, or stop it.";
    const fake = fakeCompanion((action) => (action === "profilePdf" ? null : action === "cancel" ? { result: true } : { error: busy }));
    stopCompanion = fake.stop;
    const picked = renderHook(() => useLinkedinAsk(GIVE_UP_MS.pdf)), next = renderHook(() => useLinkedinAsk(GIVE_UP_MS.search));
    act(() => { void picked.result.current.ask("profilePdf", {}); });
    let people!: ReturnType<typeof outcome>;
    act(() => { people = outcome(next.result.current.ask("peoplePage", { query: "Farah" })); });
    await pass(GIVE_UP_MS.search - 1_000);
    expect(people.is).toBe("waiting");
    await pass(6_000);
    expect(people.is).toBe(busy);
    act(() => { people = outcome(next.result.current.ask("peoplePage", { query: "Farah" })); });
    act(() => { picked.result.current.stop(); });
    await pass(5_000);
    expect(people.is, "someone else's check by now: a few tries, as before").toBe(busy);
  });

  it("a form closed while HyPlug itself was asked first asks LinkedIn nothing", async () => {
    const fake = fakeCompanion(() => null);
    stopCompanion = fake.stop;
    const { result, unmount } = renderHook(() => useLinkedinAsk(GIVE_UP_MS.search));
    const { ask } = result.current;
    unmount();
    const asked = outcome(ask("peoplePage", { query: "Dana" }));
    await pass(100);
    expect(asked.is).toBeNull();
    expect(fake.asked).toEqual([]);
  });

  it("another's long check: said after a few tries, and not told to stop", async () => {
    const busy = "The companion is busy with another check. Wait for it, or stop it.";
    const fake = fakeCompanion((action) => (action === "cancel" ? { result: true } : { error: busy }));
    stopCompanion = fake.stop;
    const { result } = renderHook(() => useLinkedinAsk(GIVE_UP_MS.search));
    let asked!: ReturnType<typeof outcome>;
    act(() => { asked = outcome(result.current.ask("companySearch", { name: "Contoh" })); });
    await pass(5_000);
    expect(asked.is).toBe(busy);
    expect(actions(fake)).toEqual(["companySearch", "companySearch", "companySearch"]);
  });

  it("frees the companion when the form is closed", async () => {
    const fake = fakeCompanion((action) => (action === "cancel" ? { result: true } : null));
    stopCompanion = fake.stop;
    const { result, unmount } = renderHook(() => useLinkedinAsk(GIVE_UP_MS.contact));
    act(() => { void result.current.ask("profile", { url: "https://www.linkedin.com/in/dana-lim" }); });
    await pass(100);
    unmount();
    await pass(10);
    expect(actions(fake)).toEqual(["profile", "cancel"]);
  });
});
