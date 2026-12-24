// A note said aloud on any record (a contact here): written by the AI as
// short notes, Undo putting back the words as said; a call recorded into a
// note of kind Call.
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { AI_WAIT_MS } from "./aiEmail/AiEmailHelp";
import { away } from "./dictation/callFakes";
import { placeNotes, putNotes, tidyWaitMs } from "./dictation/useSpokenNote";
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
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (devices) Object.defineProperty(navigator, "mediaDevices", devices);
  else Reflect.deleteProperty(navigator, "mediaDevices");
});

const done = (other: string, status = "done") => ok({ id: "dso", status, sections: [], other, error: status === "failed" ? "the provider timed out" : null });

/** The server: the speech read as SAID; the AI writing NOTES (or off; or as `sort` answers for each sort). */
function server({ aiOff = false, sort = () => Promise.resolve(done(NOTES)) }: { aiOff?: boolean; sort?: (id: string) => Promise<unknown> } = {}) {
  vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ id: "dic_1", status: "reading" }), { status: 202 })));
  vi.spyOn(api, "GET").mockImplementation(((path: string, o?: { params: { path: Record<string, string> } }) => (
    path === "/v1/dictations/sorts/{sortId}" ? sort(o?.params.path.sortId ?? "") : Promise.resolve(ok(
      path === "/v1/notes" ? { items: [], hiddenSensitive: 0 }
        : path === "/v1/dictations/{dictationId}" ? { id: "dic_1", status: "done", text: SAID }
          : { items: [] },
    )))) as never);
  let sorts = 0;
  return vi.spyOn(api, "POST").mockImplementation(((path: string) => {
    if (path !== "/v1/dictations/sorts") return Promise.resolve(ok({ id: "note_1" }));
    sorts += 1;
    return Promise.resolve(aiOff ? failure("DICTATION_SORT_AI_OFF", "Sorting the notes needs the AI", undefined, 409)
      : ok({ id: `dso_${String(sorts)}`, status: "sorting", sections: [], other: null, error: null }));
  }) as never);
}

/** An answer held back until released (the AI still writing). */
function held() {
  let release: (v: unknown) => void = () => undefined;
  const answer = new Promise((r) => { release = r; });
  return { answer, release };
}
const sortsAsked = (post: { mock: { calls: unknown[][] } }) => post.mock.calls.filter(([path]) => path === "/v1/dictations/sorts").length;
const asked = (id: string) => (api.GET as unknown as { mock: { calls: unknown[][] } }).mock.calls
  .some(([path, o]) => path === "/v1/dictations/sorts/{sortId}" && (o as { params: { path: { sortId: string } } }).params.path.sortId === id);

