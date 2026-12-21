import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok, renderWithClient, sentBody } from "../../test-utils";
import { Bola } from "./Bola";
import { LEARN_NOTE } from "./BolaFeedback";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const at = "2026-12-21T03:30:00Z";
type Feedback = { rating: "up" | "down"; correction: string | null };
const answer = (feedback?: Feedback) => ({ id: "ask_1", subjectType: "chat", subjectId: "me", kind: "question", question: "What is Dana Lim's notice period?", status: "done",
  answer: "Her notice period is not recorded.", error: null, people: [], actions: [], createdAt: at, ...(feedback ? { feedback } : {}) });

let items: unknown[] = [];

beforeEach(() => {
  items = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled: true, usedPercent: 10 }));
    if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items: [...items] }));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function openChat() {
  renderWithClient(<Bola permissions={["assistant:use"]} />);
  fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
  const chat = await screen.findByRole("dialog", { name: "Bola" });
  await within(chat).findByText("Her notice period is not recorded.");
  return chat;
}

describe("Bola learns from thumbs and corrections", () => {
  it("a thumbs down is saved at once and asks for an optional correction, then shows what HyPlug kept", async () => {
    items = [answer()];
    const put = vi.spyOn(api, "PUT").mockImplementation(((_p: string, init: { body: { rating: string; correction?: string } }) =>
      Promise.resolve(ok({ rating: init.body.rating, correction: init.body.correction ? "No, a candidate's notice period is in the CV under Availability." : null }))) as never);
    const chat = await openChat();
    fireEvent.click(within(chat).getByRole("button", { name: "Not helpful" }));
    await waitFor(() => { expect(put).toHaveBeenCalledTimes(1); });
    expect(put).toHaveBeenCalledWith("/v1/assistant/answers/{answerId}/feedback", { params: { path: { answerId: "ask_1" } }, body: { rating: "down" } });
    const box = await within(chat).findByRole("textbox", { name: /What should Bola have said/ });
    expect(within(chat).getByText(LEARN_NOTE)).toBeTruthy();
    expect(box.getAttribute("maxLength")).toBe("300");
    fireEvent.change(box, { target: { value: "No, Dana's notice period is in her CV under Availability." } });
    fireEvent.click(within(chat).getByRole("button", { name: "Save correction" }));
    expect(await within(chat).findByText("Bola will remember: “No, a candidate's notice period is in the CV under Availability.”")).toBeTruthy();
    expect(sentBody(put, 1)).toEqual({ rating: "down", correction: "No, Dana's notice period is in her CV under Availability." });
    expect(within(chat).getByRole("button", { name: "Not helpful" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(chat).queryByRole("textbox", { name: /What should Bola have said/ })).toBeNull();
  });

  it("a thumbs up asks nothing more, and pressing it again takes it back", async () => {
    items = [answer()];
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ rating: "up", correction: null }));
    const del = vi.spyOn(api, "DELETE").mockResolvedValue({ response: new Response(null, { status: 204 }) });
    const chat = await openChat();
    const up = within(chat).getByRole("button", { name: "Good answer" });
    fireEvent.click(up);
    await waitFor(() => { expect(up.getAttribute("aria-pressed")).toBe("true"); });
    expect(sentBody(put)).toEqual({ rating: "up" });
    expect(within(chat).queryByRole("textbox")).toBeTruthy(); // the question box only
    expect(within(chat).queryByRole("textbox", { name: /What should Bola have said/ })).toBeNull();
    fireEvent.click(up);
    await waitFor(() => { expect(up.getAttribute("aria-pressed")).toBe("false"); });
    expect(del).toHaveBeenCalledWith("/v1/assistant/answers/{answerId}/feedback", { params: { path: { answerId: "ask_1" } } });
  });

  it("shows the thumbs kept on another device, with its correction to edit", async () => {
    items = [answer({ rating: "down", correction: "Say it shorter." })];
    const chat = await openChat();
    expect(within(chat).getByRole("button", { name: "Not helpful" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(chat).getByText("Bola will remember: “Say it shorter.”")).toBeTruthy();
    fireEvent.click(within(chat).getByRole("button", { name: "Edit correction" }));
    expect(within(chat).getByRole<HTMLTextAreaElement>("textbox", { name: /What should Bola have said/ }).value).toBe("Say it shorter.");
  });

  it("offers no thumbs on an answer still being written or one that failed", async () => {
    items = [{ ...answer(), id: "ask_2", status: "queued", answer: null }, { ...answer(), status: "failed", answer: null, error: "The AI is down." }];
    renderWithClient(<Bola permissions={["assistant:use"]} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    await within(chat).findByText("No answer: The AI is down.");
    expect(within(chat).queryByRole("button", { name: "Not helpful" })).toBeNull();
  });
});
