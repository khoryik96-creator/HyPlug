import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type KeyboardEvent, type ReactNode, type SyntheticEvent, useEffect, useRef, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../../api/client";
import { assistantKey } from "../../api/keys";
import { goTo } from "../../leaveGuard";
import { CloseIcon } from "../ActionIcons";
import { BolaActions } from "./BolaActions";
import { BolaSearch } from "./BolaSearch";
import { type BolaSearchSpec, nameOf, plainSearch } from "./bolaFound";
import { BolaFeedback } from "./BolaFeedback";
import { BolaFold } from "./BolaFold";
import { withNames } from "./bolaNames";
import { DictateButton } from "../dictation/Dictate";
import { ErrorMessage } from "../ErrorMessage";
import { type OwlFound, owlFind } from "../owl/owlAsks";
import { BolaOrb } from "./BolaBall";
import type { About, DropAsk } from "./bolaDrop";
import type { Nudges } from "./nudgeRows";
import { BolaNudges } from "./BolaNudges";
import { type OpenAsk, type OpenHit, openAsk, pickOpen } from "./bolaOpen";
import { chatKey, inOrder, newestOf, type Place, placeNow } from "./bolaTimeline";
import { onCandidatePage, onScreenPage } from "./bolaScreen";
import { whatsNewFor } from "./bolaWhatsNew";
import { asksHowTo } from "../../help/howToAsks";
import type { BolaSide } from "./bolaSide";
import { useBolaVoice } from "./bolaVoice";
import { useFoldOnDoubleClick } from "./foldOnDoubleClick";
import { type DropTake, useBolaDrop, useDroppedAsk } from "./useBolaDrop";
import { BolaBenefitsAnswer, useBolaBenefits } from "./BolaBenefits";
import { isPastedBlock, PASTE_MAX } from "./benefitsIntent";
import { pasteHint } from "./benefitsSpot";
import { useKeptInView, useNewestInView } from "./keptInView";
import { AiError } from "../AiError";

const AI_OFF_PASTE = "The AI is off, so Bola cannot answer about the pasted text.";

type Answer = Schemas["AssistantAnswer"];
/** A /find, or "open …" (said: the words; went: the record opened; choices: several to pick from). */
type Found = { id: string; place: Place; q: string; groups: OwlFound[]; searched: string[]; error?: string; said?: string; went?: OpenHit; stayed?: boolean; choices?: OpenHit[];
  /** 1.250.0: without the AI, "search data engineer snowflake" as a plain search of those words. */
  search?: BolaSearchSpec };

/** While an answer is written, asked again this often (1.243.0: its sentences show and are read as they come; was 2 s). */
export const ASK_EVERY_MS = 400;

/** The chat's answers, newest first, asked again every ASK_EVERY_MS while one is being written. */
export function useBolaChat(enabled: boolean) {
  return useQuery({
    queryKey: chatKey, enabled,
    queryFn: async () => unwrap(await api.GET("/v1/assistant/answers", { params: { query: { subjectType: "chat", subjectId: "me" } } })).items,
    refetchInterval: (q) => (q.state.data?.some((a) => a.status === "queued") ? ASK_EVERY_MS : false),
  });
}

/**
 * Bola's chat (1.213.0), docked bottom left or bottom right. It is Owl's chat
 * (the LinkedIn companion's), so the same conversation shows in both: a
 * question goes to the agency's AI as Owl's do, and /find searches HyPlug's
 * own records without the AI. The mic asks aloud: HyPlug's Whisper writes the
 * words out and Bola asks them (or runs a spoken /find). A record dropped on
 * the ball or the chat (1.225.0) is asked about with its id alone (dropped).
 */