const note = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Note" });
const go = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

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
    // More said or typed before or after the words meanwhile stays; the words themselves changed: none.
    expect(placeNotes("A. said", "A. said. B.", 3, 7, "- P.")).toBe("A.\n- P.\n. B.");
    expect(placeNotes("A. said", "Z. A. said", 3, 7, "- P.")).toBe("Z. A.\n- P.");
    expect(placeNotes("A. said", "A. sad", 3, 7, "- P.")).toBeNull();
  });

  it("writes the first words as notes even when more were said meanwhile (those stay as said)", async () => {
    const first = held();
    const post = server({ sort: () => first.answer });
    renderWithClient(<Timeline subjectType="contact" subjectId="ctc_1" permissions={MAY} />);
    await speak();
    await waitFor(() => { expect(asked("dso_1")).toBe(true); }, { timeout: 5000 });
    await speak(); // while the first are tidied
    await waitFor(() => { expect(note().value).toBe(`${SAID} ${SAID}`); }, { timeout: 5000 }); // read back in a second or so
    expect(sortsAsked(post)).toBe(1);
    first.release(done(NOTES));
    await waitFor(() => { expect(screen.getByText("Tidied by AI")).toBeTruthy(); }, { timeout: 8000 });
    expect(note().value).toBe(`${NOTES}\n${SAID}`);
    fireEvent.click(screen.getByRole("button", { name: "Undo (as spoken)" }));
    expect(note().value).toBe(`${SAID} ${SAID}`);
  }, 15000);

  it("lets the next words be tidied after Keep as said, whatever the given-up one answers", async () => {
    const first = held();
    const post = server({ sort: (id) => (id === "dso_1" ? first.answer : Promise.resolve(done(NOTES))) });
    renderWithClient(<Timeline subjectType="contact" subjectId="ctc_1" permissions={MAY} />);
    await speak();
    await waitFor(() => { expect(asked("dso_1")).toBe(true); }, { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: "Keep as said" }));
    await speak();
    await waitFor(() => { expect(sortsAsked(post)).toBe(2); }, { timeout: 5000 });
    first.release(done("- Given up."));
    await waitFor(() => { expect(screen.getByText("Tidied by AI")).toBeTruthy(); }, { timeout: 8000 });
    expect(note().value).toBe(`${SAID}\n${NOTES}`);
  }, 15000);

  it("keeps the Kind and Record call as they are while the words are tidied", async () => {
    const first = held();
    server({ sort: () => first.answer });
    vi.stubGlobal("AudioContext", vi.fn());
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
      getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }), getDisplayMedia: vi.fn() } });
    renderWithClient(<Timeline subjectType="contact" subjectId="ctc_1" permissions={MAY} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Kind" }), { target: { value: "call" } });
    await speak();
    await screen.findByText(/Tidying what you said/, {}, { timeout: 5000 });
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Kind" }).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Record call" })).toBeNull();
  });

  it("takes the 'kept as you said it' away once the note is added", async () => {
    server({ sort: () => Promise.resolve(done("", "failed")) });
    renderWithClient(<Timeline subjectType="contact" subjectId="ctc_1" permissions={MAY} />);
    await speak();
    expect((await screen.findByRole("alert", {}, { timeout: 8000 })).textContent).toContain("could not tidy it");
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => { expect(note().value).toBe(""); });
    fireEvent.change(note(), { target: { value: "Next note" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is written when HyPlug is away for 20 seconds meanwhile (an update), asked of the AI once", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let writing = true;
    const post = server({ sort: () => Promise.resolve(done(NOTES, writing ? "sorting" : "done")) });
    let down = false;
    away(() => down);
    renderWithClient(<Timeline subjectType="contact" subjectId="ctc_1" permissions={MAY} />);
    await speak();
    await waitFor(() => { expect(asked("dso_1")).toBe(true); }, { timeout: 5000 });
    down = true;
    await go(10_000);
    writing = false; // written while HyPlug is away
    await go(10_000);
    expect(screen.getByText(/Tidying what you said/), "the screen goes on as before").toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    down = false;
    await go(1500); // asked every second
    expect(screen.getByText("Tidied by AI")).toBeTruthy();
    expect(note().value).toBe(NOTES);
    expect(sortsAsked(post)).toBe(1);
  });

  it("is written when HyPlug is away for 40 seconds as it is sent to the AI; not sent after Keep as said", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const post = server();
    let down = true;
    away((path) => down && path === "/v1/dictations/sorts");
    renderWithClient(<Timeline subjectType="contact" subjectId="ctc_1" permissions={MAY} />);
    await speak();
    await waitFor(() => { expect(sortsAsked(post)).toBeGreaterThan(0); }, { timeout: 5000 });
    await go(40_000);
    expect(screen.getByText(/Tidying what you said/), "the screen goes on as before").toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    down = false;
    await go(10_000); // tried every 15 seconds by now
    expect(note().value).toBe(NOTES);

    down = true;
    const before = sortsAsked(post);
    await speak();
    await waitFor(() => { expect(sortsAsked(post)).toBe(before + 1); }, { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: "Keep as said" }));
    down = false;
    await go(10_000);
    expect(sortsAsked(post), "nobody would read it, and it would be paid for").toBe(before + 1);
    expect(note().value).toBe(`${NOTES} ${SAID}`);
  });

  it("stays as said when the AI does not answer in its time, saying so", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const post = server({ sort: () => Promise.resolve(done("", "sorting")) });
    renderWithClient(<Timeline subjectType="contact" subjectId="ctc_1" permissions={MAY} />);
    await speak();
    await waitFor(() => { expect(asked("dso_1")).toBe(true); }, { timeout: 5000 });
    await go(AI_WAIT_MS - 5000);
    expect(screen.getByText(/Tidying what you said/)).toBeTruthy();
    await go(6000);
    expect(screen.getByRole("alert").textContent).toContain("The AI took too long: kept as you said it.");
    expect(note().value).toBe(SAID);
    expect(sortsAsked(post)).toBe(1);
  });

  it("waits as long as for a call's notes when a recorded call is written", () => {
    expect(tidyWaitMs("short")).toBe(AI_WAIT_MS);
    expect(tidyWaitMs("x".repeat(20001))).toBe(6 * 60 * 1000);
  });
});
