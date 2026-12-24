// Speaking an email: the words go in where the cursor is, then the company's
// AI writes them as the person meant them (a whole email, greeting to
// sign-off, or the passage they said) and they take their place; "Undo (as
// spoken)" puts the words back as said. Names, contact details, links,
// fields and every number are kept from the AI (the email AI's masking) and
// put back. Without the AI (off, not allowed, or failing) the words stay as
// said. Every email window uses this.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { assistantKey } from "../../api/keys";
import { CheckIcon } from "../ActionIcons";
import { maskNumbers, maskText, type Held, type Names, unmask, unmaskSubject } from "../aiEmail/mask";
import { AI_WAIT_MS } from "../aiEmail/AiEmailHelp";
import { useHoldPage } from "../keptPages";
import { escapeHtml } from "../clientEmail/richText";
import { askUntil, START_MS, throughTrouble } from "./askAgain";
import { DictateButton } from "./Dictate";
import { hasSignature, hasSpoken, markSpoken, nothingWritten, putTidied, sentences, unmarkSpoken } from "./spokenEmail";

/** How long to wait for the tidied email before keeping the words as said: as long as the AI email help waits. */
export const TIDY_WAIT_MS = AI_WAIT_MS;
const ASK_EVERY_MS = 1500;

type Step =
  | { kind: "tidying"; id: string }
  | { kind: "tidied"; spoken: string; tidied: string; subject: { was: string; set: string } | null }
  | { kind: "kept"; why: string }
  | null;

export interface SpokenEmailOptions {
  recipient: Schemas["AssistantEmailRecipient"];
  /** The people it names (the AI sees placeholders instead). */
  names: Names;
  /** The message as it is now (the editor's HTML). */
  html: string;
  subject: string;
  /** About a candidate's application: the AI is told the job and client. */
  applicationId?: string;
  /** Puts HTML in the message where the cursor is (spaced: a space apart from the words either side). */
  insert: (html: string, spaced?: boolean) => void;
  /** Replaces the whole message (the editor shows it anew). */
  replace: (html: string) => void;
  /** Sets the subject (a whole email said aloud gets one when there is none). */
  setSubject?: (subject: string) => void;
  /** What is being written, for the mic's name ("the message"). */
  what?: string;
  /** Whether the person may speak (their permissions, when the window has them); else read from who they are. */
  canSpeak?: boolean;
}

let lastId = 0;

/** HTML as the browser writes it, to tell whether it changed. */
function sameHtml(html: string): string {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div.innerHTML;
}

/** Who is signed in, as far as it is known (a page may not have asked yet). */
type Who = { permissions?: unknown; user?: { name?: string } } | undefined;
const may = (me: Who, permission: string) => Array.isArray(me?.permissions) && me.permissions.includes(permission);

