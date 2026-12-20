import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok } from "../../test-utils";
import { readText } from "./useDictation";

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
});
