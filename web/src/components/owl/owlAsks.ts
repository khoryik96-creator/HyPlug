// Owl (1.162.0, companion 1.18.0), brought over from Kano: the recruiter's own
// chat with the AI in the LinkedIn companion's side panel. The companion holds
// no HyPlug sign-in, so this page answers for it with its own:
// - owlChat: whether the AI is set up, and the chat (the person's own, newest first);
// - owlAsk: a question (with the page in front when Read page is on), answered
//   in the background by the agency's AI as the assistant's other answers are;
// - owlFind: /find, HyPlug's own search box (searchSources.ts: candidates,
//   jobs, companies and contacts, names alike for typos), no AI: only the
//   kinds the person may read, a few each, with links into this HyPlug.
import type { QueryClient } from "@tanstack/react-query";

import { api, ApiError, type Schemas, unwrap } from "../../api/client";
import { BOXES } from "../searchSources";
import { link } from "../whatsapp/whatsappImports";

export type OwlMessage = { id: string; question: string; status: Schemas["AssistantAnswerStatus"]; answer: string | null; error: string | null; at: string };
export type OwlFound = { label: string; hits: { name: string; detail: string; url: string; alike: boolean }[]; more: string };

const NOT_ALLOWED = "Your role cannot use the AI assistant in HyPlug.";
const why = (e: unknown, fallback: string) => ({ error: e instanceof ApiError && e.code === "FORBIDDEN" ? NOT_ALLOWED : e instanceof Error ? e.message : fallback });

const message = (a: Schemas["AssistantAnswer"]): OwlMessage =>
  ({ id: a.id, question: a.question ?? "", status: a.status, answer: a.answer, error: a.error, at: a.createdAt });

/** The chat as it is now, and whether the AI is on. */
export async function owlChat(): Promise<object> {
  try {
    const status = unwrap(await api.GET("/v1/assistant"));
    const list = unwrap(await api.GET("/v1/assistant/answers", { params: { query: { subjectType: "chat", subjectId: "me" } } }));
    return { enabled: status.enabled, usedPercent: status.usedPercent, messages: list.items.map(message) };
  } catch (e) { return why(e, "HyPlug could not read the chat."); }
}

/** One question, with the page when Read page sent it. */
export async function owlAsk(ask: { question: string; page?: Schemas["AssistantPage"] }): Promise<object> {
  try {
    const page = ask.page && ask.page.text.trim() ? {
      url: ask.page.url.slice(0, 2000), text: ask.page.text.slice(0, 20000),
      ...(ask.page.title ? { title: ask.page.title.slice(0, 300) } : {}), ...(ask.page.person ? { person: ask.page.person.slice(0, 200) } : {}),
    } : undefined;
    const asked = unwrap(await api.POST("/v1/assistant/answers", { body: {
      subjectType: "chat", subjectId: "me", kind: "question", question: ask.question.slice(0, 1000), ...(page ? { page } : {}),
    } }));
    return { message: message(asked) };
  } catch (e) { return why(e, "HyPlug could not ask the AI."); }
}

/** /find: HyPlug's own search, the kinds this person may read, a few each. */
export async function owlFind(client: QueryClient, q: string): Promise<object> {
  try {
    const me = await client.query({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), staleTime: 60_000 });
    const boxes = BOXES.filter((b) => me.permissions.includes(b.permission)).map((b) => b.box);
    const found: OwlFound[] = await Promise.all(boxes.map(async (box) => {
      const res = await box.find(q);
      const hits = res.blocks.flatMap((b) => [...b.hits.map((h) => ({ h, alike: false })), ...(b.hits.length === 0 ? b.similar.map((h) => ({ h, alike: true })) : [])]);
      return { label: box.label, more: link(`${box.list}?q=${encodeURIComponent(q)}`),
        hits: hits.slice(0, 5).map(({ h, alike }) => ({ name: h.name, detail: h.detail, url: link(h.href), alike })) };
    }));
    return { groups: found.filter((g) => g.hits.length > 0), searched: boxes.map((b) => b.label) };
  } catch (e) { return why(e, "HyPlug could not search."); }
}
