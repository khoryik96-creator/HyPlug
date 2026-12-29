// Owl (1.162.0, companion 1.18.0), brought over from Kano: the recruiter's own
// chat with the AI in the LinkedIn companion's side panel. The companion holds
// no HyPlug sign-in, so this page answers for it with its own:
// - owlChat: whether the AI is set up, and the chat (the person's own, newest first);
// - owlAsk: a question (with the page in front when Read page is on), answered
//   in the background by the agency's AI as the assistant's other answers are;
// - owlFind: /find, HyPlug's own search box (searchSources.ts: candidates,
//   jobs, companies and contacts, names alike for typos), no AI: only the
//   kinds the person may read, a few each, with links into this HyPlug;
// - owlListen: a question asked aloud (1.177.0), read into words by HyPlug's
//   speech reader (Whisper) as dictation is, in the language last chosen;
// - owlRate: a thumbs up or down on an answer, with an optional correction, or
//   taken back (Bola learns, 1.244.0), as under Bola's answers.
// A client's rate or benefits asked for (1.299.0) come as a card in Bola's chat,
// which reads them as the recruiter; the companion gets them as points.
import type { QueryClient } from "@tanstack/react-query";

import { api, ApiError, type Schemas, unwrap } from "../../api/client";
import { offerWords } from "../bola/bolaOffers";
import { withNames } from "../bola/bolaNames";
import { showsClient } from "../bola/clientCards";
import { clientPoints } from "../bola/clientSaid";
import { readText, savedLanguage, uploadPiece } from "../dictation/useDictation";
import { BOXES } from "../searchSources";
import { link } from "../whatsapp/whatsappImports";
import { asksHowTo } from "../../help/howToAsks";

export type OwlMessage = { id: string; question: string; status: Schemas["AssistantAnswerStatus"]; answer: string | null; error: string | null; at: string;
  /** 1.244.0: the recruiter's thumbs on it, as kept (left out: none). */
  feedback?: Schemas["AssistantFeedback"] };
export type OwlFound = { label: string; hits: { name: string; detail: string; url: string; alike: boolean }[] };

const NOT_ALLOWED = "Your role cannot use the AI assistant in HyPlug.";
const why = (e: unknown, fallback: string) => ({ error: e instanceof ApiError && e.code === "FORBIDDEN" ? NOT_ALLOWED : e instanceof Error ? e.message : fallback });

type Answer = Schemas["AssistantAnswer"];
/** Bola's offers (1.232.0) as points after the answer: the companion shows no cards, so it says where to press them. */
const offers = (a: Answer) => {
  const all = a.actions.filter((x) => !showsClient(x));
  return all.length === 0 ? "" : `\n\nPress in HyPlug's Bola chat to:\n${all.map((x) => `- ${offerWords(x, a.people)}`).join("\n")}`;
};

/** So many answers about a client, the newest ones, say what is saved now; those before them say to ask again. */
const CLIENTS_READ = 5;
/** What is saved of the clients an answer is about (1.299.0). */
const clients = async (client: QueryClient, a: Answer, nth: number) =>
  a.status !== "done" || !a.actions.some(showsClient) ? "" : nth < CLIENTS_READ ? clientPoints(client, a.actions) : "\n\nAsk again to see what is saved now.";

const message = async (client: QueryClient, a: Answer, nth = 0): Promise<OwlMessage> =>
  ({ id: a.id, question: a.question ?? "", status: a.status, answer: a.answer === null ? null : withNames(a.answer, a.people) + await clients(client, a, nth) + offers(a), error: a.error, at: a.createdAt,
    ...(a.feedback ? { feedback: a.feedback } : {}) });

/** The chat as it is now, and whether the AI is on. */
export async function owlChat(client: QueryClient): Promise<object> {
  try {
    const status = unwrap(await api.GET("/v1/assistant"));
    const { items } = unwrap(await api.GET("/v1/assistant/answers", { params: { query: { subjectType: "chat", subjectId: "me" } } }));
    const ofClients = items.filter((a) => a.actions.some(showsClient));
    return { enabled: status.enabled, usedPercent: status.usedPercent, messages: await Promise.all(items.map((a) => message(client, a, ofClients.indexOf(a)))) };
  } catch (e) { return why(e, "HyPlug could not read the chat."); }
}

