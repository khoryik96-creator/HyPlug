import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient, sentBody } from "../../test-utils";
import { WHATS_NEW } from "../whatsNew/useWhatsNew";
import { Bola } from "./Bola";
import { asksWhatsNew, whatsNewFor } from "./bolaWhatsNew";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const ALLOWED: Permission[] = ["assistant:use"];
const answer = (question: string) => ({ id: "asa_1", subjectType: "chat", subjectId: "me", kind: "question", question, status: "queued",
  answer: null, error: null, people: [], actions: [], createdAt: "2026-12-20T03:30:00Z" });

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("what's new, asked of Bola (the owner: it could not say what's new on Bola or on the ATS)", () => {
  it("knows a question that asks what is new, and leaves others alone", () => {
    for (const q of ["What's new on Bola?", "whats new on the ATS", "What’s new?", "What is new in HyPlug", "What has changed lately?", "What's the latest on Bola?", "anything new in the app?",
      "Any new features?", "latest updates please", "show me the release notes", "what's new in hyplug this week"]) {
      expect(asksWhatsNew(q), q).toBe(true);
    }
    for (const q of ["Who needs a call today?", "Any new candidates for the Finance Manager job?", "Any updates on Dana Lim?", "Find me a new accountant",
      "What's new with Dana Lim?", "what changed on her application?", "What's new for the Finance Manager job at Northwind Trading Sdn Bhd?"]) {
      expect(asksWhatsNew(q), q).toBe(false);
    }
  });

  it("sends HyPlug's What's new, newest first, as the panel has it, only with such a question", () => {
    const entries = Array.from({ length: 14 }, (_, i) => ({ version: `1.${String(240 - i)}.0`, lines: ["A change.", "x".repeat(320), "A third line."] }));
    const sent = whatsNewFor("What's new on Bola?", entries);
    expect(sent).toHaveLength(12);
    expect(sent?.[0]).toEqual({ version: "1.240.0", lines: ["A change.", "x".repeat(300)] });
    expect(whatsNewFor("Who needs a call today?", entries)).toBeUndefined();
    expect(whatsNewFor("What's new?", [])).toBeUndefined();
  });

  it("asks with it in the chat", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => path === "/v1/assistant" ? Promise.resolve(ok({ enabled: true, usedPercent: 10 }))
      : path === "/v1/assistant/answers" ? Promise.resolve(ok({ items: [] })) : Promise.reject(new Error(`unexpected GET ${path}`))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(answer("What's new on Bola?")));
    renderWithClient(<Bola permissions={ALLOWED} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const chat = await screen.findByRole("dialog");
    await within(chat).findByText("Ready · drop a record or ask");
    const box = within(chat).getByLabelText("Ask Bola");
    fireEvent.change(box, { target: { value: "What's new on Bola?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(WHATS_NEW.length).toBeGreaterThan(0);
    expect(sentBody(post)).toMatchObject({ question: "What's new on Bola?", whatsNew: whatsNewFor("What's new on Bola?") });
    fireEvent.change(box, { target: { value: "Who needs a call today?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(sentBody(post, 1)).not.toHaveProperty("whatsNew");
  });
});
