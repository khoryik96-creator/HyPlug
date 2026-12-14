// Record call's share window: what it asks the browser for, what is said when
// what was shared has no sound, and nothing left running when it is cancelled
// or the page closes while it is open.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithClient } from "../../test-utils";
import { browser, events, FakeAudioContext, fakeCallBrowser, Screen, server, shared } from "./callFakes";
import { CANNOT_MIX, NO_CALL_SOUND, NO_SYSTEM_SOUND, NO_TAB_SOUND, NO_WINDOW_SOUND, NOTHING_SHARED } from "./callShare";

fakeCallBrowser();
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
beforeEach(() => { vi.spyOn(navigator, "userAgent", "get").mockReturnValue(CHROME); });

const [picture, sound] = [0, 1]; // the shared tracks: its picture, its sound

describe("Record call's share window", () => {
  it("asks for the call's tab with its sound, other tabs first and never HyPlug's own", async () => {
    const { getDisplayMedia } = browser({ surface: "browser" });
    server(["Hello, is this Nurul?"]);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    expect(getDisplayMedia).toHaveBeenCalledWith({
      video: { displaySurface: "browser", frameRate: { ideal: 1, max: 5 } },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      preferCurrentTab: false, selfBrowserSurface: "exclude", systemAudio: "include", surfaceSwitching: "include",
    });
  });

  it("keeps the shared tab's picture until End: in Chrome its sound stops with it (only the recruiter would be recorded)", async () => {
    browser({ surface: "browser" });
    server(["Hello"]);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    expect(shared[picture]?.stop, "the tab's picture kept while recording").not.toHaveBeenCalled();
    expect(shared[sound]?.stop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => { for (const t of shared) expect(t.stop).toHaveBeenCalled(); });
  });

  it.each([
    ["browser", NO_TAB_SOUND],
    ["window", NO_WINDOW_SOUND],
    ["monitor", NO_SYSTEM_SOUND],
  ])("a %s shared without its sound is said at once, and nothing is recorded", async (surface, said) => {
    const { mic } = browser({ sound: false, surface });
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    expect((await screen.findByRole("alert")).textContent).toContain(said);
    expect(mic, "the microphone not asked: only the recruiter's side would be recorded").not.toHaveBeenCalled();
    expect(shared[picture]?.stop).toHaveBeenCalled();
    expect(screen.queryByText(/Recording ·/)).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Record call" }).disabled, "ready to try again").toBe(false);
  });

  it("in Firefox or Safari, which never share a call's sound, says to use Chrome or Edge", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Windows NT 10.0; rv:133.0) Gecko/20100101 Firefox/133.0");
    browser({ sound: false, surface: "window" });
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    expect((await screen.findByRole("alert")).textContent).toContain(NO_CALL_SOUND);
  });

  it("Stop sharing pressed while the microphone was asked for: nothing is recorded, not the microphone alone", async () => {
    const { mic } = browser({ surface: "browser" });
    const micTrack = { kind: "audio", stop: vi.fn() };
    mic.mockImplementationOnce(() => {
      const callSound = shared[sound];
      if (callSound) callSound.readyState = "ended";
      return Promise.resolve({ getTracks: () => [micTrack] });
    });
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await waitFor(() => { expect(micTrack.stop).toHaveBeenCalled(); });
    expect(screen.queryByText(/Recording ·/)).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Record call" }).disabled).toBe(false);
    expect(events).toContain("sound context closed");
  });

  it("the sound cannot be mixed on this computer: says so, stops the share and the microphone, ready again", async () => {
    const { mic } = browser({ surface: "browser" });
    const micTrack = { kind: "audio", stop: vi.fn() };
    mic.mockResolvedValueOnce({ getTracks: () => [micTrack] });
    vi.spyOn(FakeAudioContext.prototype, "createMediaStreamSource").mockImplementationOnce(() => { throw new DOMException("closed", "InvalidStateError"); });
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    expect((await screen.findByRole("alert")).textContent).toContain(CANNOT_MIX);
    for (const t of shared) expect(t.stop).toHaveBeenCalled();
    expect(micTrack.stop).toHaveBeenCalled();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Record call" }).disabled, "never left at Starting…").toBe(false);
  });

  it("says the tab's sound was not ticked in plain words", () => {
    expect(NO_TAB_SOUND).toBe("The tab was shared without its sound: choose Record call again, then tick “Also share tab audio”.");
  });

  it("cancelled (nothing picked): says so, asks nothing more and lets the sound go", async () => {
    const { mic, getDisplayMedia } = browser();
    getDisplayMedia.mockRejectedValueOnce(new DOMException("Permission denied", "NotAllowedError"));
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    expect((await screen.findByRole("alert")).textContent).toContain(NOTHING_SHARED);
    expect(mic).not.toHaveBeenCalled();
    expect(events).toEqual(["sound context", "sound context closed"]);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Record call" }).disabled).toBe(false);
  });

  it("the page closed while the share window is open: what was shared stops, the microphone is never asked", async () => {
    const { mic, getDisplayMedia } = browser({ surface: "browser" });
    let pick!: () => void;
    getDisplayMedia.mockImplementationOnce(() => new Promise((resolve) => {
      pick = () => { resolve({ getTracks: () => shared, getAudioTracks: () => shared.filter((t) => t.kind === "audio") }); };
    }));
    const { rerender } = renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await waitFor(() => { expect(getDisplayMedia).toHaveBeenCalled(); });
    rerender(<p>Another page</p>); // the call box gone
    pick();
    await waitFor(() => { expect(events).toContain("sound context closed"); });
    for (const t of shared) expect(t.stop).toHaveBeenCalled();
    expect(mic).not.toHaveBeenCalled();
  });
});