export function BolaChat({ side, permissions, minimised = false, onMinimise, onSide, onClose, dropped, dropNote, onDropDone, take, nudges, zone, droppedFile, onFileDone }: {
  side: BolaSide; permissions: Permission[]; minimised?: boolean; onMinimise: (min: boolean) => void;
  onSide: (side: BolaSide) => void; onClose: () => void; dropped?: DropAsk | null; take?: DropTake; nudges?: Nudges; zone?: string;
  /** 1.249.0: a file dropped on Bola, a client's benefits to read (1.256.0: from any page, and Bola asks first). */
  droppedFile?: { nonce: number; file: File } | null; onFileDone?: () => void;
  /** 1.241.0: why a drop waiting behind others was refused; onDropDone: the drop asked (or failed), so the next is. */
  dropNote?: string | null; onDropDone?: () => void;
}) {
  const client = useQueryClient();
  const status = useQuery({ queryKey: assistantKey, queryFn: async () => unwrap(await api.GET("/v1/assistant")) });
  const chat = useBolaChat(true);
  const [text, setText] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const box = useRef<HTMLTextAreaElement>(null);
  // 1.223.0: answers read aloud, as the recruiter reads them (with the names), when switched on.
  const voice = useBolaVoice(chat.data, (id) => { const a = chat.data?.find((x) => x.id === id); return a ? withNames(a.answer ?? "", a.people) : ""; });
  const ask = useMutation({
    mutationFn: async ({ question, about }: { question: string; about?: About }) => {
      // A dropped record (1.225.0) is the only context; else the page open, read from the address.
      const candidateId = about ? undefined : onCandidatePage(); // 1.220.0: Bola reads the candidate open on screen ("is this candidate a fit?")
      const onScreen = about ? undefined : onScreenPage(); // 1.224.0: or the job, company or contact ("who is furthest along on this job?")
      const whatsNew = whatsNewFor(question); // 1.235.0: "what's new on Bola?" takes HyPlug's What's new along
      const howTo = asksHowTo(question) ? (await import("../../help/howTo")).howToFor(question) : undefined; // 1.242.0: "how do I…?" takes HyPlug's Help along
      return unwrap(await api.POST("/v1/assistant/answers", {
        body: { subjectType: "chat", subjectId: "me", kind: "question", question: question.slice(0, 1000), ...about, ...(candidateId ? { candidateId } : {}),
          ...(onScreen ? { onScreen } : {}), ...(whatsNew ? { whatsNew } : {}), ...(howTo ? { howTo } : {}) },
      }));
    },
    onSuccess: (a) => { client.setQueryData<Answer[]>(chatKey, (old) => [a, ...(old ?? [])]); },
  });
  const find = useMutation({
    mutationFn: async (q: string) => ({ q, result: await owlFind(client, q) }),
    onSuccess: ({ q, result }) => {
      const got = result as { groups?: OwlFound[]; searched?: string[]; error?: string };
      setFound((f) => [...f, { id: `find-${String(f.length)}`, place: placeNow(client), q, groups: got.groups ?? [], searched: got.searched ?? [], ...(got.error ? { error: got.error } : {}) }]);
    },
  });
  // "open Dana Lim" (1.219.0): /find's search, then the one record opened or several to choose from.
  // Nothing found (or "show me …" without a clear one) leaves the words to the AI as a question.
  const open = useMutation({
    mutationFn: async ({ said, o }: { said: string; o: OpenAsk }) => ({ said, o, result: await owlFind(client, o.q) }),
    onSuccess: ({ said, o, result: got }) => {
      const result = got as { groups?: OwlFound[]; searched?: string[]; error?: string };
      const pick = pickOpen(result.groups ?? [], o);
      // Without the AI nothing else can take the words, so "show me …" lists what it found (opening none).
      if (!enabled && o.soft && !pick.go && pick.choices.length === 0) {
        const loose = pickOpen(result.groups ?? [], { ...o, soft: false });
        pick.choices = loose.go ? [loose.go] : loose.choices;
      }
      if (!pick.go && pick.choices.length === 0 && enabled) { ask.mutate({ question: said }); return; }
      // Through the leave guard: a page that must stay (a call being recorded) asks once, and may keep it.
      const went = pick.go && goTo(new URL(pick.go.url).hash);
      setFound((f) => [...f, { id: `find-${String(f.length)}`, place: placeNow(client), q: o.q, groups: [], searched: result.searched ?? [],
        said, ...(result.error ? { error: result.error } : {}), ...(pick.go ? { went: pick.go, stayed: !went } : { choices: pick.choices }) }]);
      if (went && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 520px)").matches) onMinimise(true); // a phone: the chat covers the record
    },
  });
  const enabled = status.data?.enabled ?? false;
  // 1.249.0: a client's benefits pasted (held beside the box), typed or dropped as a file (1.256.0: Bola asks first, and for which company).
  const canRead = permissions.includes("companies:read");
  const [pasted, setPasted] = useState<string | null>(null);
  const [pasteNote, setPasteNote] = useState<string | null>(null);
  const benefits = useBolaBenefits(enabled, (question) => {
    if (enabled) ask.mutate({ question: question.slice(0, 1000) }); else setPasteNote(AI_OFF_PASTE);
  }, permissions.includes("companies:update"));
  const fileTaken = useRef(0);
  useEffect(() => {
    if (!droppedFile || fileTaken.current === droppedFile.nonce || !status.data) return; // once the AI's state is known
    fileTaken.current = droppedFile.nonce;
    benefits.fromFile(droppedFile.file);
    onFileDone?.(); // taken: not read again when the chat opens next
  }, [droppedFile, benefits, status.data, onFileDone]);
  const messages = [...(chat.data ?? [])].reverse();
  const count = messages.length + found.length + benefits.turns.length;
  const [first, setFirst] = useState<string | null>(); // the newest answer when the chat loaded: what was added before stands after it
  if (first === undefined && chat.data) setFirst(newestOf(chat.data));
  // Questions, finds and benefits read in the order they were asked (finds and benefits are kept in this chat only).
  const timeline = inOrder(messages, [...found.map((f) => ({ place: f.place, f, b: undefined })), ...benefits.turns.map((b) => ({ place: b.place, f: undefined, b }))], first)
    .map((x) => (x.m ? { m: x.m, f: undefined, b: undefined } : { m: undefined, ...x.here }));
  const waiting = timeline.at(-1)?.b; // Bola's card, when nothing came after it: "yes" or a company's name answers it
  const newest = chat.data?.[0]?.status ?? null; // its answer coming in scrolls too
  const written = chat.data?.[0]?.answer?.length ?? 0; // and so does each sentence of it (1.243.0)
  const restore = useRef<HTMLButtonElement>(null);
  // Focus follows: to the box when open, to the bar's Open button when folded (the Minimise button is gone).
  useEffect(() => { (minimised ? restore.current : box.current)?.focus(); }, [minimised]);
  // Asked since the chat opened: that is kept in view, not the end of the chat, where "Needs you now" stands (1.259.0).
  const asked = newestOf(chat.data) !== first || found.length > 0 || benefits.turns.length > 0;
  const body = useNewestInView({ asked, count, newest, written, minimised });
  // Folded to a bar, an answer that comes in shows as "New answer" until the chat is opened again.
  const [seen, setSeen] = useState({ newest, minimised, unseen: false }); // worked out while rendering, as React advises
  if (seen.newest !== newest || seen.minimised !== minimised) {
    setSeen({ newest, minimised, unseen: minimised && (seen.unseen || (seen.newest === "queued" && newest !== "queued")) });
  }
  const unseen = seen.unseen;

  const busy = ask.isPending || find.isPending || open.isPending;
  const isFind = /^\/find\b/i.test(text.trim()) || openAsk(text) !== null || (!enabled && plainSearch(text) !== null);
  const drop = useBolaDrop(take ?? { onRecord: () => undefined, onRefused: () => undefined });
  const fromDrop = useDroppedAsk(dropped, { known: !!status.data, enabled, busy, done: onDropDone,
    ask: (q, asked, settled) => { voice.hush(); ask.mutate(q, { onSuccess: (a) => { asked(a.id); }, onSettled: settled }); } });
  const dropSays = dropNote ?? fromDrop.note;
  /** A question typed, or spoken (1.213.0: read into words by HyPlug's Whisper and asked at once). */
  const send = (e?: SyntheticEvent, said?: string) => {
    e?.preventDefault();
    const q = (said ?? text).trim();
    if (pasted !== null && !said && !busy) { // what was pasted: a client's benefits, or part of the question
      voice.hush();
      if (!benefits.fromPaste(q, pasted)) {
        if (!enabled) { setPasteNote(AI_OFF_PASTE); return; } // kept, to say what it is ("fill these benefits")
        ask.mutate({ question: `${q}\n\n${pasted}`.trim().slice(0, 1000) });
      }
      setPasted(null); setPasteNote(null); setText("");
      return;
    }
    if (!q || busy) return; // Enter pressed again while it is still sending
    voice.hush(); // a new question: the last answer stops being read
    // Spoken, "find Dana Lim." is a /find too (the full stop Whisper adds left off).
    const findMatch = (said ? /^\/?(?:slash\s+)?find\b[:,]?\s*(.*?)[.!?]*$/i : /^\/find\b\s*(.*)$/i).exec(q);
    const o = findMatch ? null : openAsk(q);
    const plain = findMatch || o || enabled ? null : plainSearch(q); // without the AI: a plain search (1.250.0)
    if (findMatch) {
      if (findMatch[1]?.trim()) find.mutate(findMatch[1].trim());
    } else if (o) open.mutate({ said: q, o });
    else if (waiting && benefits.reply(waiting, q)) { /* yes, no or a company's name: Bola's card has it */ }
    else if (enabled) { if (!canRead || !benefits.fromTyped(q)) ask.mutate({ question: q }); }
    else if (plain) setFound((f) => [...f, { id: `find-${String(f.length)}`, place: placeNow(client), q, groups: [], searched: [], said: q, search: plain }]);
    else { if (said) setText(q); return; }
    if (!said) setText("");
  };
  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
  };
  const other: BolaSide = side === "right" ? "left" : "right";
  const thinking = messages.some((m) => m.status === "queued");
  const writing = messages.some((m) => m.status === "queued" && m.answer); // its first sentences are in (1.243.0)
  const mood = !status.data ? "" : unseen ? "New answer" : !enabled ? "No AI · open and /find work" : writing ? "Writing…" : thinking ? "Thinking…" : "Ready · drop a record or ask";
  const folds = useFoldOnDoubleClick(!minimised, () => { onMinimise(true); });
  const chevron = (d: string) => (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
  );
  return (
    <section id="bola-chat" className={`bola-chat ${side}${minimised ? " min" : ""}${drop.over ? " drop-over" : ""}`} role="dialog" aria-label="Bola" {...drop.props} {...folds}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <header className="bola-chat-head bola-aurora" onClick={minimised ? () => { onMinimise(false); } : undefined}>
        <BolaOrb size="m" thinking={thinking} />
        <span className="bola-chat-title"><strong>Bola</strong>
          {mood && <span><i className={`bola-dot${unseen ? " new" : !enabled ? " off" : thinking ? " busy" : ""}`} aria-hidden="true" />{mood}</span>}
        </span>
        {voice.shown && (
          <button type="button" className="icon-action" aria-pressed={voice.on} aria-label="Read answers aloud"
            data-tip={voice.on ? "Reading answers aloud (click to stop)" : "Read answers aloud"}
            onClick={(e) => { e.stopPropagation(); voice.turn(!voice.on); }}>{speaker(voice.on)}</button>
        )}
        {minimised
          ? <button ref={restore} type="button" className="icon-action" aria-label="Open the chat" data-tip="Open the chat" onClick={(e) => { e.stopPropagation(); onMinimise(false); }}>{chevron("m6 15 6-6 6 6")}</button>
          : <>
            <button type="button" className="icon-action" aria-label={`Move to the bottom ${other}`} data-tip={`Move to the bottom ${other}`} onClick={() => { onSide(other); }}>
              {chevron(other === "left" ? "M10 6 4 12l6 6M4 12h16" : "m14 6 6 6-6 6M20 12H4")}
            </button>
            <button type="button" className="icon-action" aria-label="Minimise" data-tip="Minimise, or double-click the chat" onClick={() => { onMinimise(true); }}>{chevron("m6 9 6 6 6-6")}</button>
          </>}
        <button type="button" className="icon-action" aria-label="Back to a ball" data-tip="Back to a ball" onClick={(e) => { e.stopPropagation(); onClose(); }}><CloseIcon /></button>
      </header>
      <div ref={body} className="bola-chat-body" aria-live="polite" hidden={minimised}>
        <ErrorMessage error={status.error ?? chat.error ?? ask.error} />
        {voice.missing && <p className="bola-note" role="status">This computer has no voice of its own to read answers aloud with, so Bola stays silent. (An online voice would send candidates&apos; names away.)</p>}
        {status.data && !enabled && (
          <p className="bola-note">Bola needs the AI to answer questions: no AI provider is set up.
            {permissions.includes("aiproviders:manage") && <> <a href="#/ai-provider">Set one up</a></>} <em>/find</em> and <em>open</em> a name still work, and <em>search</em> some words (<em>search data engineer snowflake</em>) searches your candidates for them.</p>
        )}
        {dropSays && <p className="bola-note" role="status">{dropSays}</p>}
        {pasteNote && <p className="bola-note" role="status">{pasteNote}</p>}
        {count === 0 && enabled && (
          <p className="bola-note">Ask me anything about your recruiting, or how to do something in HyPlug, or about a candidate by name (or the one you have open),
            drop a candidate, a CV, a job, a company or a contact on me to ask about it,
            give me a client's benefits (paste or type them, or drop their file on me) and I ask before I fill in its Benefits,
            say <em>open</em> and a name to go to a candidate, job, company or contact,
            or type <em>/find</em> and a name, email or phone to search HyPlug.
            This is Owl&apos;s chat too: what you ask here shows in the LinkedIn companion.</p>
        )}
        {timeline.map(({ m, f, b }) => b ? (
          <div key={b.id} className="bola-turn">
            <p className="bola-msg you">{b.chip && <span className="bola-chip">{b.chip}</span>}{b.said}</p>
            <BolaSays keep><BolaBenefitsAnswer turn={b} permissions={permissions} on={benefits} /></BolaSays>
          </div>
        ) : m ? (
          <div key={m.id} className="bola-turn">
            {m.question && <p className="bola-msg you">{fromDrop.chip(m) && <span className="bola-chip">Dropped: {fromDrop.chip(m)}</span>}{m.question}</p>}
            <BolaSays>
              {m.status === "queued" && m.answer && <BolaFold text={withNames(m.answer, m.people)} />}
              {m.status === "queued" && <p className="bola-typing" role="status"><span className="visually-hidden">{m.answer ? "Still writing…" : "Thinking…"}</span><i /><i /><i /></p>}
              {m.status === "failed" && <p className="warning">No answer: <AiError text={m.error} /></p>}
              {m.status === "done" && <><BolaFold text={withNames(m.answer ?? "", m.people)} /><BolaActions answer={m} permissions={permissions} /><BolaFeedback answer={m} /></>}
            </BolaSays>
          </div>
        ) : (
          <div key={f.id} className="bola-turn">
            <p className="bola-msg you">{f.said ?? `/find ${f.q}`}</p>
            <BolaSays>
              {f.search ? <BolaSearch turn={`find ${String(f.place.turn)}`} spec={f.search} name={nameOf(f.search)} permissions={permissions} onSaved={() => undefined} />
                : f.said ? <Opened f={f} /> : f.error ? <p className="warning">{f.error}</p> : f.groups.length === 0
                ? <p>Nothing found for “{f.q}” in {f.searched.join(", ") || "HyPlug"}.</p>
                : f.groups.map((g) => (
                  <div key={g.label} className="bola-found"><strong>{g.label}</strong>
                    <ul>{g.hits.map((h) => <li key={h.url}><a href={h.url}>{h.name}</a>{h.detail && <span className="muted"> · {h.detail}</span>}{h.alike && <span className="muted"> (similar)</span>}</li>)}</ul>
                  </div>
                ))}
            </BolaSays>
          </div>
        ))}
        {nudges && <BolaNudges nudges={nudges} zone={zone} />}
      </div>
      <form className="bola-chat-ask bola-aurora" onSubmit={send} hidden={minimised}>
        {pasted !== null && (
          <p className="bola-pasted"><span className="bola-chip">Pasted: {pasted.length.toLocaleString("en")} characters</span>
            <span className="muted">{pasteHint(pasted, permissions.includes("companies:update"))}</span>
            <button type="button" className="link" aria-label="Remove the pasted text" onClick={() => { setPasted(null); }}>×</button></p>
        )}
        <div className="bola-pill">
          <textarea ref={box} rows={1} maxLength={1000} aria-label="Ask Bola"
            value={text} onChange={(e) => { setText(e.target.value); }} onKeyDown={keys}
            onPaste={(e) => {
              const t = e.clipboardData.getData("text/plain"), picture = t ? undefined : e.clipboardData.files[0];
              if (canRead && picture && e.clipboardData.files.length === 1) { e.preventDefault(); benefits.fromFile(picture, "Pasted"); return; } // a screenshot
              if (!canRead || !isPastedBlock(t)) return; // a few words: typed in as usual
              e.preventDefault();
              if (t.length > PASTE_MAX) { setPasteNote("That is too long for Bola to read at once: paste at most 60,000 characters."); return; }
              setPasteNote(null); setPasted(t);
            }} />
          {permissions.includes("dictations:create") && <DictateButton what="your question to Bola" onText={(said) => { send(undefined, said); }} />}
          <button type="submit" className="bola-send" aria-label="Send" data-tip="Send" disabled={pasted !== null ? busy : !text.trim() || busy || (!enabled && !isFind)}>
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
          </button>
        </div>
        <p className="bola-hint"><span><kbd>open</kbd> a name · <kbd>/find</kbd> an email or phone · drop a record</span><span><kbd>Shift+Enter</kbd> new line</span></p>
      </form>
    </section>
  );
}

