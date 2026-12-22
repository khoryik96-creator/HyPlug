// The recording bar says how much of the call is still to be read into words:
// while recording only when it falls behind, and after End until it is all in;
// and the call's words stay in order when one part comes back late.
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { browser, fakeCallBrowser, recorders, Screen, server } from "./callFakes";
import { BUSY_MAX_MS, CALL_PIECES, PIECE_MAX_MS, PIECE_MIN_MS, recordPieces } from "./pieces";
import { leftOfCall, RecordingBar } from "./RecordCall";

fakeCallBrowser();

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ }).value;
const go = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

/** A server whose parts are read only once read(part) says so. */
function slowServer(texts: (string | null)[], read: (part: number) => boolean) {
  server(texts, false);
  const get = vi.mocked(api.GET).getMockImplementation() as unknown as (p: string, o: unknown) => Promise<unknown>;
  vi.spyOn(api, "GET").mockImplementation(((path: string, opts: { params: { path: Record<string, string> } }) => {
    const id = opts.params.path.dictationId ?? "";
    if (path === "/v1/dictations/{dictationId}" && !read(Number(id.replace("dic_", "")))) {
      return Promise.resolve(ok({ id, status: "reading", language: "en", text: null, error: null, seconds: null, createdAt: "" }));
    }
    return get(path, opts);
  }) as never);
}

async function record() {
  renderWithClient(<Screen />);
  fireEvent.click(screen.getByRole("button", { name: "Record call" }));
  await screen.findByRole("button", { name: "End" });
}

describe("how much of a call is left to read", () => {
  it("says so while recording once a minute waits, and after End as it goes down", async () => {
    browser();
    let read = 0; // parts read so far
    slowServer(["One.", "Two.", "Three.", "Four."], (part) => part <= read);
    await record();
    await go(CALL_PIECES.max + BUSY_MAX_MS + 1000); // 48 seconds of the call wait
    expect(screen.queryByText(/still to be read/), "a little behind is nothing to say").toBeNull();
    await go(BUSY_MAX_MS); // 76 seconds
    expect(screen.getByText(/still to be read/).textContent).toBe("About 1 minute of the call still to be read");
    await go(20_000);
    fireEvent.click(screen.getByRole("button", { name: "End" })); // 96 seconds, the last part with them
    expect(await screen.findByText("About 2 minutes of the call left to read")).toBeTruthy();
    read = 2;
    await go(2000);
    expect(screen.getByText("About 1 minute of the call left to read"), "48 seconds left").toBeTruthy();
    read = 3;
    await go(2000);
    expect(screen.getByText("Less than a minute of the call left to read")).toBeTruthy();
    read = 4;
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe("One. Two. Three. Four."); }, { timeout: 8000 });
  }, 20000);

  it("counts a part kept to send again as still to be read", async () => {
    browser();
    server(["One."], false);
    vi.spyOn(api, "GET").mockImplementation(((_p: string, opts: { params: { path: Record<string, string> } }) =>
      Promise.resolve(ok({ id: opts.params.path.dictationId, status: "failed", retryable: true, language: "en", text: null,
        error: "Not read in time.", seconds: null, createdAt: "" }))) as never);
    await record();
    await go(CALL_PIECES.max * 4 + 3000); // four parts, each not read in time
    expect(screen.getByText(/still to be read/).textContent).toBe("About 1 minute of the call still to be read");
  }, 20000);

  it("keeps the call's words in order when a part comes back a minute late", async () => {
    browser();
    let late = false; // the second reading of part 1 (Whisper's) takes a minute
    slowServer(["Part one.", "Part two.", "Part three."], (part) => part > 1 || late);
    await record();
    await go(CALL_PIECES.max + BUSY_MAX_MS + 2000);
    await go(60_000);
    expect(box(), "waited for, not passed over").toBe("");
    late = true;
    await go(3000);
    await waitFor(() => { expect(box()).toMatch(/^Part one\. Part two\. Part three\./); });
  }, 20000);

  it("says plainly how long is left", () => {
    expect([0, 44, 45, 89, 90, 200].map(leftOfCall)).toEqual([
      "Less than a minute of the call", "Less than a minute of the call", "About 1 minute of the call",
      "About 1 minute of the call", "About 2 minutes of the call", "About 3 minutes of the call",
    ]);
  });

  it("says other pages may be opened meanwhile, and Save only where it waits for the call", async () => {
    const none = () => {};
    const bar = (saveWaits: boolean) => (
      <RecordingBar state="finishing" seconds={600} left={170} lost={1} onEnd={none} onStopWaiting={none} saveWaits={saveWaits} />
    );
    renderWithClient(bar(true));
    expect(screen.getByText("About 3 minutes of the call left to read · 1 part could not be written")).toBeTruthy();
    expect(screen.queryByText(/other pages/), "not in the first seconds").toBeNull();
    await go(11_000);
    expect(screen.getByText("You can open other pages of HyPlug meanwhile (keep this tab open), or press Save: it saves once the call is read.")).toBeTruthy();
    cleanup();
    renderWithClient(bar(false));
    await go(11_000);
    expect(screen.getByText("You can open other pages of HyPlug meanwhile (keep this tab open).")).toBeTruthy();
  });

  it("cuts a call into longer pieces than the mic, both growing while the server is busy", async () => {
    let loud = 0.2;
    const lengths: number[] = [];
    let busy = false;
    const piecesOf = (options: Partial<Parameters<typeof recordPieces>[1]>) => {
      lengths.length = 0;
      return recordPieces({} as MediaStream, { level: () => loud, busy: () => busy, onPiece: (_b, _i, ms) => lengths.push(Math.round(ms / 1000)), ...options });
    };
    for (const [options, min, max] of [[{ lengths: CALL_PIECES }, 12, 20], [{}, PIECE_MIN_MS / 1000, PIECE_MAX_MS / 1000]] as const) {
      const rec = piecesOf(options);
      await go(max * 1000 + 200); // on and on
      expect(lengths).toEqual([max]);
      await go(min * 1000 - 1500);
      loud = 0.001; // a pause just before the least: not cut
      await go(400);
      loud = 0.2;
      await go(2000);
      expect(lengths).toEqual([max]);
      loud = 0.001;
      await go(500);
      loud = 0.2;
      expect(lengths[1]).toBeGreaterThanOrEqual(min);
      expect(lengths[1]).toBeLessThan(max);
      busy = true;
      await go(BUSY_MAX_MS + 200);
      expect(lengths[2]).toBe(BUSY_MAX_MS / 1000);
      busy = false;
      rec.stop();
    }
    expect(recorders.length).toBeGreaterThan(4);
  }, 20000);
});
