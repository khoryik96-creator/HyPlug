import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { guardLeaving } from "../../leaveGuard";
import { ok, renderWithClient, sentBody } from "../../test-utils";
import { type OwlFound, owlFind } from "../owl/owlAsks";
import { Bola } from "./Bola";

let said = "";
vi.mock("../dictation/Dictate", () => ({
  DictateButton: ({ onText, what }: { onText: (t: string) => void; what: string }) =>
    <button type="button" aria-label={`Speak ${what}`} onClick={() => { onText(said); }}>mic</button>,
}));
vi.mock("../owl/owlAsks", () => ({ owlFind: vi.fn() }));

const ALLOWED: Permission[] = ["assistant:use", "dictations:create"];
const hit = (name: string, id: string, detail = "", alike = false) => ({ name, detail, url: `${window.location.origin}/#/candidates/${id}`, alike });
const finds = (groups: OwlFound[]) => { vi.mocked(owlFind).mockResolvedValue({ groups, searched: ["Candidates", "Jobs"] }); };

function serve(enabled = true) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled, usedPercent: 10 }));
    if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items: [] }));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
}

async function chatWith(enabled = true) {
  serve(enabled);
  renderWithClient(<Bola permissions={ALLOWED} />);
  fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
  const chat = await screen.findByRole("dialog");
  await within(chat).findByText(enabled ? "Ready · drop a record or ask" : /No AI · open/);
  return chat;
}

function type(chat: HTMLElement, words: string) {
  const box = within(chat).getByLabelText<HTMLTextAreaElement>("Ask Bola");
  fireEvent.change(box, { target: { value: words } });
  fireEvent.keyDown(box, { key: "Enter" });
}

beforeEach(() => { said = ""; window.location.hash = ""; vi.mocked(owlFind).mockReset(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Bola opens records (1.219.0)", () => {
  it("opens the one record named, without the AI", async () => {
    const post = vi.spyOn(api, "POST");
    finds([{ label: "Candidates", hits: [hit("Dana Lim", "cand_1", "Finance Manager"), hit("Dana Lima", "cand_2")] }]);
    const chat = await chatWith();
    type(chat, "open Dana Lim");
    await within(chat).findByText(/^Opened/);
    expect(window.location.hash).toBe("#/candidates/cand_1");
    expect(within(chat).getByText("open Dana Lim")).toBeTruthy();
    expect(within(chat).getByRole("link", { name: "Dana Lim" }).getAttribute("href")).toBe(`${window.location.origin}/#/candidates/cand_1`);
    expect(within(chat).getByText("· Candidate · Finance Manager")).toBeTruthy();
    expect(vi.mocked(owlFind).mock.calls[0]?.[1]).toBe("Dana Lim");
    expect(post).not.toHaveBeenCalled();
  });

  it("names the kind of record opened", async () => {
    finds([{ label: "Companies", hits: [{ ...hit("Northwind Trading Sdn Bhd", "x"), url: `${window.location.origin}/#/companies/comp_1` }] }]);
    const chat = await chatWith();
    type(chat, "go to the Northwind company");
    await within(chat).findByText("· Company");
    expect(window.location.hash).toBe("#/companies/comp_1");
  });

  it("asks which one when several match, and opens nothing", async () => {
    finds([{ label: "Candidates", hits: [hit("Dana Lim", "cand_1"), hit("Dana Tan", "cand_2")] }, { label: "From JobAdder", hits: [hit("Dana Lim", "ja_1")] }]);
    const chat = await chatWith();
    type(chat, "go to Dana");
    await within(chat).findByText("Which one?");
    expect(within(chat).getAllByRole("link").map((a) => a.textContent)).toEqual(["Dana Lim", "Dana Tan", "Dana Lim"]);
    expect(within(chat).getByText("· JobAdder")).toBeTruthy();
    expect(window.location.hash).toBe("");
  });

  it("offers names only alike as a guess, never opening one", async () => {
    finds([{ label: "Candidates", hits: [hit("Dana Lim", "cand_1", "", true)] }]);
    const chat = await chatWith();
    type(chat, "open Dina Lim");
    await within(chat).findByText("Nothing named “Dina Lim”. Did you mean:");
    expect(window.location.hash).toBe("");
  });

  it("passes the words to the AI when nothing is found, or when 'show me' finds no clear one", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "a1", subjectType: "chat", subjectId: "me", kind: "question", question: "x", status: "queued", answer: null, error: null, people: [], actions: [], createdAt: "2026-12-17T03:30:00Z" }));
    finds([]);
    const chat = await chatWith();
    type(chat, "open the Bluewater pipeline report");
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect((sentBody(post) as { question: string }).question).toBe("open the Bluewater pipeline report");
    finds([{ label: "Jobs", hits: [hit("Senior Auditor", "job_1")] }]);
    type(chat, "show me Auditor");
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(window.location.hash).toBe("");
  });

  it("opens without the AI, and a spoken 'open' too; nothing found says so", async () => {
    finds([]);
    const chat = await chatWith(false);
    type(chat, "open Bea Lim");
    await within(chat).findByText(/Nothing found for “Bea Lim”/);
    finds([{ label: "Candidates", hits: [hit("Aina Yusof", "cand_9")] }]);
    said = "Open Aina Yusof.";
    fireEvent.click(within(chat).getByRole("button", { name: "Speak your question to Bola" }));
    await waitFor(() => { expect(window.location.hash).toBe("#/candidates/cand_9"); });
  });

  it("lists what 'show me' found when there is no AI to ask, and several of one exact name", async () => {
    finds([{ label: "Jobs", hits: [hit("Senior Auditor", "job_1")] }]);
    const chat = await chatWith(false);
    type(chat, "show me Auditor");
    await within(chat).findByText("Did you mean:");
    expect(within(chat).getByRole("link", { name: "Senior Auditor" })).toBeTruthy();
    expect(window.location.hash, "a soft ask lists, it does not open").toBe("");
    finds([{ label: "Candidates", hits: [hit("Dana Lim", "cand_1"), hit("Dana Lim", "cand_2")] }]);
    type(chat, "show me Dana Lim");
    await within(chat).findByText("Which one?");
  });

  it("stays when the page must (a call being recorded), and says so", async () => {
    const asked = vi.fn(() => false);
    const done = guardLeaving(asked);
    try {
      finds([{ label: "Candidates", hits: [hit("Mei Tan", "cand_4")] }]);
      const chat = await chatWith();
      type(chat, "open Mei Tan");
      await within(chat).findByText(/^Stayed on this page/);
      expect(window.location.hash).toBe("");
      expect(asked).toHaveBeenCalledTimes(1);
    } finally { done(); }
  });

  it("folds down on a phone after opening, so the record shows", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(max-width: 520px)", media: q }));
    finds([{ label: "Candidates", hits: [hit("Cara Tan", "cand_3")] }]);
    const chat = await chatWith();
    type(chat, "open Cara Tan");
    await within(chat).findByRole("button", { name: "Open the chat" });
    expect(window.location.hash).toBe("#/candidates/cand_3");
  });
});