/** A speaker, with sound waves when answers are read aloud, crossed out when not. */
function speaker(on: boolean) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 5 6 9H3v6h3l5 4V5z" />
      {on ? <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /> : <path d="m22 9-6 6M16 9l6 6" />}
    </svg>
  );
}

const KIND_NAME: Record<string, string> = { Candidates: "Candidate", "From JobAdder": "JobAdder", Jobs: "Job", Companies: "Company", Contacts: "Contact" };

/** What "open …" did: the record opened, several to choose from, or nothing found. */
function Opened({ f }: { f: Found }) {
  const where = (h: OpenHit) => <><a href={h.url}>{h.name}</a><span className="muted"> · {KIND_NAME[h.label] ?? h.label}{h.detail && ` · ${h.detail}`}</span></>;
  if (f.error) return <p className="warning">{f.error}</p>;
  if (f.went) return f.stayed ? <p>Stayed on this page: {where(f.went)}</p> : <p>Opened {where(f.went)}</p>;
  if (!f.choices?.length) return <p>Nothing found for “{f.q}” in {f.searched.join(", ") || "HyPlug"}.</p>;
  return (
    <div className="bola-found"><strong>{f.choices.every((h) => h.alike) ? `Nothing named “${f.q}”. Did you mean:` : f.choices.length === 1 ? "Did you mean:" : "Which one?"}</strong>
      <ul>{f.choices.map((h) => <li key={h.url}>{where(h)}</li>)}</ul>
    </div>
  );
}

/** One of Bola's answers, with its little orb beside it; keep: its end stays in view as it grows. */
function BolaSays({ children, keep = false }: { children: ReactNode; keep?: boolean }) {
  const message = useKeptInView(keep);
  return <div className="bola-says"><BolaOrb size="s" /><div ref={message} className="bola-msg bola">{children}</div></div>;
}
