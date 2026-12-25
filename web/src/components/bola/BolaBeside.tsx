// Bola beside the CV being edited (1.268.0): a tab of the panel with the call
// notes. The same conversation as Bola's chat, but each question is about the
// CV open in the editor, whatever its words, and an answer is copied with one
// press, to paste into the CV.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type KeyboardEvent, type SyntheticEvent, useEffect, useRef, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../../api/client";
import { assistantKey } from "../../api/keys";
import { AiError } from "../AiError";
import { copyText } from "../CopyButton";
import { DictateButton } from "../dictation/Dictate";
import { ErrorMessage } from "../ErrorMessage";
import { BolaActions } from "./BolaActions";
import { askBola } from "./bolaAsk";
import { useBolaChat } from "./BolaChat";
import { BolaSays } from "./BolaChatParts";
import { BolaFeedback } from "./BolaFeedback";
import { BolaFold } from "./BolaFold";
import { withNames } from "./bolaNames";
import { chatKey, newestOf } from "./bolaTimeline";
import { asksDance } from "./dance/danceAsk";
import { BolaDance } from "./dance/BolaDance";
import { useNewestInView } from "./keptInView";
import { AMOUNT_REMOVED, pasteText } from "./pasteText";
import "./bolaLook.css";
import "./bolaBeside.css";

type Answer = Schemas["AssistantAnswer"];

/** The most one question may hold, with a part of the CV pasted into it (the contract's AssistantQuestion). */
export const ASK_MAX = 4000;

/** What it can be asked, to start with: the button's words, and the question. */
const STARTS: readonly (readonly [string, string])[] = [
  ["Write a profile summary", "Write a profile summary for this CV"],
  ["Find the mistakes", "Find the mistakes in this CV: spelling, grammar, dates and anything not written the same way throughout"],
  ["What is missing?", "What does the original CV have that this CV is missing?"],
];

export function BolaBeside({ candidateId, cvId, permissions, hidden }: { candidateId: string; cvId: string; permissions: readonly Permission[]; hidden: boolean }) {
  const client = useQueryClient();
  const status = useQuery({ queryKey: assistantKey, queryFn: async () => unwrap(await api.GET("/v1/assistant")) });
  const chat = useBolaChat(true);
  const enabled = status.data?.enabled ?? false;
  const [text, setText] = useState("");
  const [dancing, setDancing] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const ask = useMutation({
    mutationFn: async (question: string) => askBola(question.slice(0, ASK_MAX), { candidateId, editingCvId: cvId }),
    onSuccess: (a) => { client.setQueryData<Answer[]>(chatKey, (old) => [a, ...(old ?? [])]); },
  });
  const [first, setFirst] = useState<string | null>(); // the newest answer when this opened: what comes after was asked here
  if (first === undefined && chat.data) setFirst(newestOf(chat.data));
  const asked = chat.data !== undefined && newestOf(chat.data) !== first;
  const messages = [...(chat.data ?? [])].reverse();
  const body = useNewestInView({ asked, count: messages.length, newest: chat.data?.[0]?.status ?? null, written: chat.data?.[0]?.answer?.length ?? 0, minimised: hidden });
  useEffect(() => { if (!hidden) box.current?.focus(); }, [hidden]);

  const send = (said: string) => {
    const q = said.trim();
    if (!q || ask.isPending) return;
    if (asksDance(q)) { setDancing(true); setText(""); return; }
    if (!enabled) return;
    // Kept in the box until it is sent: a part of a CV pasted there is not lost to a dropped connection.
    ask.mutate(q, { onSuccess: () => { setText((now) => (now.trim() === q ? "" : now)); } });
  };
  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); }
  };
  const submit = (e: SyntheticEvent) => { e.preventDefault(); send(text); };

  return (
    // Escape closes the editor: not while typing to Bola.
    <div className="bola-beside" hidden={hidden} onKeyDown={(e) => { if (e.key === "Escape") e.stopPropagation(); }}>
      <div ref={body} className="bola-chat-body" role="log" aria-label="Chat with Bola">
        <ErrorMessage error={status.error ?? chat.error} />
        {messages.map((m) => {
          const answer = withNames(m.answer ?? "", m.people);
          return (
            <div key={m.id} className="bola-turn">
              {m.question && <p className="bola-msg you">{m.question}</p>}
              <BolaSays>
                {m.status === "queued" && <>
                  {answer && <BolaFold text={answer} />}
                  <p className="bola-typing" role="status"><span className="visually-hidden">{answer ? "Still writing…" : "Thinking…"}</span><i /><i /><i /></p></>}
                {m.status === "failed" && <p className="warning">No answer: <AiError text={m.error} /></p>}
                {m.status === "done" && <><BolaFold text={answer} /><CopyAnswer text={answer} />
                  <BolaActions answer={m} permissions={[...permissions]} /><BolaFeedback answer={m} /></>}
              </BolaSays>
            </div>
          );
        })}
        {status.data && !enabled && <p className="bola-note">Bola needs the AI to answer: no AI provider is set up.
          {permissions.includes("aiproviders:manage") && <> <a href="#/ai-provider">Set one up</a></>}</p>}
        {enabled && !asked && (
          <div className="bola-note">
            <p>I am reading this CV with you, as it was last saved, and their original CV. Ask me to write, shorten or correct a part, or paste one here. Then press Copy, and paste my words into the CV.</p>
            <p className="bola-starts">{STARTS.map(([label, question]) => (
              <button key={label} type="button" className="small-button" disabled={ask.isPending} onClick={() => { send(question); }}>{label}</button>))}</p>
            <p>I never see names, contact details or money.</p>
          </div>
        )}
        <ErrorMessage error={ask.error} />
      </div>
      <form className="bola-chat-ask bola-aurora" onSubmit={submit}>
        <div className="bola-pill">
          <textarea ref={box} rows={1} maxLength={ASK_MAX} aria-label="Ask Bola about this CV" value={text} onChange={(e) => { setText(e.target.value); }} onKeyDown={keys} />
          {permissions.includes("dictations:create") && <DictateButton what="your question to Bola" onText={send} />}
          <button type="submit" className="bola-send" aria-label="Send" data-tip="Send" disabled={!text.trim() || ask.isPending || (!enabled && !asksDance(text))}>
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
          </button>
        </div>
        <p className="bola-hint">{text.length >= ASK_MAX
          ? <span role="status">Full: 4,000 characters fit. Ask about a shorter part.</span>
          : <><span>Paste a part of the CV to work on it</span><span><kbd>Shift+Enter</kbd> new line</span></>}</p>
      </form>
      {dancing && <BolaDance onEnd={() => { setDancing(false); }} />}
    </div>
  );
}

/** Copies an answer as it goes into the CV, and says what is still to be put back in it. */
function CopyAnswer({ text }: { text: string }) {
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => { setSaid(null); }, 2000);
    return () => { clearTimeout(t); };
  }, [said]);
  return (
    <div className="bola-copy">
      <button type="button" className="small-button" onClick={() => { void copyText(pasteText(text)).then((ok) => { setSaid(ok ? "Copied" : "Not copied: select the words instead"); }); }}>Copy</button>
      <span className="muted small" role="status">{said}</span>
      {text.includes(AMOUNT_REMOVED) && <p className="muted small">Money is hidden from me: put it back where it says {AMOUNT_REMOVED}.</p>}
    </div>
  );
}
