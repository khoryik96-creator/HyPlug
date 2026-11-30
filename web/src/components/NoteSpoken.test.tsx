// A note said aloud on any record (a contact here): written by the AI as
// short notes, Undo putting back the words as said; a call recorded into a
// note of kind Call.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { putNotes } from "./dictation/useSpokenNote";
import { Timeline } from "./Timeline";

class FakeRecorder {
  static isTypeSupported = (t: string) => t === "audio/webm;codecs=opus";
  state = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["opus"], { type: "audio/webm" }) });
    this.onstop?.();
  }
}

const SAID = "uh so spoke to Siti at Acme, they want 2 CVs by Friday";
const NOTES = "- Spoke to Siti at Acme.\n- They want 2 CVs by Friday.";
const MAY: Permission[] = ["notes:read", "notes:create", "dictations:create"];
const devices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");

beforeEach(() => {
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (devices) Object.defineProperty(navigator, "mediaDevices", devices);
  else Reflect.deleteProperty(navigator, "mediaDevices");
});

/** The server: the speech read as SAID; the AI writing NOTES (or off). */
function server({ aiOff = false } = {}) {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: "dic_1", status: "reading" }), { status: 202 }));
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/notes" ? { items: [], hiddenSensitive: 0 }
      : path === "/v1/dictations/sorts/{sortId}" ? { id: "dso_1", status: "done", sections: [], other: NOTES, error: null }
        : path === "/v1/dictations/{dictationId}" ? { id: "dic_1", status: "done", text: SAID }
          : { items: [] },
  ))) as never);
  return vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/dictations/sorts"
      ? aiOff ? failure("DICTATION_SORT_AI_OFF", "Sorting the notes needs the AI", undefined, 409) : ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null })
      : ok({ id: "note_1" }),
  )) as never);
}

const note = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Note" });

async function speak() {
  fireEvent.click(await screen.findByRole("button", { name: "Speak the note" }));
  fireEvent.click(await screen.findByRole("button", { name: "Stop and write it in the note" }));
}

describe("a note said aloud", () => {
  it("is written by the AI as short notes, every number kept from it; Undo puts back the words as said", async () => {
    const post = server();
    renderWithClient(<Timeline subjectType="contact" subjectId="ctc_1" permissions={MAY} />);
    fireEvent.change(note(), { target: { value: "Called her." } });
    await speak();
    await waitFor(() => { expect(screen.getByText("Tidied by AI")).toBeTruthy(); }, { timeout: 8000 });
    expect(sentBody(post)).toEqual({ text: SAID, sections: [], kind: "note" }); // the server hides the numbers from the AI
    expect(note().value).toBe(`Called her.\n${NOTES}`);

    fireEvent.click(screen.getByRole("button", { name: "Undo (as spoken)" }));
    expect(note().value).toBe(`Called her. ${SAID}`);
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/notes", expect.anything()); });
  });

  it("keeps the words as said, quietly, when the AI is off", async () => {
    server({ aiOff: true });
    renderWithClient(<Timeline subjectType="company" subjectId="cmp_1" permissions={MAY} />);
    await speak();
    await waitFor(() => { expect(note().value).toBe(SAID); }, { timeout: 8000 });
    await waitFor(() => { expect(screen.queryByText(/Tidying/)).toBeNull(); });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("offers Record call for a call, and no mic to those who may not dictate", () => {
    server();
    vi.stubGlobal("AudioContext", vi.fn());
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn(), getDisplayMedia: vi.fn() } });
    renderWithClient(<Timeline subjectType="contact" subjectId="ctc_1" permissions={MAY} />);
    expect(screen.queryByRole("button", { name: "Record call" })).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Kind" }), { target: { value: "call" } });
    expect(screen.getByRole("button", { name: "Record call" })).toBeTruthy();
    cleanup();
    renderWithClient(<Timeline subjectType="contact" subjectId="ctc_1" permissions={["notes:read", "notes:create"]} />);
    expect(screen.queryByRole("button", { name: "Speak the note" })).toBeNull();
  });

  it("puts short notes on lines of their own where the words were", () => {
    expect(putNotes("Called. said this. Then more", 8, 18, "- Point.")).toBe("Called.\n- Point.\nThen more");
    expect(putNotes("said", 0, 4, "- Point.")).toBe("- Point.");
  });
});
