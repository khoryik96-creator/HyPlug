import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type KeyboardEvent, type SyntheticEvent, useEffect, useRef, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../../api/client";
import { assistantAnswersKey, assistantKey } from "../../api/keys";
import { CloseIcon } from "../ActionIcons";
import { AdText } from "../AdText";
import { DictateButton } from "../dictation/Dictate";
import { ErrorMessage } from "../ErrorMessage";
import { type OwlFound, owlFind } from "../owl/owlAsks";
import type { BolaSide } from "./bolaSide";

type Answer = Schemas["AssistantAnswer"];
type Found = { id: string; q: string; groups: OwlFound[]; searched: string[]; error?: string };

const chatKey = assistantAnswersKey("chat", "me");

/** The chat's answers, oldest first, waiting ones asked again every 2 seconds. */
export function useBolaChat(enabled: boolean) {
  return useQuery({
    queryKey: chatKey, enabled,
    queryFn: async () => unwrap(await api.GET("/v1/assistant/answers", { params: { query: { subjectType: "chat", subjectId: "me" } } })).items,
    refetchInterval: (q) => (q.state.data?.some((a) => a.status === "queued") ? 2000 : false),
  });
}

/**
 * Bola's chat (1.213.0), docked bottom left or bottom right. It is Owl's chat
 * (the LinkedIn companion's), so the same conversation shows in both: a
 * question goes to the agency's AI as Owl's do, and /find searches HyPlug's
 * own records without the AI. The mic asks aloud: HyPlug's Whisper writes the
 * words out and Bola asks them (or runs a spoken /find).
 */
export function BolaChat({ side, permissions, onSide, onClose }: {
  side: BolaSide; permissions: Permission[]; onSide: (side: BolaSide) => void; onClose: () => void;
}) {
  const client = useQueryClient();
  const status = useQuery({ queryKey: assistantKey, queryFn: async () => unwrap(await api.GET("/v1/assistant")) });
  const chat = useBolaChat(true);
  const [text, setText] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const box = useRef<HTMLTextAreaElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const ask = useMutation({
    mutationFn: async (question: string) => unwrap(await api.POST("/v1/assistant/answers", {
      body: { subjectType: "chat", subjectId: "me", kind: "question", question: question.slice(0, 1000) },
    })),
    onSuccess: (a) => { client.setQueryData<Answer[]>(chatKey, (old) => [a, ...(old ?? [])]); },
  });
  const find = useMutation({
    mutationFn: async (q: string) => ({ q, result: await owlFind(client, q) }),
    onSuccess: ({ q, result }) => {
      const got = result as { groups?: OwlFound[]; searched?: string[]; error?: string };
      setFound((f) => [...f, { id: `find-${String(f.length)}`, q, groups: got.groups ?? [], searched: got.searched ?? [], ...(got.error ? { error: got.error } : {}) }]);
    },
  });
  const messages = [...(chat.data ?? [])].reverse();
  const count = messages.length + found.length;
  useEffect(() => { box.current?.focus(); }, []);
  const newest = chat.data?.[0]?.status ?? null; // its answer coming in scrolls too
  useEffect(() => { const b = body.current; if (b) b.scrollTop = b.scrollHeight; }, [count, newest]);

  const enabled = status.data?.enabled ?? false;
  /** A question typed, or spoken (1.213.0: read into words by HyPlug's Whisper and asked at once). */
  const send = (e?: SyntheticEvent, said?: string) => {
    e?.preventDefault();
    const q = (said ?? text).trim();
    if (!q) return;
    // Spoken, "find Dana Lim." is a /find too (the full stop Whisper adds left off).
    const findMatch = (said ? /^\/?(?:slash\s+)?find\b[:,]?\s*(.*?)[.!?]*$/i : /^\/find\b\s*(.*)$/i).exec(q);
    if (findMatch) {
      if (findMatch[1]?.trim()) find.mutate(findMatch[1].trim());
    } else if (enabled) ask.mutate(q);
    else { if (said) setText(q); return; }
    if (!said) setText("");
  };
  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
  };
  const other: BolaSide = side === "right" ? "left" : "right";
  return (
    <section id="bola-chat" className={`bola-chat ${side}`} role="dialog" aria-label="Bola"
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <header className="bola-chat-head">
        <span className={messages.some((m) => m.status === "queued") ? "bola-mini thinking" : "bola-mini"} aria-hidden="true"><span className="bola-shine" /></span>
        <span className="bola-chat-title"><strong>Bola</strong><span>Pass it to Bola</span></span>
        <button type="button" className="icon-action" aria-label={`Move to the bottom ${other}`} data-tip={`Move to the bottom ${other}`} onClick={() => { onSide(other); }}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {other === "left" ? <path d="M10 6 4 12l6 6M4 12h16" /> : <path d="m14 6 6 6-6 6M20 12H4" />}
          </svg>
        </button>
        <button type="button" className="icon-action" aria-label="Back to a ball" data-tip="Back to a ball" onClick={onClose}><CloseIcon /></button>
      </header>
      <div ref={body} className="bola-chat-body" aria-live="polite">
        <ErrorMessage error={status.error ?? chat.error ?? ask.error} />
        {status.data && !enabled && (
          <p className="bola-note">Bola needs the AI to answer questions: no AI provider is set up.
            {permissions.includes("aiproviders:manage") && <> <a href="#/ai-provider">Set one up</a></>} <em>/find</em> still works.</p>
        )}
        {count === 0 && enabled && (
          <p className="bola-note">Ask me anything about your recruiting, or type <em>/find</em> and a name, email or phone to search HyPlug.
            This is Owl&apos;s chat too: what you ask here shows in the LinkedIn companion.</p>
        )}
        {messages.map((m) => (
          <div key={m.id} className="bola-turn">
            {m.question && <p className="bola-msg you">{m.question}</p>}
            <div className="bola-msg bola">
              {m.status === "queued" && <p className="muted thinking" role="status">Thinking…</p>}
              {m.status === "failed" && <p className="warning">No answer: {m.error}</p>}
              {m.status === "done" && <AdText text={m.answer ?? ""} />}
            </div>
          </div>
        ))}
        {found.map((f) => (
          <div key={f.id} className="bola-turn">
            <p className="bola-msg you">/find {f.q}</p>
            <div className="bola-msg bola">
              {f.error ? <p className="warning">{f.error}</p> : f.groups.length === 0
                ? <p>Nothing found for “{f.q}” in {f.searched.join(", ") || "HyPlug"}.</p>
                : f.groups.map((g) => (
                  <div key={g.label} className="bola-found"><strong>{g.label}</strong>
                    <ul>{g.hits.map((h) => <li key={h.url}><a href={h.url}>{h.name}</a>{h.detail && <span className="muted"> · {h.detail}</span>}{h.alike && <span className="muted"> (similar)</span>}</li>)}</ul>
                  </div>
                ))}
            </div>
          </div>
        ))}
      </div>
      <form className="bola-chat-ask" onSubmit={send}>
        <textarea ref={box} rows={2} maxLength={1000} aria-label="Ask Bola" placeholder={enabled ? "Ask Bola, or /find a name" : "/find a name, email or phone"}
          value={text} onChange={(e) => { setText(e.target.value); }} onKeyDown={keys} />
        {permissions.includes("dictations:create") && <DictateButton what="your question to Bola" onText={(said) => { send(undefined, said); }} />}
        <button type="submit" className="primary" disabled={!text.trim() || ask.isPending || find.isPending}>Send</button>
      </form>
    </section>
  );
}
