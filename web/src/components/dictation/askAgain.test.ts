// How the page asks the server through a moment's trouble: a request sent
// again until it is answered, and something being done there asked for until
// it is done.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, UnclearError } from "../../api/client";
import type { ErrorBody } from "../../api/client";
import { askUntil, NotReadYet, passing, START_MS, throughTrouble } from "./askAgain";

const refusal = (code: ErrorBody["error"]["code"]) => new ApiError({ error: { code, message: `It says ${code}`, requestId: "req_test" } });
const noNetwork = () => new TypeError("Failed to fetch");
const go = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const forever = () => false;

let began = 0;
const now = () => Date.now() - began;

beforeEach(() => {
  vi.useFakeTimers();
  began = Date.now();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A request that fails while down() says so (its times kept), then answers. */
function request(down: () => boolean, fails: () => Error = noNetwork) {
  const asked: number[] = [];
  const ask = () => {
    asked.push(now());
    return down() ? Promise.reject(fails()) : Promise.resolve("answered");
  };
  return { ask, asked };
}

describe("a moment's trouble", () => {
  it("is the network, a gateway or a server restarting or busy, not what the server refused", () => {
    expect([noNetwork(), new UnclearError("Unexpected response 502"), refusal("INTERNAL"), refusal("SERVICE_UNAVAILABLE")].map(passing))
      .toEqual([true, true, true, true]);
    expect([refusal("FORBIDDEN"), refusal("UNAUTHENTICATED"), refusal("DICTATION_SORT_AI_OFF"), new Error("The file is too large to upload.")].map(passing))
      .toEqual([false, false, false, false]);
  });
});

describe("a request sent through a moment's trouble", () => {
  it("is tried every 2 seconds for half a minute, then every 15", async () => {
    const { ask, asked } = request(() => now() < 40_000); // an update's gap: 20 to 40 seconds
    const answer = throughTrouble(ask, forever, START_MS);
    await go(60_000);
    expect(asked).toEqual([...Array.from({ length: 16 }, (_, i) => i * 2000), 45_000]);
    await expect(answer).resolves.toBe("answered");
  });

  it("is given up after the time it has, saying why and what the server kept", async () => {
    const { ask, asked } = request(() => true, () => refusal("SERVICE_UNAVAILABLE"));
    const why = throughTrouble(ask, forever, START_MS, "dic_1").catch((e: unknown) => e);
    await go(START_MS + 60_000);
    expect(asked.at(-1), "a last try once the time is up").toBe(START_MS);
    const e = await why;
    expect(e).toBeInstanceOf(NotReadYet);
    expect(e).toMatchObject({ message: "It says SERVICE_UNAVAILABLE", id: "dic_1" });
  });

  it("is not tried again once refused", async () => {
    const { ask, asked } = request(() => true, () => refusal("DICTATION_SORT_AI_OFF"));
    const why = throughTrouble(ask, forever, START_MS).catch((e: unknown) => e);
    await go(60_000);
    expect(await why).toMatchObject({ code: "DICTATION_SORT_AI_OFF" });
    expect(asked).toHaveLength(1);
  });

  it("is not sent again once nobody waits for it, given up between two tries too", async () => {
    let givenUp = false;
    const { ask, asked } = request(() => now() < 3000); // back before the third try
    const why = throughTrouble(ask, () => givenUp, START_MS).catch((e: unknown) => e);
    await go(2500);
    expect(asked).toEqual([0, 2000]);
    givenUp = true; // "Keep as said", or the page left
    await go(60_000);
    expect(asked, "nothing paid for that nobody reads").toEqual([0, 2000]);
    expect(await why).toEqual(noNetwork());
  });

  it("is given up at once when nobody waits for it by the time it fails", async () => {
    let givenUp = false;
    let over: number | null = null;
    const slow = () => new Promise<string>((_, no) => { setTimeout(() => { no(noNetwork()); }, 1000); });
    void throughTrouble(slow, () => givenUp, START_MS).catch(() => { over = now(); });
    await go(500);
    givenUp = true; // "Stop waiting", the request still on its way
    await go(60_000);
    expect(over, "no pause before it").toBe(1000);
  });
});

describe("something asked for until it is done", () => {
  const every = 1000;
  const giveUpMs = 60_000;

  it("is asked for after a wait, then again a wait after each answer: never two questions at once, nor on an interval", async () => {
    const interval = vi.spyOn(globalThis, "setInterval"); // a hidden tab runs one once a minute
    const asked: number[] = [];
    let open = 0;
    let most = 0;
    const ask = async () => {
      asked.push(now());
      open += 1;
      most = Math.max(most, open);
      await new Promise((r) => setTimeout(r, 2500)); // a slow server
      open -= 1;
      return asked.length;
    };
    const done = askUntil(ask, (n) => (n === 3 ? "" : undefined), { every, giveUpMs, gone: forever });
    await go(30_000);
    expect(asked).toEqual([1000, 4500, 8000]);
    expect(most).toBe(1);
    expect(interval).not.toHaveBeenCalled();
    await expect(done, "an empty result is a result").resolves.toEqual({ got: "" });
  });

  it("is asked for as often as the time since the first question says", async () => {
    const { ask, asked } = request(forever);
    const pace = vi.fn((asking: number) => (asking < 1000 ? 400 : 3000));
    void askUntil(ask, () => undefined, { every: pace, giveUpMs, gone: forever });
    await go(8000);
    expect(asked).toEqual([400, 800, 1200, 1600, 4600, 7600]);
    expect(pace.mock.calls.flat()).toEqual([0, 0, 400, 800, 1200, 4200, 7200]);
  });

  it("is asked for again after a question that failed for a passing reason", async () => {
    const troubles = [noNetwork(), new UnclearError("Unexpected response 502"), refusal("SERVICE_UNAVAILABLE"), refusal("INTERNAL")];
    const { ask, asked } = request(() => troubles.length > 0, () => troubles.shift() ?? noNetwork());
    const done = askUntil(ask, (a) => a, { every, giveUpMs, gone: forever });
    await go(10_000);
    expect(asked).toEqual([1000, 2000, 3000, 4000, 5000]);
    await expect(done).resolves.toEqual({ got: "answered" });
  });

  it("is not asked for again once a question is refused", async () => {
    const { ask, asked } = request(() => true, () => refusal("FORBIDDEN"));
    const why = askUntil(ask, () => undefined, { every, giveUpMs, gone: forever }).catch((e: unknown) => e);
    await go(giveUpMs);
    expect(await why).toMatchObject({ code: "FORBIDDEN" });
    expect(asked).toHaveLength(1);
  });

  it("is not asked for again once an answer says it failed: that is no trouble of the question's", async () => {
    const { ask, asked } = request(forever);
    const failed = () => { throw new Error("The AI is off."); };
    const why = askUntil(ask, failed, { every, giveUpMs, gone: forever }).catch((e: unknown) => e);
    await go(giveUpMs);
    expect(await why).toEqual(new Error("The AI is off."));
    expect(asked, "asked for until the end, were it taken for one").toHaveLength(1);
  });

  it("ends once nobody waits: the next question is not asked, an answer on its way not read", async () => {
    let left = false;
    const { ask, asked } = request(forever);
    const before = askUntil(ask, () => undefined, { every, giveUpMs, gone: () => left });
    await go(2500);
    left = true;
    await go(10_000);
    await expect(before).resolves.toBe("gone");
    expect(asked).toEqual([1000, 2000]);

    left = false;
    const read = vi.fn(() => "written in");
    const meanwhile = askUntil(() => new Promise((r) => setTimeout(r, 5000)), read, { every, giveUpMs, gone: () => left });
    await go(3000);
    left = true;
    await go(10_000);
    await expect(meanwhile).resolves.toBe("gone");
    expect(read).not.toHaveBeenCalled();
  });

  it("is late once its time is up, in trouble until then or not", async () => {
    for (const down of [false, true]) {
      began = Date.now();
      const { ask, asked } = request(() => down);
      const done = askUntil(ask, () => undefined, { every, giveUpMs: 5000, gone: forever });
      await go(20_000);
      await expect(done).resolves.toBe("late");
      expect(asked).toEqual([1000, 2000, 3000, 4000, 5000]);
    }
  });
});
