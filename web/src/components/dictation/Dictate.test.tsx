import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { fakeMicPermission, ok, renderWithClient } from "../../test-utils";
import { DictationTextarea, insertAt } from "./Dictate";

class FakeRecorder {
  static isTypeSupported = (t: string) => t === "audio/webm;codecs=opus";
  state = "inactive";
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(_stream: unknown, options?: { mimeType?: string }) { this.mimeType = options?.mimeType ?? ""; }
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["opus audio"], { type: "audio/webm" }) });
    this.onstop?.();
  }
}

const stopped = vi.fn();
/** The mic: works, or is refused with the browser's error (a DOMException). */
function microphone(refused?: DOMException) {
  const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop: stopped }] });
  if (refused) getUserMedia.mockRejectedValueOnce(refused);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  return getUserMedia;
}

function Notes({ dictate = true }: { dictate?: boolean }) {
  const [v, setV] = useState("RFL: better prospects");
  return <DictationTextarea aria-label="Notes" value={v} onValue={setV} dictate={dictate} what="the notes" />;
}

beforeEach(() => {
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, "permissions");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("dictation", () => {
  it("puts text in at the cursor, spaced from the words around it", () => {
    expect(insertAt("RFL:", 4, 4, "better prospects")).toEqual({ value: "RFL: better prospects", caret: 21 });
    expect(insertAt("Notice  month", 7, 7, "one")).toEqual({ value: "Notice one month", caret: 10 });
    expect(insertAt("", 0, 0, "Hello")).toEqual({ value: "Hello", caret: 5 });
    expect(insertAt("expects RM 8,000", 8, 16, "RM 9,000")).toEqual({ value: "expects RM 9,000", caret: 16 });
  });

  it("records, sends the recording with the language spoken, and writes what was said into the box", async () => {
    microphone();
    const sent = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      id: "dic_1", status: "reading", language: "ms", text: null, error: null, seconds: null, createdAt: "2026-11-29T00:00:00Z",
    }), { status: 202 }));
    vi.spyOn(api, "GET").mockResolvedValue(ok({ id: "dic_1", status: "done", language: "ms", text: " notice period one month. ", error: null, seconds: 3, createdAt: "" }));
    renderWithClient(<Notes />);

    fireEvent.click(screen.getByRole("button", { name: "EN, language spoken: English (change to Malay)" }));
    expect(screen.getByRole("button", { name: "BM, language spoken: Malay (change to Chinese)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Speak the notes" }));
    const stop = await screen.findByRole("button", { name: "Stop and write it in the notes" });
    expect(stop.textContent).toContain("0:00");
    fireEvent.click(stop);
    expect(stopped).toHaveBeenCalled(); // the microphone is let go at once
    expect(await screen.findByText("Writing…")).toBeTruthy();

    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Notes").value).toBe("RFL: better prospects notice period one month."); }, { timeout: 4000 });
    const body = sent.mock.calls[0]?.[1]?.body as FormData;
    expect(sent.mock.calls[0]?.[0]).toBe("/v1/dictations");
    expect(body.get("language")).toBe("ms");
    expect(body.get("waitSeconds")).toBe("180"); // not read after the mic stops waiting: a backlog never holds up new words
    expect((body.get("file") as File).name).toBe("speech.webm");
    expect(localStorage.getItem("hyplug.dictation.language")).toBe("ms"); // remembered next time
    expect(screen.getByRole("button", { name: "Speak the notes" })).toBeTruthy();
  });

  it("works when mounted twice, as React's development mode does", async () => {
    microphone();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: "dic_3", status: "reading" }), { status: 202 }));
    vi.spyOn(api, "GET").mockResolvedValue(ok({ id: "dic_3", status: "done", text: "one month notice" }));
    renderWithClient(<StrictMode><Notes /></StrictMode>);
    fireEvent.click(screen.getByRole("button", { name: "Speak the notes" }));
    fireEvent.click(await screen.findByRole("button", { name: "Stop and write it in the notes" }));
    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Notes").value).toBe("RFL: better prospects one month notice"); }, { timeout: 4000 });
  });

  it("says why when the recording could not be read, and when no microphone is found", async () => {
    microphone();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: "dic_2", status: "reading" }), { status: 202 }));
    vi.spyOn(api, "GET").mockResolvedValue(ok({ id: "dic_2", status: "failed", error: "Nothing was heard: check the microphone and speak again." }));
    renderWithClient(<Notes />);
    fireEvent.click(screen.getByRole("button", { name: "Speak the notes" }));
    fireEvent.click(await screen.findByRole("button", { name: "Stop and write it in the notes" }));
    expect((await screen.findByRole("alert", {}, { timeout: 4000 })).textContent).toContain("Nothing was heard");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Notes").value).toBe("RFL: better prospects");
    cleanup();

    microphone(new DOMException("Requested device not found", "NotFoundError"));
    renderWithClient(<Notes />);
    fireEvent.click(screen.getByRole("button", { name: "Speak the notes" }));
    await act(() => Promise.resolve());
    expect(screen.getByRole("alert").textContent).toContain("No microphone was found: the laptop’s own may be switched off");
  });

  it("says the mic is blocked for this site, and clears that once it is allowed, so the next press works", async () => {
    const site = fakeMicPermission("denied");
    const mic = microphone(new DOMException("Permission denied", "NotAllowedError"));
    renderWithClient(<Notes />);
    fireEvent.click(screen.getByRole("button", { name: "Speak the notes" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The microphone is blocked for this site");
    await waitFor(() => { expect(site.query).toHaveBeenCalled(); });
    await act(() => new Promise((r) => setTimeout(r, 0)));
    act(() => { site.set("prompt"); }); // the person set it back to Ask (or Allow)
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Speak the notes" }));
    expect(await screen.findByRole("button", { name: "Stop and write it in the notes" })).toBeTruthy();
    expect(mic).toHaveBeenCalledTimes(2);
  });

  it("has no mic for those who may not dictate, or in a browser that cannot record", () => {
    renderWithClient(<Notes dictate={false} />);
    expect(screen.queryByRole("button", { name: "Speak the notes" })).toBeNull();
    cleanup();
    vi.stubGlobal("MediaRecorder", undefined);
    renderWithClient(<Notes />);
    expect(screen.queryByRole("button", { name: "Speak the notes" })).toBeNull();
    expect(screen.getByLabelText("Notes")).toBeTruthy();
  });
});
