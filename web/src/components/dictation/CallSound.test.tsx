import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithClient } from "../../test-utils";
import { browser, events, fakeCallBrowser, mixed, Screen, server } from "./callFakes";
import { saveCallSound, savedCallSound } from "./callSound";

fakeCallBrowser();
afterEach(() => { localStorage.removeItem("hyplug.call.sound"); });

const DEVICES = [
  { kind: "audioinput", deviceId: "default", label: "Default - Headset Microphone" },
  { kind: "audioinput", deviceId: "mic-1", label: "Headset Microphone (Jabra)" },
  { kind: "audioinput", deviceId: "mix-1", label: "Stereo Mix (Realtek(R) Audio)" },
  { kind: "audiooutput", deviceId: "spk-1", label: "Speakers" },
];

/** The browser's sound devices, Stereo Mix among them unless left out, the device it opened recorded. */
function devices(list = DEVICES) {
  const { getUserMedia, getDisplayMedia } = browser();
  const opened: string[] = [];
  const md = navigator.mediaDevices as MediaDevices & { getUserMedia: typeof getUserMedia };
  const plain = getUserMedia.getMockImplementation() as (c: unknown) => Promise<unknown>;
  getUserMedia.mockImplementation((c: { audio?: { deviceId?: { exact?: string } } }) => {
    const id = c.audio?.deviceId?.exact;
    if (!id) return plain(c);
    opened.push(id);
    events.push(`device ${id}`);
    const t = { kind: "audio", stop: vi.fn(), addEventListener: vi.fn() };
    return Promise.resolve({ getTracks: () => [t], getAudioTracks: () => [t] });
  });
  Object.defineProperty(md, "enumerateDevices", { configurable: true, value: vi.fn().mockResolvedValue(list) });
  return { opened, md, getDisplayMedia };
}

describe("a call in a desktop app, from the computer's own sound (1.166.0)", () => {
  it("Record call opens the share window even with a Call sound device saved (it is never used unasked)", async () => {
    const { opened, getDisplayMedia } = devices();
    saveCallSound({ id: "mix-1", label: "Stereo Mix (Realtek(R) Audio)" });
    server(["Hello, is this Nurul?"]);
    events.length = 0;
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    expect(events).toContain("share picked");
    expect(opened, "the device is not opened").toEqual([]);
    expect(getDisplayMedia).toHaveBeenCalledWith(expect.objectContaining({
      audio: expect.any(Object) as object, preferCurrentTab: false, selfBrowserSurface: "exclude", systemAudio: "include", surfaceSwitching: "include",
    }));
    expect(mixed, "the tab's sound and the microphone, mixed").toHaveBeenCalledTimes(2);
  });

  it("records both sides from the device, with no share window, only when \"or with\" it is chosen", async () => {
    const { opened } = devices();
    saveCallSound({ id: "mix-1", label: "Stereo Mix (Realtek(R) Audio)" });
    server(["Hello, is this Nurul?"]);
    events.length = 0;
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "or with Stereo Mix" }));
    await screen.findByRole("button", { name: "End" });
    expect(opened).toEqual(["mix-1"]);
    expect(events).not.toContain("share picked");
    expect(mixed, "the device's sound and the microphone, mixed").toHaveBeenCalledTimes(2);
  });

  it("is not offered beside Record call until a device is chosen", () => {
    devices();
    server([]);
    renderWithClient(<Screen />);
    expect(screen.getByRole("button", { name: "Record call" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^or with/ })).toBeNull();
  });

  it("finds the device by its name when the browser gave it a new id", async () => {
    const { opened } = devices();
    saveCallSound({ id: "old-id", label: "Stereo Mix (Realtek(R) Audio)" });
    server(["Hello"]);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "or with Stereo Mix" }));
    await screen.findByRole("button", { name: "End" });
    expect(opened).toEqual(["mix-1"]);
    expect(savedCallSound()?.id, "kept with its new id").toBe("mix-1");
  });

  it("opens the share window, and says why, when the chosen device is not there", async () => {
    devices(DEVICES.filter((d) => d.deviceId !== "mix-1"));
    saveCallSound({ id: "mix-1", label: "Stereo Mix (Realtek(R) Audio)" });
    server(["Hello"]);
    events.length = 0;
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "or with Stereo Mix" }));
    await screen.findByRole("button", { name: "End" });
    expect(events).toContain("share picked");
    expect((await screen.findByRole("alert")).textContent).toContain("Stereo Mix (Realtek(R) Audio) was not found, so the share window opened instead.");
  });

  it("is chosen beside Record call, the computer's own sound first, and can be stopped", async () => {
    devices();
    server([]);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Call sound" }));
    const panel = screen.getByRole("group", { name: "Call sound" });
    expect(within(panel).getAllByText(/CABLE Output/, { selector: "b" }).length, "how to turn it on, with earphones first").toBeGreaterThan(0);
    expect(within(panel).getByText(/One setup for/).textContent).toContain("earphones and speakers");
    fireEvent.click(within(panel).getByRole("button", { name: "Find devices" }));
    const select = await within(panel).findByLabelText<HTMLSelectElement>("The other person's sound");
    expect([...select.options].map((o) => o.textContent)).toEqual(["None", "Stereo Mix (Realtek(R) Audio)", "Headset Microphone (Jabra)"]);
    fireEvent.change(select, { target: { value: "mix-1" } });
    expect(savedCallSound()).toEqual({ id: "mix-1", label: "Stereo Mix (Realtek(R) Audio)" });
    expect(screen.getByRole("button", { name: "or with Stereo Mix" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Record call" }), "Record call stays the share window").toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Stop using it" }));
    await waitFor(() => { expect(savedCallSound()).toBeNull(); });
    expect(screen.queryByRole("button", { name: /^or with/ })).toBeNull();
  });

  it("the mic in the call box writes down only you, even with a device chosen, and points to Record call", async () => {
    const { opened } = devices();
    saveCallSound({ id: "mix-1", label: "Stereo Mix (Realtek(R) Audio)" });
    server([]);
    renderWithClient(<Screen />);
    expect((await screen.findByText(/The mic writes down only you/)).textContent).toContain("use Record call");
    expect(screen.queryByRole("button", { name: "Record the call: you and the other person" })).toBeNull();
    expect(screen.getByRole("button", { name: "Speak the call notes" })).toBeTruthy();
    expect(opened).toEqual([]);
  });
});
