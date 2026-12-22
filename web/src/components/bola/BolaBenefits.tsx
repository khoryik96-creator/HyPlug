import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { api, type Permission, unwrap } from "../../api/client";
import { keepCompanyDocument, readCompanyBenefits } from "../../api/files";
import { companyKey } from "../../api/keys";
import { goTo } from "../../leaveGuard";
import { AiError } from "../AiError";
import { companyDocumentsKey } from "../CompanyDocuments";
import { useFieldSettings } from "../useFieldSettings";
import { BolaBenefitsAsk, BolaNotBenefits } from "./BolaBenefitsAsk";
import { type Place, placeNow } from "./bolaTimeline";
import { chosenBy, type Company } from "./benefitsCompany";
import { foundWords } from "./benefitsIntent";
import { saysCompany } from "./benefitsNames";
import { replyToAsk } from "./benefitsReply";
import { isTextFile, maybeHis, spotFile, spotPaste, type Spotted, spotTyped } from "./benefitsSpot";
import { type Ask, companyFor, fileNames, findCompany, type Names, pasteNames, typedNames } from "./findBenefitsCompany";
import { offerFill } from "./bolaFill";
import { onScreenPage } from "./bolaScreen";

// Bola reads a client's benefits (1.249.0): the client's own benefits text,
// pasted or typed into the chat, or a file dropped on Bola, read by the AI
// into the agency's benefits template. Bola asks first (1.256.0), and for
// which company; the recruiter confirms again at the end: "Review and save"
// opens the company's Benefits form filled in, and nothing is saved until
// they press Save there.

/** What was given to read: pasted or typed text, or a file. */
type What = { text: string } | { file: File };
export type BenefitsTurn = {
  id: string; place: Place; said: string; chip: string; what: What;
  /** ask: the card that asks first; other: a file that says it is something else; note: why nothing was read. */
  stage: "ask" | "other" | "reading" | "note";
  /** What "No, just chat" asks Bola: the words and the paste, once ("" for a file). */
  question: string; names: Names; unsure?: boolean; ask?: Ask;
  company?: Company; readingId?: string; note?: string;
};

export const AI_OFF_BENEFITS = "The AI is off, so Bola cannot read benefits: no AI provider is set up.";
const ROLE = "Your role can't change a client's benefits, so nothing was read.";
const FILE_KINDS = "Bola reads PDF, Word, text files and pictures. For a spreadsheet, copy the cells and paste them here.";
const CHOOSE = "Choose the company first, or type its name.";
/** How long the chat waits for a reading before it stops asking. */
export const READING_PATIENCE_MS = 5 * 60_000;
const TOO_LONG = "Bola has been reading these benefits for five minutes and has not finished, so it has stopped waiting. Paste or drop them again to try once more.";
const sizeWords = (n: number) => `${n.toLocaleString("en")} characters`;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/**
 * The chat's benefits turns, and how pasted or typed text or a file starts
 * one: always with the card that asks. mayChange: the role may change a
 * client's benefits; without it there is no card and nothing is read.
 */
