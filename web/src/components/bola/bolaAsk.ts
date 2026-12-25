import { api, type Schemas, unwrap } from "../../api/client";
import { asksHowTo } from "../../help/howToAsks";
import { whatsNewFor } from "./bolaWhatsNew";

type Context = Pick<Schemas["AssistantQuestion"], "candidateId" | "documentId" | "editingCvId" | "onScreen" | "dropped">;

/**
 * A question to Bola, with what it is about: the record open or dropped, or
 * the CV being edited. "What's new on Bola?" takes HyPlug's What's new along
 * (1.235.0), and "how do I…?" HyPlug's Help (1.242.0).
 */
export async function askBola(question: string, about: Context): Promise<Schemas["AssistantAnswer"]> {
  const whatsNew = whatsNewFor(question);
  const howTo = asksHowTo(question) ? (await import("../../help/howTo")).howToFor(question) : undefined;
  return unwrap(await api.POST("/v1/assistant/answers", {
    body: { subjectType: "chat", subjectId: "me", kind: "question", question, ...about, ...(whatsNew ? { whatsNew } : {}), ...(howTo ? { howTo } : {}) },
  }));
}
