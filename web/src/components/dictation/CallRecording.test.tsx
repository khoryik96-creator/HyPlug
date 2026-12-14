import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { fakeMicPermission, renderWithClient, sentBody } from "../../test-utils";
import { mayLeave } from "../../leaveGuard";
import { browser, events, fakeCallBrowser, mixed, recorders, Screen, server, shared } from "./callFakes";
import { CALL_TEXT_LIMIT } from "./CallTranscript";
import { STOP_WAITING_AFTER_MS } from "./RecordCall";
import { api } from "../../api/client";
import { ok } from "../../test-utils";
import { BUSY_MAX_MS } from "./pieces";
import { NO_CALL_SOUND } from "./callShare";
import { LATE_MS, PART_MS } from "./useCallRecording";

fakeCallBrowser();

describe("recording a call, both sides", () => {
  it("says when the computer blocks the microphone, and stops sharing", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0");
    browser({ refused: new DOMException("Permission denied by system", "NotAllowedError") });
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Windows is blocking the microphone");
    for (const t of shared) expect(t.stop).toHaveBeenCalled();
  });

  it("says the mic is blocked for this site, and clears that once it is allowed", async () => {
    const site = fakeMicPermission("denied");
    const { mic } = browser({ refused: new DOMException("Permission denied", "NotAllowedError") });
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The microphone is blocked for this site");
    await waitFor(() => { expect(site.query).toHaveBeenCalled(); });
    await act(() => new Promise((r) => setTimeout(r, 0)));
    act(() => { site.set("granted"); });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    expect(await screen.findByRole("button", { name: "End" })).toBeTruthy();
    expect(mic).toHaveBeenCalledTimes(2);
  });

  it("says how to share the call's sound when none was shared, and asks nothing more", async () => {
    const { mic } = browser({ sound: false });
    renderWithClient(<Screen />);
    const how = screen.getByRole("button", { name: "How to share the call" }); // folded: only when asked
    expect(screen.queryByText(/Also share tab audio/)).toBeNull();
    expect(how.getAttribute("aria-controls")).toBeNull(); // nothing to point at yet
    fireEvent.click(how);
    expect(how.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(how.getAttribute("aria-controls") ?? "")?.textContent)
      .toMatch(/tab.*Also share tab audio.*Entire screen.*Share system audio/);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    expect((await screen.findByRole("alert")).textContent).toContain(NO_CALL_SOUND);
    expect(mic).not.toHaveBeenCalled();
    expect(shared[0]?.stop).toHaveBeenCalled(); // the screen is no longer shared
    // Made at the click, before the picker (a context made after it may stay
    // silent), and let go when nothing could be recorded.
    expect(events).toEqual(["sound context", "share picked", "sound context closed"]);
    expect(NO_CALL_SOUND).toContain("Chrome or Edge"); // Firefox never shares a call's sound
  });

  it("asks before leaving the page while recording, and not once the call is in", async () => {
    browser();
    server(["Hello, is this Nurul?"]);
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithClient(<Screen />);
    expect(mayLeave()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    expect(mayLeave()).toBe(false); // the last minute is still being written in
    expect(ask).toHaveBeenCalledWith("A call is being recorded here. Leave and lose it?");
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe("Hello, is this Nurul?"); }, { timeout: 8000 });
    await waitFor(() => { expect(mayLeave()).toBe(true); }); // the guard goes once the page has caught up
  });

  it("ends by itself when the call is as long as a whole call may be", async () => {
    browser();
    const { sortAsked } = server(["word ".repeat(CALL_TEXT_LIMIT / 5 + 1)]);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); }); // the first minute goes, and fills it
    await waitFor(() => { expect(screen.queryByRole("button", { name: "End" })).toBeNull(); }, { timeout: 8000 });
    expect(await screen.findByRole("button", { name: "Sort into the boxes" })).toBeTruthy(); // sorted when asked
    expect(sortAsked).not.toHaveBeenCalled();
  }, 15000);

  it("offers to stop waiting when the last minutes are slow, and what is in can be sorted", async () => {
    browser();
    const { sortAsked } = server(["So what made you look?", null], false); // the speech reader stopped
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); });
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await screen.findByText(/Reading the call…/);
    expect(screen.queryByRole("button", { name: "Stop waiting" })).toBeNull(); // not at once: a minute takes a while
    await act(async () => { await vi.advanceTimersByTimeAsync(STOP_WAITING_AFTER_MS); });
    fireEvent.click(await screen.findByRole("button", { name: "Stop waiting" }));
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe("So what made you look?"); }, { timeout: 8000 });
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    await waitFor(() => { expect(sortAsked).toHaveBeenCalled(); });
  }, 15000);

  it("writes newer words in when a part is stuck, and the stuck part when it comes", async () => {
    browser();
    server(["Part one.", "Part two."], false);
    let partOneRead = false;
    const get = vi.mocked(api.GET).getMockImplementation() as unknown as (p: string, o: unknown) => Promise<unknown>;
    vi.spyOn(api, "GET").mockImplementation(((path: string, opts: { params: { path: Record<string, string> } }) => {
      if (path === "/v1/dictations/{dictationId}" && opts.params.path.dictationId === "dic_1" && !partOneRead) {
        return Promise.resolve(ok({ id: "dic_1", status: "reading", language: "en", text: null, error: null, seconds: null, createdAt: "" }));
      }
      return get(path, opts);
    }) as never);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS + BUSY_MAX_MS + 5000); }); // two parts go (the second longer, the first unread); the second is read
    const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ }).value;
    expect(box()).toBe(""); // the first is waited for a while
    await act(async () => { await vi.advanceTimersByTimeAsync(LATE_MS); });
    await waitFor(() => { expect(box()).toContain("Part two."); }); // not held back any longer
    partOneRead = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    await waitFor(() => { expect(box()).toContain("Part one."); }); // in when it comes
    expect(screen.queryByText(/could not be written/)).toBeNull();
  }, 20000);

  it("says the server may read each part for a quarter of an hour (a call's parts wait behind each other)", async () => {
    browser();
    server(["Part one."]);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS + 1000); });
    const upload = vi.mocked(globalThis.fetch).mock.calls.find(([url]) => url === "/v1/dictations");
    expect((upload?.[1]?.body as FormData).get("waitSeconds")).toBe("900");
  }, 15000);

  it("asks again after a moment's trouble, rather than losing the part", async () => {
    browser();
    server(["So what made you look?"], false);
    const get = vi.mocked(api.GET).getMockImplementation() as unknown as (p: string, o: unknown) => Promise<unknown>;
    let blips = 2;
    vi.spyOn(api, "GET").mockImplementation(((path: string, opts: unknown) => {
      if (path === "/v1/dictations/{dictationId}" && blips > 0) { blips -= 1; return Promise.reject(new TypeError("Failed to fetch")); }
      return get(path, opts);
    }) as never);
    vi.mocked(globalThis.fetch).mockRejectedValueOnce(new TypeError("Failed to fetch")); // the upload, once
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS + 10000); });
    await waitFor(() => { expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ }).value).toContain("So what made you look?"); });
    expect(screen.queryByText(/could not be written/)).toBeNull();
  }, 20000);

  it("takes a part with nothing said in it (a pause) as no words, not as a part lost", async () => {
    browser();
    server(["", "Part two."], false);
    const get = vi.mocked(api.GET).getMockImplementation() as unknown as (p: string, o: unknown) => Promise<unknown>;
    vi.spyOn(api, "GET").mockImplementation(((path: string, opts: { params: { path: Record<string, string> } }) => {
      if (path === "/v1/dictations/{dictationId}" && opts.params.path.dictationId === "dic_1") {
        return Promise.resolve(ok({ id: "dic_1", status: "failed", language: "en", text: null, silent: true,
          error: "Nothing was heard: check the microphone and speak again.", seconds: null, createdAt: "" }));
      }
      return get(path, opts);
    }) as never);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS * 2 + 5000); });
    await waitFor(() => { expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ }).value).toContain("Part two."); });
    expect(screen.queryByText(/could not be written/)).toBeNull();
  }, 20000);

  it("says so when this computer has no sound to record, and is ready to try again", async () => {
    browser();
    vi.stubGlobal("AudioContext", vi.fn(() => { throw new Error("NotSupportedError"); }));
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Sound cannot be recorded on this computer");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Record call" }).disabled).toBe(false);
  });

  it("keeps what was just typed when a piece comes in before the page shows it, and sorts it with the call", async () => {
    browser();
    const { sortAsked } = server(["Hello, is this Nurul?"]);
    renderWithClient(<Screen slow />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    fireEvent.change(screen.getByRole("textbox", { name: /Call notes/ }), { target: { value: "Typed:" } });
    fireEvent.click(screen.getByRole("button", { name: "End" })); // the piece comes in at once
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe("Hello, is this Nurul?"); }, { timeout: 8000 }); // the call's words
    await waitFor(() => { expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ }).value).toBe("Typed: Hello, is this Nurul?"); });
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    await waitFor(() => { expect(sortAsked).toHaveBeenCalled(); }, { timeout: 8000 });
    expect((sentBody(sortAsked, 0) as { text: string }).text).toBe("Typed: Hello, is this Nurul?"); // the typed words too
  });

  it("writes the call in a minute at a time, in order, then sorts it and keeps it whole", async () => {
    browser();
    const { sortAsked } = server(["So what made you look?", "No growth since the merger."]);
    const sorted = vi.fn();
    renderWithClient(<Screen onSorted={sorted} />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    expect(await screen.findByText(/Recording · 0:0/)).toBeTruthy();
    expect(mixed).toHaveBeenCalledTimes(2); // the call's sound and the mic, mixed
    expect(screen.queryByRole("button", { name: "Speak the call notes" })).toBeNull(); // the mic is in use

    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); }); // the first minute goes
    expect(recorders).toHaveLength(2);
    expect(recorders[1]?.state).toBe("recording"); // the next minute started before the first stopped
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    expect(await screen.findByText(/Reading the call…/)).toBeTruthy();
    for (const t of shared) expect(t.stop).toHaveBeenCalled();

    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe("So what made you look? No growth since the merger."); }, { timeout: 8000 });
    expect(sorted, "sorted when asked").not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    await waitFor(() => { expect(sorted).toHaveBeenCalled(); }, { timeout: 8000 });
    const kept = "So what made you look? No growth since the merger.";
    expect(sortAsked).toHaveBeenCalledWith("/v1/dictations/sorts", { body: { text: kept, sections: [{ key: "rfl", label: "RFL" }], kind: "call" } });
    expect(screen.getByTestId("kept").textContent).toBe(kept); // the minutes in the call's order
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ }).value).toBe(""); // the box empties
    expect((await screen.findByText(/call sorted into the boxes/)).textContent).toContain("1-min call");
    expect(screen.getByText(/Full call · 1 min/)).toBeTruthy();

    fireEvent.click(screen.getByRole("checkbox", { name: "Keep the full call" }));
    expect(screen.getByTestId("kept").textContent).toBe(""); // unticked: not kept
  });

  it("ends when the browser's Stop sharing is pressed", async () => {
    browser();
    server(["Hello, is this Nurul?"]);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    act(() => { shared[1]?.ended?.(); });
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe("Hello, is this Nurul?"); }, { timeout: 8000 });
  });

  it("does not offer to keep the call for a role that cannot save sensitive notes", async () => {
    browser();
    server(["Hello, is this Nurul?"]);
    renderWithClient(<Screen canKeep={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    expect(await screen.findByText(/Not kept: your role cannot save sensitive notes/, {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Keep the full call" })).toBeNull();
    expect(screen.getByTestId("kept").textContent).toBe("");
  });
});
