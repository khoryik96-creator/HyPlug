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
  const { getUserMedia } = browser();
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
  return { opened, md };
}

describe("a call in a desktop app, from the computer's own sound (1.166.0)", () => {
  it("records both sides with no share window once the call sound is chosen", async () => {
    const { opened } = devices();
    saveCallSound({ id: "mix-1", label: "Stereo Mix (Realtek(R) Audio)" });
    server(["Hello, is this Nurul?"]);
    events.length = 0;
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    expect(opened).toEqual(["mix-1"]);
    expect(events).not.toContain("share picked");
    expect(mixed, "the device's sound and the microphone, mixed").toHaveBeenCalledTimes(2);
  });

  it("finds the device by its name when the browser gave it a new id", async () => {
    const { opened } = devices();
    saveCallSound({ id: "old-id", label: "Stereo Mix (Realtek(R) Audio)" });
    server(["Hello"]);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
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
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    expect(events).toContain("share picked");
    expect((await screen.findByRole("alert")).textContent).toContain("Stereo Mix (Realtek(R) Audio) was not found, so the share window opened instead.");
  });

  it("is chosen beside Record call, the computer's own sound first, and can be stopped", async () => {
    devices();
    server([]);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: /Call sound: not set/ }));
    const panel = screen.getByRole("group", { name: "Call sound" });
    expect(within(panel).getAllByText(/CABLE Output/, { selector: "b" }).length, "how to turn it on, with earphones first").toBeGreaterThan(0);
    expect(within(panel).getByText(/One setup for/).textContent).toContain("earphones and speakers");
    fireEvent.click(within(panel).getByRole("button", { name: "Find devices" }));
    const select = await within(panel).findByLabelText<HTMLSelectElement>("The other person's sound");
    expect([...select.options].map((o) => o.textContent)).toEqual([
      "None: ask with the share window each time", "Stereo Mix (Realtek(R) Audio)", "Headset Microphone (Jabra)",
    ]);
    fireEvent.change(select, { target: { value: "mix-1" } });
    expect(savedCallSound()).toEqual({ id: "mix-1", label: "Stereo Mix (Realtek(R) Audio)" });
    expect(screen.getByRole("button", { name: /Call sound: Stereo Mix/ })).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Stop using it" }));
    await waitFor(() => { expect(savedCallSound()).toBeNull(); });
  });

  it("the mic in the call box records both sides at once when the call sound is chosen (1.170.1)", async () => {
    const { opened } = devices();
    saveCallSound({ id: "mix-1", label: "Stereo Mix (Realtek(R) Audio)" });
    server(["Hello, is this Nurul?"]);
    events.length = 0;
    renderWithClient(<Screen />);
    expect(screen.queryByText(/The mic writes down only you/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Record the call: you and the other person" }));
    await screen.findByRole("button", { name: "End" });
    expect(opened).toEqual(["mix-1"]);
    expect(events).not.toContain("share picked");
  });

  it("says the mic writes down only you until the call sound is chosen", async () => {
    devices();
    server([]);
    renderWithClient(<Screen />);
    expect(await screen.findByText(/The mic writes down only you/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Record the call: you and the other person" })).toBeNull();
  });
});
