import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient, sentBody } from "../../test-utils";
import { owlFind } from "../owl/owlAsks";
import { Bola } from "./Bola";
import { START_SIZE } from "./bolaSize";

// The mic: what Whisper wrote out is handed over as said (the recording itself is the dictation's own tests).
let said = "";
vi.mock("../dictation/Dictate", () => ({
  DictateButton: ({ onText, what }: { onText: (t: string) => void; what: string }) =>
    <button type="button" aria-label={`Speak ${what}`} onClick={() => { onText(said); }}>mic</button>,
}));
vi.mock("../owl/owlAsks", () => ({ owlFind: vi.fn() }));

const ALLOWED: Permission[] = ["assistant:use", "dictations:create"];
const at = "2026-12-17T03:30:00Z";
const answer = (id: string, question: string, status: "queued" | "done" | "failed", text: string | null = null) =>
  ({ id, subjectType: "chat", subjectId: "me", kind: "question", question, status, answer: text, error: status === "failed" ? "The AI is busy." : null, people: [] as { label: string; candidateId: string; name: string | null }[], actions: [], createdAt: at });

function serve(items: unknown[], enabled = true) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled, usedPercent: 10 }));
    if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items: [...items] })); // a fresh list each time, as from the server
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
}

beforeEach(() => { localStorage.removeItem("hyplug.bola.side"); said = ""; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Bola", () => {
  it("is a ball that a double-click turns into a chat docked bottom right, and back", async () => {
    serve([]);
    renderWithClient(<Bola permissions={ALLOWED} />);
    const ball = screen.getByRole("button", { name: "Bola" });
    fireEvent.click(ball);
    expect(screen.queryByRole("dialog", { name: "Bola" }), "a single click leaves it a ball").toBeNull();
    fireEvent.doubleClick(ball);
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    expect(chat.className).toContain("right");
    expect(ball.getAttribute("aria-expanded")).toBe("true");
    await waitFor(() => { expect(document.activeElement).toBe(screen.getByLabelText("Ask Bola")); });
    fireEvent.doubleClick(ball);
    expect(screen.queryByRole("dialog", { name: "Bola" })).toBeNull();
  });

  it("opens with a double tap on a phone, and with Enter from the keyboard; Escape and Back to a ball close it", async () => {
    serve([]);
    renderWithClient(<Bola permissions={ALLOWED} />);
    const ball = screen.getByRole("button", { name: "Bola" });
    fireEvent.pointerUp(ball, { pointerType: "touch", timeStamp: 1000 });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.pointerUp(ball, { pointerType: "touch", timeStamp: 1200 });
    fireEvent.keyDown(await screen.findByRole("dialog", { name: "Bola" }), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => { expect(document.activeElement).toBe(ball); });
    fireEvent.keyDown(ball, { key: "Enter" });
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Back to a ball" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("moves to the bottom left and back, and remembers the side", async () => {
    serve([]);
    renderWithClient(<Bola permissions={ALLOWED} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    fireEvent.click(await screen.findByRole("button", { name: "Move to the bottom left" }));
    expect(screen.getByRole("dialog").className).toContain("left");
    expect(localStorage.getItem("hyplug.bola.side")).toBe("left");
    cleanup();
    renderWithClient(<Bola permissions={ALLOWED} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    expect((await screen.findByRole("dialog")).className, "opened again where it was left").toContain("left");
    fireEvent.click(screen.getByRole("button", { name: "Move to the bottom right" }));
    expect(localStorage.getItem("hyplug.bola.side")).toBe("right");
  });

  it("shows Owl's chat oldest first and asks a question as Owl does", async () => {
    serve([answer("a2", "Who to call first?", "queued"), answer("a1", "Good morning", "done", "Morning! **Two** offers waiting.")]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(answer("a3", "Draft a WhatsApp", "queued")));
    renderWithClient(<Bola permissions={ALLOWED} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const chat = await screen.findByRole("dialog");
    await within(chat).findByText("Two");
    const texts = [...chat.querySelectorAll(".bola-msg.you")].map((n) => n.textContent);
    expect(texts).toEqual(["Good morning", "Who to call first?"]);
    expect(within(chat).getByRole("status").textContent).toBe("Thinking…");
    expect(screen.getByRole("button", { name: "Bola" }).className, "the ball swirls while Bola thinks").toContain("thinking");
    fireEvent.change(within(chat).getByLabelText("Ask Bola"), { target: { value: "Draft a WhatsApp" } });
    fireEvent.keyDown(within(chat).getByLabelText("Ask Bola"), { key: "Enter" });
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(sentBody(post)).toEqual({ subjectType: "chat", subjectId: "me", kind: "question", question: "Draft a WhatsApp" });
    expect(within(chat).getByLabelText<HTMLTextAreaElement>("Ask Bola").value).toBe("");
  });

  it("finds with /find, without the AI, and says so when the AI is off", async () => {
    serve([], false);
    const post = vi.spyOn(api, "POST");
    vi.mocked(owlFind).mockResolvedValue({ groups: [{ label: "Candidates", hits: [{ name: "Dana Lim", detail: "Finance Manager", url: "http://localhost/#/candidates/cand_1", alike: false }] }], searched: ["Candidates"] });
    renderWithClient(<Bola permissions={[...ALLOWED, "aiproviders:manage"]} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const chat = await screen.findByRole("dialog");
    await within(chat).findByText(/Bola needs the AI/);
    expect(within(chat).getByRole("link", { name: "Set one up" }).getAttribute("href")).toBe("#/ai-provider");
    const box = within(chat).getByLabelText<HTMLTextAreaElement>("Ask Bola");
    fireEvent.change(box, { target: { value: "Who is Dana?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box.value, "a question waits while the AI is off").toBe("Who is Dana?");
    expect(within(chat).getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled, "Send cannot ask without the AI").toBe(true);
    fireEvent.change(box, { target: { value: "/find Dana" } });
    expect(within(chat).getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled, "but it can find").toBe(false);
    fireEvent.keyDown(box, { key: "Enter" });
    expect((await within(chat).findByRole("link", { name: "Dana Lim" })).getAttribute("href")).toBe("http://localhost/#/candidates/cand_1");
    expect(vi.mocked(owlFind).mock.calls[0]?.[1]).toBe("Dana");
    expect(post).not.toHaveBeenCalled();
  });

  it("tells Bola which candidate's page is open, so it can read them (1.220.0)", async () => {
    serve([]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(answer("a1", "Is this candidate a fit?", "queued")));
    window.location.hash = "#/candidates/cand_7k2/screening";
    try {
      renderWithClient(<Bola permissions={ALLOWED} />);
      fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
      const chat = await screen.findByRole("dialog");
      await within(chat).findByText("Ready · drop a record or ask");
      const box = within(chat).getByLabelText("Ask Bola");
      fireEvent.change(box, { target: { value: "Is this candidate a fit?" } });
      fireEvent.keyDown(box, { key: "Enter" });
      await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
      expect(sentBody(post)).toEqual({ subjectType: "chat", subjectId: "me", kind: "question", question: "Is this candidate a fit?", candidateId: "cand_7k2" });
      window.location.hash = "#/candidates";
      fireEvent.change(box, { target: { value: "And now?" } });
      fireEvent.keyDown(box, { key: "Enter" });
      await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
      expect(sentBody(post, 1), "no candidate open: none sent").not.toHaveProperty("candidateId");
      expect(sentBody(post, 1), "nor anything else").not.toHaveProperty("onScreen");
      window.location.hash = "#/contacts/cont_4q/calls/bd"; // 1.224.0: a job, company or contact open
      fireEvent.change(box, { target: { value: "What is this contact hiring for?" } });
      fireEvent.keyDown(box, { key: "Enter" });
      await waitFor(() => { expect(post).toHaveBeenCalledTimes(3); });
      expect(sentBody(post, 2)).toMatchObject({ question: "What is this contact hiring for?", onScreen: { type: "contact", id: "cont_4q" } });
    } finally { window.location.hash = ""; }
  });

  it("asks what was said into the mic, and a spoken find searches (1.213.0)", async () => {
    serve([]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(answer("a1", "Who interviews today?", "queued")));
    vi.mocked(owlFind).mockResolvedValue({ groups: [], searched: ["Candidates"] });
    renderWithClient(<Bola permissions={ALLOWED} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const mic = await screen.findByRole("button", { name: "Speak your question to Bola" });
    await screen.findByText("Ready · drop a record or ask"); // the AI is known to be on
    said = "Who interviews today?";
    fireEvent.click(mic);
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect((sentBody(post) as { question: string }).question).toBe("Who interviews today?");
    said = "Find Dana Lim.";
    fireEvent.click(mic);
    await screen.findByText(/Nothing found for “Dana Lim”/);
    expect(vi.mocked(owlFind).mock.calls[0]?.[1]).toBe("Dana Lim");
  });

  it("has no ball for those who may not use the AI assistant, and no mic without dictation", async () => {
    serve([]);
    renderWithClient(<Bola permissions={[]} />);
    expect(screen.queryByRole("button", { name: "Bola" })).toBeNull();
    cleanup();
    renderWithClient(<Bola permissions={["assistant:use"]} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    await screen.findByRole("dialog");
    expect(screen.queryByRole("button", { name: /^Speak/ })).toBeNull();
  });

  // Review of 1.213.0: a phone's own double-click after a double tap, a held key, Enter twice, and the order of finds.
  it("opens once on a double tap even when the phone adds its own double-click, and a held Enter does not flicker it", async () => {
    serve([]);
    renderWithClient(<Bola permissions={ALLOWED} />);
    const ball = screen.getByRole("button", { name: "Bola" });
    fireEvent.pointerUp(ball, { pointerType: "touch", timeStamp: 1000 });
    fireEvent.pointerUp(ball, { pointerType: "touch", timeStamp: 1200 });
    fireEvent.doubleClick(ball, { timeStamp: 1250 });
    expect(await screen.findByRole("dialog"), "still open").toBeTruthy();
    fireEvent.keyDown(ball, { key: "Enter", repeat: true });
    expect(screen.queryByRole("dialog"), "a repeat of a held key is not a press").not.toBeNull();
  });

  it("sends a question once when Enter is pressed again while it is sending", async () => {
    serve([]);
    let done: (v: unknown) => void = () => undefined;
    const post = vi.spyOn(api, "POST").mockReturnValue(new Promise((r) => { done = r; }));
    renderWithClient(<Bola permissions={ALLOWED} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const box = await screen.findByLabelText<HTMLTextAreaElement>("Ask Bola");
    await screen.findByText("Ready · drop a record or ask"); // the AI is known to be on
    fireEvent.change(box, { target: { value: "Who to call?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    fireEvent.change(box, { target: { value: "Who to call?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await new Promise((r) => setTimeout(r, 30)); // a second ask would reach the API by now
    expect(post).toHaveBeenCalledTimes(1);
    done(ok(answer("a1", "Who to call?", "queued")));
  });

  it("shows finds and questions in the order they were asked", async () => {
    serve([answer("a1", "Good morning", "done", "Morning!")]);
    vi.mocked(owlFind).mockResolvedValue({ groups: [], searched: ["Candidates"] });
    vi.spyOn(api, "POST").mockResolvedValue(ok({ ...answer("a2", "Who to call?", "queued"), createdAt: "2099-01-01T00:00:00Z" }));
    renderWithClient(<Bola permissions={ALLOWED} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const chat = await screen.findByRole("dialog");
    await within(chat).findByText("Morning!");
    const box = within(chat).getByLabelText<HTMLTextAreaElement>("Ask Bola");
    fireEvent.change(box, { target: { value: "/find Dana" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await within(chat).findByText(/Nothing found for “Dana”/);
    fireEvent.change(box, { target: { value: "Who to call?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await within(chat).findByText("Who to call?");
    const asked = [...chat.querySelectorAll(".bola-msg.you")].map((n) => n.textContent);
    expect(asked).toEqual(["Good morning", "/find Dana", "Who to call?"]);
  });

  it("names the candidates Bola's answer calls Candidate 1, Candidate 2… (1.215.0)", async () => {
    serve([{ ...answer("ask_1", "Where is Dana at?", "done", "Candidate 1 is at Interview. Chase Candidate 2."),
      people: [{ label: "Candidate 1", candidateId: "can_1", name: "Dana Lim" }, { label: "Candidate 2", candidateId: "can_2", name: null }] }]);
    renderWithClient(<Bola permissions={ALLOWED} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    expect(await screen.findByText("Dana Lim is at Interview. Chase a candidate.")).toBeTruthy();
    expect(screen.queryByText(/Candidate 1/)).toBeNull();
  });

  it("folds down to a bar at the bottom and opens up again; an answer that comes in shows as New answer (1.214.0)", async () => {
    const items = [answer("a1", "Who to call?", "queued")];
    serve(items);
    renderWithClient(<Bola permissions={ALLOWED} />);
    const ball = screen.getByRole("button", { name: "Bola" });
    fireEvent.doubleClick(ball);
    const chat = await screen.findByRole("dialog");
    const box = within(chat).getByLabelText<HTMLTextAreaElement>("Ask Bola");
    expect(box.getAttribute("placeholder"), "an empty box, no placeholder text").toBeNull();
    fireEvent.click(within(chat).getByRole("button", { name: "Minimise" }));
    expect(chat.className).toContain("min");
    expect(box.closest("form")?.hidden, "only the bar is left").toBe(true);
    await waitFor(() => { expect(document.activeElement, "focus stays in the bar").toBe(within(chat).getByRole("button", { name: "Open the chat" })); });
    items[0] = answer("a1", "Who to call?", "done", "Dana first.");
    expect(await within(chat).findByText("New answer", {}, { timeout: 4000 })).toBeTruthy();
    fireEvent.click(within(chat).getByRole("button", { name: "Open the chat" }));
    expect(chat.className).not.toContain("min");
    expect(within(chat).queryByText("New answer"), "seen once opened").toBeNull();
    await waitFor(() => { expect(document.activeElement).toBe(box); });
    fireEvent.click(within(chat).getByRole("button", { name: "Minimise" }));
    fireEvent.doubleClick(ball);
    expect(screen.getByRole("dialog").className, "the ball opens a folded chat, not closes it").not.toContain("min");
  });

  it("looks as the person chose for themselves on every ball of the page, and forgets it with them (1.279.0)", async () => {
    const shown = () => document.documentElement.dataset.bolaLook;
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me/preferences" ? { bolaLook: "pearl" } : path === "/v1/assistant" ? { enabled: true, usedPercent: 0 } : { items: [] }))) as never);
    renderWithClient(<Bola permissions={ALLOWED} />);
    expect(shown(), "not another look first").toBeUndefined();
    await waitFor(() => { expect(shown()).toBe("pearl"); });
    cleanup();
    expect(shown(), "the next one to sign in here has their own").toBeUndefined();
    serve([]); // their settings cannot be read
    renderWithClient(<Bola permissions={ALLOWED} />);
    await waitFor(() => { expect(shown(), "then as it is for everyone at first").toBe("silk"); });
  });

  it("is as large as the person chose for themselves, and forgets it with them (1.282.0)", async () => {
    const across = () => document.documentElement.style.getPropertyValue("--bola-size");
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me/preferences" ? { bolaSize: 52 } : path === "/v1/assistant" ? { enabled: true, usedPercent: 0 } : { items: [] }))) as never);
    renderWithClient(<Bola permissions={ALLOWED} />);
    await waitFor(() => { expect(across()).toBe("52px"); });
    cleanup();
    expect(across(), "the next one to sign in here has their own").toBe(`${String(START_SIZE)}px`);
  });
});