export function useSpokenEmail(o: SpokenEmailOptions): { mic: ReactNode; bar: ReactNode; tidying: boolean } {
  // Who is signed in: whether they may speak (unless the window says), and their name for the sign-off.
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), enabled: o.canSpeak !== false });
  const who = me.data as Who;
  const canSpeak = o.canSpeak ?? may(who, "dictations:create");
  // The AI is on and the person may use it (else this says no): the words are tidied.
  const ai = useQuery({
    queryKey: assistantKey,
    queryFn: async () => unwrap(await api.GET("/v1/assistant")),
    enabled: canSpeak,
    staleTime: 60_000,
    retry: false,
  });
  const [step, setStep] = useState<Step>(null);
  const latest = useRef(o); // the message as it is when the AI answers
  useLayoutEffect(() => { latest.current = o; }); // current as soon as the message is (see useSpokenNote)
  const current = useRef<string | null>(null); // the words being tidied (null: none, or given up)
  useEffect(() => () => { current.current = null; }, []);

  // Words kept as said before they were drawn into the message (the AI
  // failed at once): unmarked as soon as they are there.
  const unmarkWhenIn = useRef(new Set<string>());
  useEffect(() => {
    for (const id of unmarkWhenIn.current) {
      if (hasSpoken(o.html, id)) {
        unmarkWhenIn.current.delete(id);
        o.replace(unmarkSpoken(o.html, id));
        return; // the next render looks for any other
      }
    }
  }, [o]);

  const keepAsSaid = (id: string, why: string | null) => {
    if (current.current !== id) return;
    current.current = null;
    const html = latest.current.html;
    if (hasSpoken(html, id)) latest.current.replace(unmarkSpoken(html, id));
    else unmarkWhenIn.current.add(id);
    setStep(why ? { kind: "kept", why } : null);
  };

  const tidy = async (text: string, id: string, whole: boolean) => {
    const opts = latest.current;
    const gone = () => current.current !== id; // kept as said meanwhile, or the window closed
    try {
      // The sender's name is held back too: nothing goes before it is known (or cannot be).
      const signedIn = (me.data ?? (me.isError ? undefined : (await me.refetch()).data)) as Who;
      if (gone()) return;
      const names: Names = { ...opts.names, me: opts.names.me ?? signedIn?.user?.name };
      const held: Held = new Map();
      const mask = (s: string) => maskNumbers(maskText(s, held, names, { spoken: true }), held);
      const style = !whole ? "spoken_part" : hasSignature(opts.html) ? "spoken_signed" : "spoken";
      const body: Schemas["AssistantEmailRequest"] = { mode: "improve", style, recipient: opts.recipient, draft: mask(sentences(text)) };
      if (opts.subject.trim()) body.subject = mask(opts.subject);
      if (opts.applicationId) body.applicationId = opts.applicationId;
      const started = await throughTrouble(async () => unwrap(await api.POST("/v1/assistant/email-drafts", { body })), gone, START_MS);
      const ask = async () => unwrap(await api.GET("/v1/assistant/email-drafts/{draftId}", { params: { path: { draftId: started.id } } }));
      const written = await askUntil(ask, (d) => (d.status === "done" || d.status === "failed" ? d : undefined),
        { every: ASK_EVERY_MS, giveUpMs: TIDY_WAIT_MS, gone });
      if (written === "gone") return;
      if (written === "late") { keepAsSaid(id, "The AI took too long: kept as you said it."); return; }
      const d = written.got;
      if (d.status === "failed") { keepAsSaid(id, `The AI could not tidy it (${d.error ?? "no reason given"}): kept as you said it.`); return; }
      if (!d.body) { keepAsSaid(id, "The AI wrote nothing: kept as you said it."); return; }
      const now = latest.current;
      if (!hasSpoken(now.html, id)) { keepAsSaid(id, null); return; } // the words were taken out
      const spoken = unmarkSpoken(now.html, id);
      const tidied = putTidied(now.html, id, unmask(d.body, held, names), whole);
      current.current = null;
      now.replace(tidied);
      let subject: { was: string; set: string } | null = null;
      if (whole && !now.subject.trim() && d.subject && now.setSubject) {
        subject = { was: now.subject, set: unmaskSubject(d.subject, held, names) };
        now.setSubject(subject.set);
      }
      setStep({ kind: "tidied", spoken, tidied, subject });
    } catch (e) {
      keepAsSaid(id, `The AI could not tidy it (${e instanceof Error ? e.message : "it failed"}): kept as you said it.`);
    }
  };

  const onText = (text: string) => {
    if (!text.trim()) return;
    const tidyIt = !!ai.data?.enabled && current.current === null; // one at a time: more words while tidying go in as said
    if (!tidyIt) { o.insert(escapeHtml(text.trim()), true); return; }
    lastId += 1;
    const id = `s${String(lastId)}`;
    const whole = nothingWritten(o.html);
    current.current = id;
    o.insert(markSpoken(text, id), true);
    setStep({ kind: "tidying", id });
    void tidy(text, id, whole);
  };

  // The tidied email is kept once it is changed, its words or its look (Undo would lose the change).
  const shown = step?.kind === "tidied" && sameHtml(o.html) !== sameHtml(step.tidied) ? null : step;

  useHoldPage(step?.kind === "tidying" ? "The email is being written" : null); // going elsewhere keeps the page meanwhile
  const bar = !shown ? null : shown.kind === "tidying" ? (
    <p className="spoken-bar" role="status">
      <span className="spinner" aria-hidden="true" /> Tidying what you said…
      <button type="button" className="link" onClick={() => { keepAsSaid(shown.id, null); }}>Keep as said</button>
    </p>
  ) : shown.kind === "tidied" ? (
    <p className="spoken-bar done" role="status">
      <CheckIcon /> Tidied by AI
      <button type="button" className="link" onClick={() => {
        o.replace(shown.spoken);
        // The subject the AI gave goes too, unless it has been changed since.
        if (shown.subject && o.subject === shown.subject.set) o.setSubject?.(shown.subject.was);
        setStep(null);
      }}>Undo (as spoken)</button>
    </p>
  ) : (
    <p className="warning small" role="alert">{shown.why} <button type="button" className="link" onClick={() => { setStep(null); }}>OK</button></p>
  );

  return {
    mic: canSpeak ? <DictateButton what={o.what ?? "the message"} onText={onText} /> : null,
    bar,
    tidying: step?.kind === "tidying",
  };
}