export function useBolaBenefits(enabled: boolean, askBola: (question: string) => void, mayChange: boolean) {
  const client = useQueryClient();
  const [turns, setTurns] = useState<BenefitsTurn[]>([]);
  const started = useRef(new Set<string>()); // turns read: a double click reads once
  const looks = useRef(new Map<string, number>()); // a turn's newest company search: an older one that ends later, or after No, does nothing
  const change = useCallback((id: string, to: Partial<BenefitsTurn>) => { setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, ...to } : t))); }, []);
  const read = (turn: BenefitsTurn, company: Company) => {
    if (started.current.has(turn.id)) return;
    started.current.add(turn.id);
    change(turn.id, { stage: "reading", company });
    readCompanyBenefits(company.id, turn.what).then((r) => {
      client.setQueryData(readingKey(company.id, r.id), r);
      change(turn.id, { readingId: r.id });
    }).catch((e: unknown) => { change(turn.id, { stage: "note", note: messageOf(e) }); });
  };
  /** The company whose page is open, if any. */
  const pageCompany = async (): Promise<Company | undefined> => {
    const page = onScreenPage();
    if (page?.type !== "company") return undefined;
    const c = await client.query({ queryKey: companyKey(page.id),
      queryFn: async () => unwrap(await api.GET("/v1/companies/{companyId}", { params: { path: { companyId: page.id } } })) });
    return { id: c.id, name: c.name, detail: "the page you are on" };
  };
  const newer = (turn: BenefitsTurn) => {
    const n = (looks.current.get(turn.id) ?? 0) + 1;
    looks.current.set(turn.id, n);
    return n;
  };
  /** Looks for a turn's company; done gets what was found, unless a newer search of this turn has begun. */
  const look = (turn: BenefitsTurn, run: () => Promise<Ask>, done: (ask: Ask) => void) => {
    const n = newer(turn);
    run().catch((e: unknown): Ask => ({ choices: turn.ask?.choices ?? [], picked: turn.ask?.picked ?? null, problem: messageOf(e) }))
      .then((ask) => { if (looks.current.get(turn.id) === n) done(ask); }, () => undefined);
  };
  /** Shows the card, then the company once found. */
  const ask = (turn: BenefitsTurn) => {
    change(turn.id, { stage: "ask", note: undefined, ask: { choices: null, picked: null } });
    look(turn, async () => companyFor(turn.names, await pageCompany()), (found) => { change(turn.id, { ask: found }); });
  };
  const add = (t: Pick<BenefitsTurn, "said" | "chip" | "what" | "question" | "names"> & Partial<BenefitsTurn>) => {
    const turn: BenefitsTurn = { stage: "ask", ...t, id: `benefits-${String(Date.now())}-${String(Math.random()).slice(2, 6)}`, place: placeNow(client) };
    setTurns((ts) => [...ts, turn]);
    if (turn.stage === "ask" && !turn.ask) ask(turn);
  };
  /** The card; or without it, why not, for words that asked for one (told). False: an ordinary question. */
  const offer = (t: Parameters<typeof add>[0], told: boolean): boolean => {
    if (!mayChange && !told) return false;
    add(!mayChange ? { ...t, stage: "note", note: ROLE } : enabled ? t : { ...t, stage: "note", note: AI_OFF_BENEFITS });
    return true;
  };
  /** What Bola spotted: the card; for one person's package or a client's, only once a company is plainly named (the page open is not enough), else the question it is. */
  const offerSpotted = ({ benefits, told, ifCompany }: Spotted, t: Parameters<typeof add>[0]): boolean => {
    if (!benefits || !ifCompany || !mayChange || !enabled) return benefits && !(ifCompany && !mayChange) && offer(t, told);
    pageCompany().then((page) => companyFor(t.names, page)).then((found) => {
      if (found.clear && !found.named) add({ ...t, ask: found }); else askBola(t.question);
    }).catch(() => { add(t); }); // it could not be looked up: the card says why
    return true;
  };
  /** Pasted text with the words typed: false when it is an ordinary question (the chat asks it). */
  const fromPaste = (words: string, text: string): boolean => {
    const names = pasteNames(words, text), named = saysCompany(names.said), spotted = spotPaste(words, text, named);
    return offerSpotted(named && maybeHis(words, text) ? { ...spotted, ifCompany: true } : spotted, { said: words, chip: `Pasted: ${sizeWords(text.length)}`, what: { text },
      question: `${words}\n\n${text}`.trim(), names });
  };
  /** Benefits typed (or said) in one message: false when it is an ordinary question. */
  const fromTyped = (words: string): boolean => offerSpotted(spotTyped(words), { said: words, chip: "", what: { text: words }, question: words, names: typedNames(words) });
  /** A file dropped on Bola (or a picture pasted): the card, unless its name, or a text file's words, say it is something else. */
  const fromFile = (file: File, how = "Dropped") => {
    const kind = spotFile(file.name);
    const turn = { said: "", chip: `${how}: ${file.name}`, what: { file }, question: "", names: fileNames(file.name), unsure: kind !== "benefits" };
    if (mayChange && kind === "unreadable") { add({ ...turn, stage: "note", note: FILE_KINDS }); return; }
    const notThese = (like: string) => { add({ ...turn, stage: "other", note: `${file.name} ${like}, not a client's benefits, so nothing was read.` }); };
    if (!mayChange || !enabled) { offer(turn, true); return; }
    if (kind === "other") { notThese("looks like a CV or a candidate's paper"); return; }
    if (!isTextFile(file.name)) { offer(turn, true); return; }
    file.slice(0, 64_000).text().then((text) => {
      if (kind !== "benefits" && !spotPaste("", text).benefits) { notThese("reads like something else"); return; }
      offer({ ...turn, unsure: false, names: fileNames(file.name, text) }, true);
    }).catch(() => { offer(turn, true); }); // it could not be opened here: the recruiter knows what it is
  };
  /** Words sent while the card waits as the newest thing in the chat: yes, no or a company. False: an ordinary message. */
  const reply = (turn: BenefitsTurn, words: string): boolean => {
    const r = turn.stage === "ask" ? replyToAsk(words) : null;
    if (!r) return false;
    if (r.yes === false) { decline(turn); return true; }
    if (!r.name) {
      const picked = turn.ask?.choices?.find((c) => c.id === turn.ask?.picked);
      if (picked) read(turn, picked);
      else if (turn.ask?.choices) change(turn.id, { ask: { ...turn.ask, problem: CHOOSE } });
      return true;
    }
    look(turn, async () => {
      const choices = turn.ask?.choices ?? [], one = chosenBy(r.name, choices); // "the Singapore one"
      if (one) return { choices, picked: one.id };
      const m = await findCompany({ name: r.name, cue: "for" }, await pageCompany());
      if (m.sure) return { choices: m.choices, picked: m.picked, ...(m.slip ? { slip: r.name } : {}) };
      return r.yes ? { choices: turn.ask?.choices ?? m.choices, picked: null, named: r.name } : { choices: null, picked: null };
    }, (found) => {
      if (!found.choices) { // a name alone, and no such company: an ordinary question, and the card stays
        askBola(words);
        if (!turn.ask?.choices) ask(turn);
        return;
      }
      change(turn.id, { ask: found });
      const picked = found.choices.find((c) => c.id === found.picked);
      if (r.yes && picked && !found.problem && !found.slip) read(turn, picked); // a name spelt otherwise: asked again
    });
    return true;
  };
  /** No: the words and the paste go to Bola as a question, as they are; a file is left. */
  const decline = (turn: BenefitsTurn) => {
    newer(turn);
    setTurns((ts) => ts.filter((t) => t.id !== turn.id));
    if (turn.question) askBola(turn.question);
  };
  return {
    turns, fromPaste, fromTyped, fromFile, reply, read, decline,
    /** "It is a client's benefits", of a file that said otherwise. */
    mean: (turn: BenefitsTurn) => { change(turn.id, { unsure: false }); ask(turn); },
    /** A company chosen on the card, from its list or searched for. */
    pick: (turn: BenefitsTurn, c: Company) => {
      const choices = turn.ask?.choices ?? [];
      newer(turn); // "yes, X" still being looked up no longer reads: this one was chosen after it
      change(turn.id, { ask: { ...turn.ask, problem: undefined, slip: undefined, choices: choices.some((x) => x.id === c.id) ? choices : [...choices, c], picked: c.id } });
    },
  };
}
export type BenefitsOn = ReturnType<typeof useBolaBenefits>;

