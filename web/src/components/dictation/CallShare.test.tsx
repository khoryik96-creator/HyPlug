// Record call's share window: what it asks the browser for, what is said when
// what was shared has no sound, and nothing left running when it is cancelled
// or the page closes while it is open.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderWithClient } from "../../test-utils";
import { browser, events, fakeCallBrowser, Screen, server, shared } from "./callFakes";
import { NO_SYSTEM_SOUND, NO_TAB_SOUND, NO_WINDOW_SOUND, NOTHING_SHARED } from "./callShare";

fakeCallBrowser();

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

  it("lets a tab's picture go at once, recording its sound; a screen's picture is kept until End", async () => {
    browser({ surface: "browser" });
    server(["Hello"]);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    expect(shared[picture]?.stop, "the tab's picture let go").toHaveBeenCalled();
    expect(shared[sound]?.stop, "its sound recorded on").not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => { expect(shared[sound]?.stop).toHaveBeenCalled(); });
  });

  it("keeps a screen's picture while its sound is recorded (it may end with it)", async () => {
    browser({ surface: "monitor" });
    server(["Hello"]);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    expect(shared[picture]?.stop).not.toHaveBeenCalled();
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
