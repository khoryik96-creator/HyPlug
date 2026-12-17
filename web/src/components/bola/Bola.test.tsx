import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient, sentBody } from "../../test-utils";
import { owlFind } from "../owl/owlAsks";
import { Bola } from "./Bola";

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
  ({ id, subjectType: "chat", subjectId: "me", kind: "question", question, status, answer: text, error: status === "failed" ? "The AI is busy." : null, createdAt: at });

function serve(items: unknown[], enabled = true) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled, usedPercent: 10 }));
    if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items }));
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
    fireEvent.change(box, { target: { value: "/find Dana" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect((await within(chat).findByRole("link", { name: "Dana Lim" })).getAttribute("href")).toBe("http://localhost/#/candidates/cand_1");
    expect(vi.mocked(owlFind).mock.calls[0]?.[1]).toBe("Dana");
    expect(post).not.toHaveBeenCalled();
  });

  it("asks what was said into the mic, and a spoken find searches (1.213.0)", async () => {
    serve([]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(answer("a1", "Who interviews today?", "queued")));
    vi.mocked(owlFind).mockResolvedValue({ groups: [], searched: ["Candidates"] });
    renderWithClient(<Bola permissions={ALLOWED} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const mic = await screen.findByRole("button", { name: "Speak your question to Bola" });
    await screen.findByPlaceholderText("Ask Bola, or /find a name");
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
});