export const readingKey = (companyId: string, id: string) => ["company", companyId, "benefits-reading", id] as const;

/** One benefits turn's answer: the question, why nothing was read, or what was read. */
export function BolaBenefitsAnswer({ turn, permissions, on }: { turn: BenefitsTurn; permissions: Permission[]; on: BenefitsOn }) {
  const { company } = turn;
  if (turn.stage === "ask") return <BolaBenefitsAsk turn={turn} on={on} />;
  if (turn.stage === "other") return <BolaNotBenefits turn={turn} on={on} />;
  if (turn.stage === "note") return <p className="warning">{turn.note}</p>;
  if (!company || !turn.readingId) {
    return <p className="bola-typing" role="status"><span className="visually-hidden">Reading…</span><i /><i /><i /></p>;
  }
  return <ReadingAnswer company={company} readingId={turn.readingId} file={"file" in turn.what ? turn.what.file : undefined} permissions={permissions} />;
}

function ReadingAnswer({ company, readingId, file, permissions }: { company: Company; readingId: string; file?: File; permissions: Permission[] }) {
  const client = useQueryClient();
  // A reading is a minute or so; after a few, the chat stops asking (a job that died is ended failed by the server anyway).
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => { const t = setTimeout(() => { setGaveUp(true); }, READING_PATIENCE_MS); return () => { clearTimeout(t); }; }, []);
  const reading = useQuery({
    queryKey: readingKey(company.id, readingId),
    queryFn: async () => unwrap(await api.GET("/v1/companies/{companyId}/benefits/readings/{readingId}", { params: { path: { companyId: company.id, readingId } } })),
    refetchInterval: (q) => (q.state.data?.status === "reading" && !gaveUp ? 1000 : false),
  });
  const fs = useFieldSettings();
  const [kept, setKept] = useState<string | null>(null); // "keeping", "kept" or why not
  const r = reading.data;
  if (reading.error) return <p className="warning">{messageOf(reading.error)}</p>;
  if (gaveUp && (!r || r.status === "reading")) return <p className="warning">{TOO_LONG}</p>;
  if (!r || r.status === "reading") return <p className="bola-typing" role="status"><span className="visually-hidden">Reading…</span><i /><i /><i /></p>;
  if (r.status === "failed") return <p className="warning">Bola could not read these benefits: <AiError text={r.error} /></p>;
  const canSave = permissions.includes("companies:update");
  const filled = [...r.benefits.map((b) => fs.label("company_benefits", b.key)), ...r.preOffer.map((s) => fs.label("pre_offer_process", s.key))];
  const keep = () => {
    if (!file) return;
    setKept("keeping");
    keepCompanyDocument(company.id, "benefits", file)
      .then(() => { setKept("kept"); void client.invalidateQueries({ queryKey: companyDocumentsKey(company.id) }); })
      .catch((e: unknown) => { setKept(messageOf(e)); });
  };
  return (
    <div className="bola-benefits">
      <p><strong>{foundWords(r, company.name)}</strong></p>
      {filled.length > 0 && <p className="small">{filled.join(" · ")}</p>}
      {r.grades.length > 0 && <p className="small muted">Grades: {r.grades.join(" · ")}</p>}
      {r.notPlaced.length > 0 && (
        <div className="small"><span className="muted">Not placed (not saved anywhere):</span>
          <ul className="bola-not-placed">{r.notPlaced.map((n) => <li key={n}>{n}</li>)}</ul></div>
      )}
      <div className="row">
        {canSave && r.found > 0 && (
          <button type="button" onClick={() => { offerFill(r); goTo(`#/companies/${company.id}`); }}>Review and save</button>
        )}
        {canSave && file && kept !== "kept" && (
          <button type="button" className="secondary" disabled={kept === "keeping"} onClick={keep}>{kept === "keeping" ? "Keeping…" : "Also keep the file"}</button>
        )}
      </div>
      {!canSave && <p className="small muted">You can see what Bola read, but saving a client&apos;s benefits needs permission to edit companies.</p>}
      {kept === "kept" && <p className="small" role="status">Kept with {company.name}&apos;s benefits documents.</p>}
      {kept && kept !== "kept" && kept !== "keeping" && <p className="warning">{kept}</p>}
    </div>
  );
}
