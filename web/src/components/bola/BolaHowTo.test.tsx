import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { howToFor } from "../../help/howTo";
import { HELP_TOPICS } from "../../help/topics";
import { ok, renderWithClient, sentBody } from "../../test-utils";
import { Bola } from "./Bola";
import { BolaFold } from "./BolaFold";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const ALLOWED: Permission[] = ["assistant:use"];
const answer = (question: string) => ({ id: "asa_1", subjectType: "chat", subjectId: "me", kind: "question", question, status: "queued",
  answer: null, error: null, people: [], actions: [], createdAt: "2026-12-20T03:30:00Z" });

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function openChat() {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => path === "/v1/assistant" ? Promise.resolve(ok({ enabled: true, usedPercent: 10 }))
    : path === "/v1/assistant/answers" ? Promise.resolve(ok({ items: [] })) : Promise.reject(new Error(`unexpected GET ${path}`))) as never);
  renderWithClient(<Bola permissions={ALLOWED} />);
  fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
  const chat = await screen.findByRole("dialog");
  await within(chat).findByText("Ready · drop a record or ask");
  return chat;
}

describe("how-to questions, asked of Bola (a recruiter: it could not say what the Bola icon beside the name is)", () => {
  it("asks with HyPlug's Help when the question asks how, and without it otherwise", async () => {
    const post = vi.spyOn(api, "POST").mockImplementation(((_: string, init: { body: { question: string } }) => Promise.resolve(ok(answer(init.body.question)))) as never);
    const chat = await openChat();
    const box = within(chat).getByLabelText("Ask Bola");
    for (const q of ["How do I add my email signature?", "what is the bola icon beside the name?", "Who needs a call today?"]) {
      fireEvent.change(box, { target: { value: q } });
      fireEvent.keyDown(box, { key: "Enter" });
      await waitFor(() => { expect(within(chat).getByLabelText<HTMLTextAreaElement>("Ask Bola").value).toBe(""); });
    }
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(3); });
    expect(sentBody(post, 0)).toMatchObject({ question: "How do I add my email signature?", howTo: howToFor("How do I add my email signature?") });
    const [sent] = (sentBody(post, 1) as { howTo: { id: string; parts: number[] }[] }).howTo;
    expect(sent).toEqual({ id: "bola", parts: [1, 2] }); // only which topic and parts: HyPlug reads their words itself
    expect(HELP_TOPICS.find((t) => t.id === "bola")?.sections[1]?.heading).toBe("The Bola icon beside a name or file");
    expect(sentBody(post, 2)).not.toHaveProperty("howTo");
  });

  it("says in its empty chat that it answers how to do something in HyPlug", async () => {
    const chat = await openChat();
    expect(within(chat).getByText(/or how to do something in HyPlug/).textContent).toContain("Ask me anything about your recruiting, or how to do something in HyPlug");
  });

  it("shows numbered steps on their own lines", () => {
    render(<BolaFold text={"Go to Settings › Your account.\n1. Open Email signature.\n2. Write it.\n3. Save signature."} />);
    const p = screen.getByText(/Open Email signature/).closest("p");
    expect(p?.querySelectorAll("br")).toHaveLength(3);
  });
});
