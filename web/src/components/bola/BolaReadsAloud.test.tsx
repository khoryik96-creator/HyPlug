import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { Bola } from "./Bola";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => <button type="button" className="dictate-mic" aria-label="Speak your question to Bola">mic</button> }));

const ALLOWED: Permission[] = ["assistant:use", "dictations:create"];
const at = "2026-12-18T03:30:00Z";
type Person = { label: string; candidateId: string; name: string | null };
const answer = (id: string, status: "queued" | "done" | "failed", text: string | null = null, people: Person[] = []) =>
  ({ id, subjectType: "chat", subjectId: "me", kind: "question", question: "Who first?", status, answer: text, error: null, people, actions: [], createdAt: at });

let items: unknown[] = [];
let said: string[] = [];
let cancels = 0;
let voiceList: { lang: string; localService: boolean }[] = [];
let voicesChanged: (() => void) | null = null;

/** The browser's speech, with the voices given (a computer's own, or only online ones). */
function voices(list: { lang: string; localService: boolean }[]) {
  voiceList = list;
  vi.stubGlobal("SpeechSynthesisUtterance", class { voice: unknown = null; lang = ""; constructor(public text: string) {} });
  vi.stubGlobal("speechSynthesis", {
    getVoices: () => voiceList.map((v) => ({ ...v, default: false, name: v.lang })),
    speak: (u: { text: string }) => { said.push(u.text); },
    cancel: () => { cancels++; },
    addEventListener: (_: string, f: () => void) => { voicesChanged = f; }, removeEventListener: () => undefined,
  });
}

beforeEach(() => {
  items = []; said = []; cancels = 0; voicesChanged = null;
  localStorage.removeItem("hyplug.bola.voice");
  voices([{ lang: "en-GB", localService: true }]);
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled: true, usedPercent: 10 }));
    if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items: [...items] }));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function openChat() {
  renderWithClient(<Bola permissions={ALLOWED} />);
  fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
  return screen.findByRole("dialog", { name: "Bola" });
}