/** One question, with the page when Read page sent it. */
export async function owlAsk(client: QueryClient, ask: { question: string; page?: Schemas["AssistantPage"] }): Promise<object> {
  try {
    const page = ask.page && ask.page.text.trim() ? {
      url: ask.page.url.slice(0, 2000), text: ask.page.text.slice(0, 20000),
      ...(ask.page.title ? { title: ask.page.title.slice(0, 300) } : {}), ...(ask.page.person ? { person: ask.page.person.slice(0, 200) } : {}),
    } : undefined;
    const howTo = asksHowTo(ask.question) ? (await import("../../help/howTo")).howToFor(ask.question) : undefined; // 1.242.0: with or without a page
    const asked = unwrap(await api.POST("/v1/assistant/answers", { body: {
      subjectType: "chat", subjectId: "me", kind: "question", question: ask.question.slice(0, 1000), ...(page ? { page } : {}), ...(howTo ? { howTo } : {}),
    } }));
    return { message: await message(client, asked) };
  } catch (e) { return why(e, "HyPlug could not ask the AI."); }
}

/**
 * A thumbs up or down on one's own answer (with a correction), or none: taken
 * back (1.244.0). person: the profile in front, sent with a correction so
 * HyPlug takes the name out (never kept).
 */
export async function owlRate(ask: { answerId: string; rating: "up" | "down" | "none"; correction?: string; person?: string }): Promise<object> {
  try {
    const path = { answerId: ask.answerId };
    if (ask.rating === "none") {
      unwrap(await api.DELETE("/v1/assistant/answers/{answerId}/feedback", { params: { path } }));
      return { feedback: null };
    }
    const correction = ask.correction?.trim().slice(0, 300);
    const pagePerson = correction ? ask.person?.trim().slice(0, 200) : undefined;
    const feedback = unwrap(await api.PUT("/v1/assistant/answers/{answerId}/feedback", {
      params: { path }, body: { rating: ask.rating, ...(correction ? { correction } : {}), ...(pagePerson ? { pagePerson } : {}) },
    }));
    return { feedback };
  } catch (e) { return why(e, "HyPlug could not keep that."); }
}

/** /find: HyPlug's own search, the kinds this person may read, a few each. */
export async function owlFind(client: QueryClient, q: string): Promise<object> {
  try {
    const me = await client.query({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), staleTime: 60_000 });
    const boxes = BOXES.filter((b) => me.permissions.includes(b.permission)).map((b) => b.box);
    const found: OwlFound[] = await Promise.all(boxes.map(async (box) => {
      const res = await box.find(q);
      const hits = res.blocks.flatMap((b) => [...b.hits.map((h) => ({ h, alike: false })), ...(b.hits.length === 0 ? b.similar.map((h) => ({ h, alike: true })) : [])]);
      return { label: box.label,
        hits: hits.slice(0, 5).map(({ h, alike }) => ({ name: h.name, detail: h.detail, url: link(h.href), alike })) };
    }));
    return { groups: found.filter((g) => g.hits.length > 0), searched: boxes.map((b) => b.label) };
  } catch (e) { return why(e, "HyPlug could not search."); }
}

const MAX_AUDIO = 10 * 1024 * 1024; // as a dictation takes
const LISTEN_MS = 120_000;

/** A question asked aloud: its words, read by the speech reader (or why not). */
export async function owlListen(ask: { audio: { type: string; data: string } }, read = { upload: uploadPiece, text: readText }): Promise<object> {
  try {
    let bytes: Uint8Array<ArrayBuffer>;
    try { bytes = Uint8Array.from(atob(ask.audio.data), (c) => c.charCodeAt(0)); } catch { return { error: "The recording could not be read." }; }
    if (bytes.length === 0) return { error: "Nothing was recorded." };
    if (bytes.length > MAX_AUDIO) return { error: "The recording is over 10 MB: ask in shorter parts." };
    const blob = new Blob([bytes], { type: ask.audio.type || "audio/webm" });
    const started = await read.upload(blob, savedLanguage(), () => false, LISTEN_MS);
    const words = await read.text(started.id, () => false, LISTEN_MS);
    return { text: (words ?? "").trim() };
  } catch (e) {
    return { error: e instanceof ApiError && e.code === "FORBIDDEN" ? "Your role cannot dictate in HyPlug." : e instanceof Error ? e.message : "HyPlug could not read the recording." };
  }
}
