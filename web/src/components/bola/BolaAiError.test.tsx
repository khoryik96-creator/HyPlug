// 1.253.10: an answer Bola could not give because the company's AI key was
// refused says so plainly, with a link to where it is fixed.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { Bola } from "./Bola";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const REFUSED = "your company's AI key was refused (an owner or admin can fix it in Settings > AI provider)";
const failed = { id: "ask_1", subjectType: "chat", subjectId: "me", kind: "question", question: "Who is furthest along?", status: "failed",
  answer: null, error: REFUSED, people: [], actions: [], createdAt: "2026-12-22T03:30:00Z" };

beforeEach(() => {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled: true, usedPercent: 10 }));
    if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items: [failed] }));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Bola's answer when the company's AI key was refused", () => {
  it("says so in plain words and links Settings > AI provider", async () => {
    renderWithClient(<Bola permissions={["assistant:use"]} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    const said = await within(chat).findByText(/No answer:/);
    expect(said.textContent).toBe(`No answer: ${REFUSED}`);
    expect(within(said).getByRole("link", { name: "Settings > AI provider" }).getAttribute("href")).toBe("#/ai-provider");
  });
});
