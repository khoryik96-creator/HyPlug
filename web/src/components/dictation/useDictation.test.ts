import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok } from "../../test-utils";
import { NotReadYet, readText } from "./useDictation";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a piece's words", () => {
  it("show within half a second of being read", async () => {
    vi.useFakeTimers();
    const get = vi.spyOn(api, "GET")
      .mockResolvedValueOnce(ok({ id: "dic_1", status: "reading" }))
      .mockResolvedValue(ok({ id: "dic_1", status: "done", text: "notice period one month" }));
    let text: string | null | undefined;
    void readText("dic_1", () => false).then((t) => { text = t; });
    await vi.advanceTimersByTimeAsync(500);
    expect(get).toHaveBeenCalledTimes(1);
    expect(text).toBeUndefined(); // still being read
    await vi.advanceTimersByTimeAsync(500); // read just after the first ask: shown at the next, under half a second on
    expect(text).toBe("notice period one month");
  });

  it("are asked for less often the longer they wait: every 0.4 seconds, every second after 15, every other after a minute", async () => {
    vi.useFakeTimers();
    const asked: number[] = [];
    vi.spyOn(api, "GET").mockImplementation((() => {
      asked.push(Date.now());
      return Promise.resolve(ok({ id: "dic_1", status: "reading" })); // the speech reader stopped
    }) as never);
    void readText("dic_1", () => false, 15 * 60 * 1000);
    await vi.advanceTimersByTimeAsync(3 * 60 * 1000);
    const pauses = (from: number, to: number) => new Set(asked.slice(1).flatMap((at, i) => {
      const waited = (asked[i] ?? 0) - (asked[0] ?? 0);
      return waited >= from && waited < to ? [at - (asked[i] ?? 0)] : [];
    }));
    expect(pauses(0, 15_000)).toEqual(new Set([400]));
    expect(pauses(15_000, 60_000)).toEqual(new Set([1000]));
    expect(pauses(60_000, Infinity)).toEqual(new Set([2000]));
    expect(asked, "450 of them were it every 0.4 seconds").toHaveLength(143);
  });

  it("are given up when they cannot be read, or not in time, and say whether they can be sent again", async () => {
    vi.useFakeTimers();
    const read = async (d: object, gone = false) => {
      vi.spyOn(api, "GET").mockResolvedValue(ok({ id: "dic_1", ...d }));
      const got = readText("dic_1", () => gone, 5000).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(10_000);
      return got;
    };
    const kept = await read({ status: "failed", retryable: true, error: "Not read in time: the speech reader was busy." });
    expect(kept).toBeInstanceOf(NotReadYet);
    expect(kept, "its recording is kept: read again from it").toMatchObject({ id: "dic_1", message: "Not read in time: the speech reader was busy." });
    const lost = await read({ status: "failed", error: "No words in it." });
    expect(lost).toEqual(new Error("No words in it."));
    expect(lost).not.toBeInstanceOf(NotReadYet);
    expect(await read({ status: "failed", silent: true }), "a pause, not a loss").toBe("");
    const late = await read({ status: "reading" });
    expect(late).toBeInstanceOf(NotReadYet);
    expect(late, "sent afresh").toMatchObject({ id: null, message: "The speech reader is not answering (is the AI worker running?): type it for now." });
    expect(await read({ status: "done", text: "Too late." }, true), "nobody waits for them").toBeNull();
  });
});
