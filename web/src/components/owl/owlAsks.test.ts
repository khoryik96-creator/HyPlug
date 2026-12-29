import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { answerOwl } from "../../companion";
import { howToFor } from "../../help/howTo";
import { failure, ok, sentBody } from "../../test-utils";
import { answered, benefits, clientele, NO_TERMS, shows, terms } from "../bola/clientFixtures";
import { owlAsk, owlChat, owlFind, owlListen, owlRate } from "./owlAsks";

afterEach(() => { vi.restoreAllMocks(); });

const answer = (over = {}) => ({ id: "ask_1", subjectType: "chat", subjectId: "usr_1", kind: "question", question: "What does he do?",
  status: "queued", answer: null, error: null, model: null, people: [], actions: [], createdAt: "2026-12-10T08:00:00Z", answeredAt: null, ...over });

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

describe("Owl, answered for the companion's side panel (1.162.0)", () => {
  it("asks the AI as a chat question, with the page when Read page sent one", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(answer()));
    const out = await owlAsk(client(), { question: "What does he do?", page: { url: "https://www.linkedin.com/in/ravi/", title: "Ravi | LinkedIn", text: "Head of Finance", person: "Ravi Kumar" } });
    expect(post.mock.calls[0]?.[0]).toBe("/v1/assistant/answers");
    expect(sentBody(post)).toEqual({ subjectType: "chat", subjectId: "me", kind: "question", question: "What does he do?",
      page: { url: "https://www.linkedin.com/in/ravi/", title: "Ravi | LinkedIn", text: "Head of Finance", person: "Ravi Kumar" } });
    expect(out).toEqual({ message: { id: "ask_1", question: "What does he do?", status: "queued", answer: null, error: null, at: "2026-12-10T08:00:00Z" } });
    await owlAsk(client(), { question: "And generally?", page: { url: "https://x.example", text: "   " } });
    expect((sentBody(post, 1) as { page?: unknown }).page, "an empty page is no page").toBeUndefined();
  });

  it("asks with HyPlug's Help when the question asks how to use it, with or without a page (1.242.0)", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(answer()));
    await owlAsk(client(), { question: "How do I add a candidate from LinkedIn?", page: { url: "https://www.linkedin.com/in/dana/", text: "Finance Manager" } });
    expect(sentBody(post)).toMatchObject({ page: { text: "Finance Manager" }, howTo: howToFor("How do I add a candidate from LinkedIn?") });
    expect((sentBody(post) as { howTo?: unknown[] }).howTo?.length).toBeGreaterThan(0);
    await owlAsk(client(), { question: "Can I export my candidates?" });
    expect(sentBody(post, 1)).toMatchObject({ howTo: [{ id: "exports" }] });
    await owlAsk(client(), { question: "What does he do?", page: { url: "https://www.linkedin.com/in/dana/", text: "Finance Manager" } });
    expect(sentBody(post, 2)).not.toHaveProperty("howTo");
  });

  it("reads the chat and whether the AI is on; says a role without the assistant cannot use it", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/assistant"
      ? { enabled: true, usedTokens: 1, monthlyTokens: 10, usedPercent: 10 }
      : { items: [answer({ status: "done", answer: "Heads finance." })] }))) as never);
    expect(await owlChat(client())).toEqual({ enabled: true, usedPercent: 10, messages: [expect.objectContaining({ answer: "Heads finance.", status: "done" })] });
    vi.spyOn(api, "POST").mockResolvedValue(failure("FORBIDDEN", "no", undefined, 403));
    expect(await owlAsk(client(), { question: "Hi" })).toEqual({ error: "Your role cannot use the AI assistant in HyPlug." });
  });

  it("shows candidates by name where Bola's answer called them Candidate 1, Candidate 2… (1.215.0)", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/assistant"
      ? { enabled: true, usedTokens: 1, monthlyTokens: 10, usedPercent: 10 }
      : { items: [answer({ status: "done", answer: "Candidate 1 is at Interview; Candidate 2 withdrew.",
          people: [{ label: "Candidate 1", candidateId: "can_1", name: "Dana Lim" }, { label: "Candidate 2", candidateId: "can_2", name: null }] })] }))) as never);
    expect(await owlChat(client())).toMatchObject({ messages: [{ answer: "Dana Lim is at Interview; a candidate withdrew." }] });
  });

  it("lists Bola's offers after the answer, to press in HyPlug's Bola chat: the companion shows no cards (1.232.0)", async () => {
    const people = [{ label: "Candidate 1", candidateId: "can_1", name: "Dana Lim" }];
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/assistant"
      ? { enabled: true, usedTokens: 1, monthlyTokens: 10, usedPercent: 10 }
      : { items: [answer({ status: "done", answer: "I can note that for Candidate 1.", people, actions: [
          { kind: "note", label: "Candidate 1", candidateId: "can_1", text: "Candidate 1 prefers calls after 6pm." },
          { kind: "move", label: "Candidate 1", candidateId: "can_1", text: "", stage: "Interview", job: "Finance Manager" }] })] }))) as never);
    expect(await owlChat(client())).toMatchObject({ messages: [{ answer: "I can note that for Dana Lim.\n\nPress in HyPlug's Bola chat to:\n"
      + "- Add a note to Dana Lim: Dana Lim prefers calls after 6pm.\n- Move Dana Lim to Interview on Finance Manager" }] });
  });

  it("gives a client's rate or benefits as points under the answer, no card and nothing to press (1.299.0)", async () => {
    const note = { kind: "note" as const, label: "", candidateId: "can_1", text: "Asked for the rate." };
    const chat = (items: unknown[]) => clientele({ comp_1: { terms: terms(), benefits: benefits() }, comp_2: { terms: NO_TERMS } },
      { "/v1/assistant": () => ok({ enabled: true, usedPercent: 10 }), "/v1/assistant/answers": () => ok({ items }) });
    const said = async () => (await owlChat(client()) as { messages: { answer: string | null }[] }).messages.map((m) => m.answer);
    const rate = answered("rate?", "Here are the terms of business saved for Northwind:", [shows("client_terms", "comp_1", "Northwind")]);
    chat([
      rate, answered("both?", "Two points.", [shows("client_benefits", "comp_1", "Northwind", ["dental_optical"]), note], { model: "m" }),
      answered("b?", "No terms of business are saved for Bluewater yet.", [shows("client_terms", "comp_2", "Bluewater")]), { ...rate, status: "queued", answer: "Dana Lim" }, { ...rate, status: "failed", answer: null },
    ]);
    const points = "\n\n- Fee: 20%\n- Guarantee: 3 months\n- Payment terms: 30 days";
    expect(await said()).toEqual([
      `Here are the terms of business saved for Northwind:${points}`,
      "Two points.\n\n- Dental & optical: RM 600 a year\n\nPress in HyPlug's Bola chat to:\n- Add a note to a candidate: Asked for the rate.",
      "No terms of business are saved for Bluewater yet.", "Dana Lim", null,
    ]);
    chat(Array.from({ length: 7 }, () => ({ ...rate })));
    expect((await said()).map((a) => a?.slice(rate.answer?.length)), "the five newest").toEqual([...Array.from({ length: 5 }, () => points), ...Array.from({ length: 2 }, () => "\n\nAsk again to see what is saved now.")]);
    vi.spyOn(api, "POST").mockResolvedValue(ok(rate));
    expect(await owlAsk(client(), { question: "rate?" })).toMatchObject({ message: { status: "done", answer: `Here are the terms of business saved for Northwind:${points}` } });
  });

  it("/find searches only what the person may read, with links into this HyPlug", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me"
      ? { permissions: ["contacts:read"] }
      : { items: [{ id: "ct_1", fullName: "Ravi Kumar", title: "HR Director", companyName: "Maju", email: "ravi@maju.example" }], nextCursor: null }))) as never);
    const out = await owlFind(new QueryClient(), "ravi") as { groups: { label: string; hits: { name: string; url: string }[] }[]; searched: string[] };
    expect(out.searched).toEqual(["Contacts"]);
    expect(out.groups.map((g) => g.label)).toEqual(["Contacts"]);
    expect(out.groups[0]?.hits[0]).toMatchObject({ name: "Ravi Kumar", url: `${window.location.origin}/#/contacts/ct_1` });
  });

  it("answers only Owl's own asks, well formed", async () => {
    const answered: unknown[] = [];
    const stop = answerOwl((ask) => { answered.push(ask); return Promise.resolve({ ok: true }); });
    const post = (ask: unknown) => { window.dispatchEvent(new MessageEvent("message", { source: window, origin: window.location.origin,
      data: { source: "hiringplug-companion", type: "ask", id: "1", ask } })); };
    post({ step: "owlChat" });
    post({ step: "owlFind", q: "ravi" });
    post({ step: "owlAsk", question: "Hi", page: { url: "https://x.example", text: "t" } });
    post({ step: "owlAsk", question: 5 });
    post({ step: "owlAsk", question: "Hi", page: { url: 1 } });
    post({ step: "owlListen", audio: { type: "audio/webm", data: "AAAA" } });
    post({ step: "owlListen", audio: { type: "audio/webm" } });
    post({ step: "owlRate", answerId: "ask_01jbz6w0m0k8q9x2r3s4t5v6w7", rating: "down", correction: "Say it shorter" });
    post({ step: "owlRate", answerId: "ask_01jbz6w0m0k8q9x2r3s4t5v6w7", rating: "sideways" });
    post({ step: "owlRate", answerId: "ask_01jbz6w0m0k8q9x2r3s4t5v6w7", rating: "up", person: 5 });
    post({ step: "owlRate", answerId: "../../v1/team", rating: "up" });
    post({ step: "importReady" });
    await new Promise((r) => { setTimeout(r, 0); });
    stop();
    expect(answered.map((a) => (a as { step: string }).step)).toEqual(["owlChat", "owlFind", "owlAsk", "owlListen", "owlRate"]);
  });

  it("reads a question asked aloud into words with the speech reader (1.177.0)", async () => {
    const upload = vi.fn().mockResolvedValue({ id: "dic_1" });
    const text = vi.fn().mockResolvedValue("  Who is Ravi Kumar?  ");
    expect(await owlListen({ audio: { type: "audio/webm", data: btoa("webm bytes") } }, { upload, text })).toEqual({ text: "Who is Ravi Kumar?" });
    const sent = upload.mock.calls[0]?.[0] as Blob;
    expect([sent.type, await sent.text()]).toEqual(["audio/webm", "webm bytes"]);
    expect(await owlListen({ audio: { type: "audio/webm", data: "" } }, { upload, text })).toEqual({ error: "Nothing was recorded." });
    expect(await owlListen({ audio: { type: "audio/webm", data: "%%%" } }, { upload, text })).toEqual({ error: "The recording could not be read." });
    const refused = vi.fn().mockRejectedValue(new Error("The speech reader is not answering (is the AI worker running?): type it for now."));
    expect(JSON.stringify(await owlListen({ audio: { type: "audio/webm", data: btoa("x") } }, { upload: refused, text }))).toMatch(/"error":"The speech reader/);
  });

  it("keeps a thumbs up or down with its correction, or takes it back (Bola learns, 1.244.0)", async () => {
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ rating: "down", correction: "Say it shorter." }));
    const del = vi.spyOn(api, "DELETE").mockResolvedValue({ response: new Response(null, { status: 204 }) });
    expect(await owlRate({ answerId: "ask_1", rating: "down", correction: "  Say it shorter.  " })).toEqual({ feedback: { rating: "down", correction: "Say it shorter." } });
    expect(put).toHaveBeenCalledWith("/v1/assistant/answers/{answerId}/feedback", { params: { path: { answerId: "ask_1" } }, body: { rating: "down", correction: "Say it shorter." } });
    await owlRate({ answerId: "ask_1", rating: "up", correction: "   ", person: "Ravi Kumar" });
    expect(sentBody(put, 1)).toEqual({ rating: "up" });
    await owlRate({ answerId: "ask_1", rating: "down", correction: "Ravi prefers mornings", person: " Ravi Kumar " });
    expect(sentBody(put, 2)).toEqual({ rating: "down", correction: "Ravi prefers mornings", pagePerson: "Ravi Kumar" });
    expect(await owlRate({ answerId: "ask_1", rating: "none" })).toEqual({ feedback: null });
    expect(del).toHaveBeenCalledWith("/v1/assistant/answers/{answerId}/feedback", { params: { path: { answerId: "ask_1" } } });
    vi.spyOn(api, "PUT").mockResolvedValue(failure("NOT_FOUND", "Not found.", undefined, 404));
    expect(await owlRate({ answerId: "ask_1", rating: "up" })).toEqual({ error: "Not found." });
  });

  it("says the thumbs kept on each answer in the chat", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/assistant"
      ? { enabled: true, usedTokens: 1, monthlyTokens: 10, usedPercent: 10 }
      : { items: [answer({ status: "done", answer: "Heads finance.", feedback: { rating: "up", correction: null } })] }))) as never);
    const out = await owlChat(client()) as { messages: { feedback?: unknown }[] };
    expect(out.messages[0]?.feedback).toEqual({ rating: "up", correction: null });
  });
});
