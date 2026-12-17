import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type KeyboardEvent, type ReactNode, type SyntheticEvent, useEffect, useRef, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../../api/client";
import { assistantAnswersKey, assistantKey } from "../../api/keys";
import { CloseIcon } from "../ActionIcons";
import { AdText } from "../AdText";
import { withNames } from "./bolaNames";
import { DictateButton } from "../dictation/Dictate";
import { ErrorMessage } from "../ErrorMessage";
import { type OwlFound, owlFind } from "../owl/owlAsks";
import { BolaOrb } from "./BolaBall";
import type { BolaSide } from "./bolaSide";

type Answer = Schemas["AssistantAnswer"];
type Found = { id: string; at: string; q: string; groups: OwlFound[]; searched: string[]; error?: string };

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
export function BolaChat({ side, permissions, minimised = false, onMinimise, onSide, onClose }: {
  side: BolaSide; permissions: Permission[]; minimised?: boolean; onMinimise: (min: boolean) => void;
  onSide: (side: BolaSide) => void; onClose: () => void;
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
      setFound((f) => [...f, { id: `find-${String(f.length)}`, at: new Date().toISOString(), q, groups: got.groups ?? [], searched: got.searched ?? [], ...(got.error ? { error: got.error } : {}) }]);
    },
  });
  const messages = [...(chat.data ?? [])].reverse();
  const count = messages.length + found.length;
  // Questions and finds in the order they were asked (a find is kept in this chat only).
  const timeline = [
    ...messages.map((m) => ({ at: Date.parse(m.createdAt), m, f: undefined })),
    ...found.map((f) => ({ at: Date.parse(f.at), m: undefined, f })),
  ].sort((a, b) => a.at - b.at);
  const newest = chat.data?.[0]?.status ?? null; // its answer coming in scrolls too
  const restore = useRef<HTMLButtonElement>(null);
  // Focus follows: to the box when open, to the bar's Open button when folded (the Minimise button is gone).
  useEffect(() => { (minimised ? restore.current : box.current)?.focus(); }, [minimised]);
  useEffect(() => { const b = body.current; if (b) b.scrollTop = b.scrollHeight; }, [count, newest, minimised]);
  // Folded to a bar, an answer that comes in shows as "New answer" until the chat is opened again.
  const [seen, setSeen] = useState({ newest, minimised, unseen: false }); // worked out while rendering, as React advises
  if (seen.newest !== newest || seen.minimised !== minimised) {
    setSeen({ newest, minimised, unseen: minimised && (seen.unseen || (seen.newest === "queued" && newest !== "queued")) });
  }
  const unseen = seen.unseen;

  const enabled = status.data?.enabled ?? false;
  const busy = ask.isPending || find.isPending;
  const isFind = /^\/find\b/i.test(text.trim());
  /** A question typed, or spoken (1.213.0: read into words by HyPlug's Whisper and asked at once). */
  const send = (e?: SyntheticEvent, said?: string) => {
    e?.preventDefault();
    const q = (said ?? text).trim();
    if (!q || busy) return; // Enter pressed again while it is still sending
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
  const thinking = messages.some((m) => m.status === "queued");
  const mood = !status.data ? "" : unseen ? "New answer" : !enabled ? "No AI yet · /find still works" : thinking ? "Thinking…" : "Ready · pass it to Bola";
  const chevron = (d: string) => (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
  );
  return (
    <section id="bola-chat" className={`bola-chat ${side}${minimised ? " min" : ""}`} role="dialog" aria-label="Bola"
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <header className="bola-chat-head bola-aurora" onClick={minimised ? () => { onMinimise(false); } : undefined}>
        <BolaOrb size="m" thinking={thinking} />
        <span className="bola-chat-title"><strong>Bola</strong>
          {mood && <span><i className={`bola-dot${unseen ? " new" : !enabled ? " off" : thinking ? " busy" : ""}`} aria-hidden="true" />{mood}</span>}
        </span>
        {minimised
          ? <button ref={restore} type="button" className="icon-action" aria-label="Open the chat" data-tip="Open the chat" onClick={(e) => { e.stopPropagation(); onMinimise(false); }}>{chevron("m6 15 6-6 6 6")}</button>
          : <>
            <button type="button" className="icon-action" aria-label={`Move to the bottom ${other}`} data-tip={`Move to the bottom ${other}`} onClick={() => { onSide(other); }}>
              {chevron(other === "left" ? "M10 6 4 12l6 6M4 12h16" : "m14 6 6 6-6 6M20 12H4")}
            </button>
            <button type="button" className="icon-action" aria-label="Minimise" data-tip="Minimise" onClick={() => { onMinimise(true); }}>{chevron("m6 9 6 6 6-6")}</button>
          </>}
        <button type="button" className="icon-action" aria-label="Back to a ball" data-tip="Back to a ball" onClick={(e) => { e.stopPropagation(); onClose(); }}><CloseIcon /></button>
      </header>
      <div ref={body} className="bola-chat-body" aria-live="polite" hidden={minimised}>
        <ErrorMessage error={status.error ?? chat.error ?? ask.error} />
        {status.data && !enabled && (
          <p className="bola-note">Bola needs the AI to answer questions: no AI provider is set up.
            {permissions.includes("aiproviders:manage") && <> <a href="#/ai-provider">Set one up</a></>} <em>/find</em> still works.</p>
        )}
        {count === 0 && enabled && (
          <p className="bola-note">Ask me anything about your recruiting, or type <em>/find</em> and a name, email or phone to search HyPlug.
            This is Owl&apos;s chat too: what you ask here shows in the LinkedIn companion.</p>
        )}
        {timeline.map(({ m, f }) => m ? (
          <div key={m.id} className="bola-turn">
            {m.question && <p className="bola-msg you">{m.question}</p>}
            <BolaSays>
              {m.status === "queued" && <p className="bola-typing" role="status"><span className="visually-hidden">Thinking…</span><i /><i /><i /></p>}
              {m.status === "failed" && <p className="warning">No answer: {m.error}</p>}
              {m.status === "done" && <AdText text={withNames(m.answer ?? "", m.people)} />}
            </BolaSays>
          </div>
        ) : (
          <div key={f.id} className="bola-turn">
            <p className="bola-msg you">/find {f.q}</p>
            <BolaSays>
              {f.error ? <p className="warning">{f.error}</p> : f.groups.length === 0
                ? <p>Nothing found for “{f.q}” in {f.searched.join(", ") || "HyPlug"}.</p>
                : f.groups.map((g) => (
                  <div key={g.label} className="bola-found"><strong>{g.label}</strong>
                    <ul>{g.hits.map((h) => <li key={h.url}><a href={h.url}>{h.name}</a>{h.detail && <span className="muted"> · {h.detail}</span>}{h.alike && <span className="muted"> (similar)</span>}</li>)}</ul>
                  </div>
                ))}
            </BolaSays>
          </div>
        ))}
      </div>
      <form className="bola-chat-ask bola-aurora" onSubmit={send} hidden={minimised}>
        <div className="bola-pill">
          <textarea ref={box} rows={1} maxLength={1000} aria-label="Ask Bola"
            value={text} onChange={(e) => { setText(e.target.value); }} onKeyDown={keys} />
          {permissions.includes("dictations:create") && <DictateButton what="your question to Bola" onText={(said) => { send(undefined, said); }} />}
          <button type="submit" className="bola-send" aria-label="Send" data-tip="Send" disabled={!text.trim() || busy || (!enabled && !isFind)}>
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
          </button>
        </div>
        <p className="bola-hint"><span><kbd>/find</kbd> a name, email or phone</span><span><kbd>Shift+Enter</kbd> new line</span></p>
      </form>
    </section>
  );
}

/** One of Bola's answers, with its little orb beside it. */
function BolaSays({ children }: { children: ReactNode }) {
  return <div className="bola-says"><BolaOrb size="s" /><div className="bola-msg bola">{children}</div></div>;
}
