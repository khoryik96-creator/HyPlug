import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { Bola } from "./Bola";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => <button type="button" aria-label="Speak your question to Bola">mic</button> }));

const ALLOWED: Permission[] = ["assistant:use", "dictations:create"];
const at = "2026-12-18T03:30:00Z";
type Person = { label: string; candidateId: string; name: string | null };
const answer = (id: string, status: "queued" | "done", text: string | null = null, people: Person[] = []) =>
  ({ id, subjectType: "chat", subjectId: "me", kind: "question", question: "Who first?", status, answer: text, error: null, people, createdAt: at });

let items: unknown[] = [];
let said: string[] = [];
let cancels = 0;

/** The browser's speech, with the voices given (a computer's own, or only online ones). */
function voices(list: { lang: string; localService: boolean }[]) {
  vi.stubGlobal("SpeechSynthesisUtterance", class { voice: unknown = null; lang = ""; constructor(public text: string) {} });
  vi.stubGlobal("speechSynthesis", {
    getVoices: () => list.map((v) => ({ ...v, default: false, name: v.lang })),
    speak: (u: { text: string }) => { said.push(u.text); },
    cancel: () => { cancels++; },
    addEventListener: () => undefined, removeEventListener: () => undefined,
  });
}

beforeEach(() => {
  items = []; said = []; cancels = 0;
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
    fireEvent.pointerDown(within(chat).getByRole("button", { name: "Speak your question to Bola" }));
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
});