describe("Bola reads its answers aloud", () => {
  it("is off at first; switched on, it is remembered, and answers already there are not read", async () => {
    items = [answer("asa_1", "done", "An earlier answer.")];
    const chat = await openChat();
    await within(chat).findByText("An earlier answer.");
    const sw = within(chat).getByRole("button", { name: "Read answers aloud" });
    expect(sw.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(sw);
    expect(sw.getAttribute("aria-pressed")).toBe("true");
    expect(localStorage.getItem("hyplug.bola.voice")).toBe("on");
    expect(said, "an answer already there is not read").toEqual([]);
  });

  it("reads an answer by itself once it comes in, as the recruiter reads it (with the names)", async () => {
    localStorage.setItem("hyplug.bola.voice", "on");
    items = [answer("asa_2", "queued")];
    const chat = await openChat();
    await within(chat).findByRole("status");
    items = [answer("asa_2", "done", "**Candidate 1** first:\n- the prep call is due", [{ label: "Candidate 1", candidateId: "cand_1", name: "Dana Lim" }])];
    await waitFor(() => { expect(said).toEqual(["Dana Lim first: the prep call is due."]); }, { timeout: 4000 });
  });

  it("stops at once when switched off, on a new question and when the mic is pressed", async () => {
    localStorage.setItem("hyplug.bola.voice", "on");
    const chat = await openChat();
    const before = cancels;
    fireEvent.change(within(chat).getByLabelText("Ask Bola"), { target: { value: "/find Mei Tan" } });
    fireEvent.keyDown(within(chat).getByLabelText("Ask Bola"), { key: "Enter" });
    expect(cancels, "a new question").toBeGreaterThan(before);
    const afterAsk = cancels;
    fireEvent.click(within(chat).getByRole("button", { name: "Speak your question to Bola" })); // by mouse or keyboard alike
    expect(cancels, "the mic").toBeGreaterThan(afterAsk);
    const afterMic = cancels;
    fireEvent.click(within(chat).getByRole("button", { name: "Read answers aloud" }));
    expect(cancels, "switched off").toBeGreaterThan(afterMic);
    expect(localStorage.getItem("hyplug.bola.voice")).toBeNull();
  });

  it("stays off and says why where the computer has only online voices (names never leave it)", async () => {
    voices([{ lang: "en-US", localService: false }]);
    localStorage.setItem("hyplug.bola.voice", "on"); // switched on on a computer that had a voice
    items = [answer("asa_3", "queued")];
    const chat = await openChat();
    const sw = within(chat).getByRole("button", { name: "Read answers aloud" });
    expect(sw.getAttribute("aria-pressed"), "off here").toBe("false");
    fireEvent.click(sw);
    expect(sw.getAttribute("aria-pressed")).toBe("false");
    expect(within(chat).getByText(/has no voice of its own/)).toBeTruthy();
    items = [answer("asa_3", "done", "Not read.")];
    await within(chat).findByText("Not read.", undefined, { timeout: 4000 });
    expect(said).toEqual([]);
  });

  it("stays silent while a recording runs, as the microphone would take its voice in (a call: the other person would hear it)", async () => {
    localStorage.setItem("hyplug.bola.voice", "on");
    items = [answer("asa_4", "queued")];
    const chat = await openChat();
    await within(chat).findByRole("status");
    const bar = document.body.appendChild(Object.assign(document.createElement("div"), { className: "recording-bar" }));
    try {
      items = [answer("asa_4", "done", "Not read over the call.")];
      await within(chat).findByText("Not read over the call.", undefined, { timeout: 4000 });
      expect(said).toEqual([]);
    } finally { bar.remove(); }
  });

  it("reads only the newest when two answers come in at once", async () => {
    localStorage.setItem("hyplug.bola.voice", "on");
    items = [answer("asa_6", "queued"), answer("asa_5", "queued")];
    const chat = await openChat();
    await within(chat).findAllByRole("status");
    items = [answer("asa_6", "done", "The newest answer."), answer("asa_5", "done", "An older answer.")];
    await within(chat).findByText("The newest answer.", undefined, { timeout: 4000 });
    expect(said).toEqual(["The newest answer."]);
  });

  it("pressed before the browser has its voices, it stays on and the note goes once they come", async () => {
    voices([]);
    items = [answer("asa_7", "queued")];
    const chat = await openChat();
    const sw = within(chat).getByRole("button", { name: "Read answers aloud" });
    fireEvent.click(sw);
    expect(within(chat).getByText(/has no voice of its own/)).toBeTruthy();
    voiceList = [{ lang: "en-GB", localService: true }];
    act(() => { voicesChanged?.(); });
    expect(within(chat).queryByText(/has no voice of its own/), "the note goes").toBeNull();
    expect(sw.getAttribute("aria-pressed")).toBe("true");
    items = [answer("asa_7", "done", "Read once the voices came.")];
    await waitFor(() => { expect(said).toEqual(["Read once the voices came."]); }, { timeout: 4000 });
  });

  // 1.243.0: Bola replies faster by voice.
  it("reads the first sentence while the rest is still being written, then each one after it, without starting over", async () => {
    localStorage.setItem("hyplug.bola.voice", "on");
    const dana = [{ label: "Candidate 1", candidateId: "cand_1", name: "Dana Lim" }];
    items = [answer("asa_8", "queued")];
    const chat = await openChat();
    await within(chat).findByRole("status");
    items = [answer("asa_8", "queued", "Candidate 1 is furthest along: her second interview is on Friday.", dana)];
    await waitFor(() => { expect(said).toEqual(["Dana Lim is furthest along: her second interview is on Friday."]); }, { timeout: 2000 });
    expect(within(chat).getByText(/her second interview is on Friday/), "on screen as it is read").toBeTruthy();
    expect(within(chat).getByRole("status").textContent, "the rest is still coming").toContain("Still writing");
    expect(within(chat).getByText("Writing…"), "and the header says so").toBeTruthy();
    const started = cancels;
    items = [answer("asa_8", "done", "Candidate 1 is furthest along: her second interview is on Friday. Arif Rahman waits for feedback.\n- Chase it on Thursday", dana)];
    await waitFor(() => { expect(said).toEqual(["Dana Lim is furthest along: her second interview is on Friday.", "Arif Rahman waits for feedback.", "Chase it on Thursday."]); }, { timeout: 2000 });
    expect(cancels, "the rest follows on, never cutting the first sentence off").toBe(started);
  });

  it("reads the words that followed a line it read already, as a list after a colon", async () => {
    localStorage.setItem("hyplug.bola.voice", "on");
    items = [answer("asa_12", "queued")];
    const chat = await openChat();
    await within(chat).findByRole("status");
    items = [answer("asa_12", "queued", "Two people fit:")];
    await waitFor(() => { expect(said).toEqual(["Two people fit:"]); }, { timeout: 2000 });
    items = [answer("asa_12", "done", "Two people fit:\n- Arif Rahman, five years\n- Mei Tan, three years")];
    await waitFor(() => { expect(said).toEqual(["Two people fit:", "Arif Rahman, five years.", "Mei Tan, three years."]); }, { timeout: 2000 });
  });

  it("a new question stops the rest of an answer being read", async () => {
    localStorage.setItem("hyplug.bola.voice", "on");
    items = [answer("asa_10", "queued")];
    const chat = await openChat();
    await within(chat).findByRole("status");
    items = [answer("asa_10", "queued", "Mei Tan was sent on Monday.")];
    await waitFor(() => { expect(said).toEqual(["Mei Tan was sent on Monday."]); }, { timeout: 2000 });
    fireEvent.change(within(chat).getByLabelText("Ask Bola"), { target: { value: "/find Arif Rahman" } });
    fireEvent.keyDown(within(chat).getByLabelText("Ask Bola"), { key: "Enter" });
    items = [answer("asa_10", "done", "Mei Tan was sent on Monday. Not read after the new question.")];
    await within(chat).findByText(/Not read after the new question/, undefined, { timeout: 2000 });
    expect(said).toEqual(["Mei Tan was sent on Monday."]);

  });

  it("an answer whose first sentence comes during a recording stays silent to its end", async () => {
    localStorage.setItem("hyplug.bola.voice", "on");
    items = [answer("asa_11", "queued")];
    const chat = await openChat();
    await within(chat).findByRole("status");
    const bar = document.body.appendChild(Object.assign(document.createElement("div"), { className: "recording-bar" }));
    try {
      items = [answer("asa_11", "queued", "Not read over the call.")];
      await within(chat).findByText("Not read over the call.", undefined, { timeout: 2000 });
    } finally { bar.remove(); }
    items = [answer("asa_11", "done", "Not read over the call. Nor the rest of it.")];
    await within(chat).findByText(/Nor the rest of it/, undefined, { timeout: 2000 });
    expect(said).toEqual([]);
  });

  it("shows an answer's first sentences within half a second of the server having them (it asked every 2 seconds)", async () => {
    items = [answer("asa_9", "queued")];
    const chat = await openChat();
    await within(chat).findByRole("status");
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    items = [answer("asa_9", "queued", "Dana Lim is furthest along.")];
    await within(chat).findByText("Dana Lim is furthest along.", undefined, { timeout: 900 });
  });
});
