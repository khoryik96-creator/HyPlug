import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";

import { api, type Permission, unwrap } from "../../api/client";
import { readCompanyBenefits, readCompanyTerms, type ToRead } from "../../api/files";
import { companyKey } from "../../api/keys";
import { BolaBenefitsAsk, BolaNotBenefits } from "./BolaBenefitsAsk";
import { BolaReadingAnswer, readingKey } from "./BolaReadingAnswer";
import { type Place, placeNow } from "./bolaTimeline";
import { chosenBy, type Company } from "./benefitsCompany";
import { type Kind, KIND_NAME } from "./benefitsIntent";
import { saysCompany } from "./benefitsNames";
import { kindSaid, replyToAsk, saysYes } from "./benefitsReply";
import { isTextFile, maybeHis, spotFile, spotPaste, type Spotted, spotTyped } from "./benefitsSpot";
import { asBenefits, clientsNamed, headed, ownWord } from "./termsKinds";
import { spotTerms, spotTermsTyped } from "./termsSpot";
import { type Ask, companyFor, fileNames, findCompany, type Names, pasteNames, typedNames } from "./findBenefitsCompany";
import { onScreenPage } from "./bolaScreen";

// Bola reads a client's benefits (1.249.0) or its terms of business
// (1.270.0): the client's own text, pasted or typed into the chat, or a file
// dropped on Bola, read by the AI into the company's form. Bola asks first
// (1.256.0), and for which company; the recruiter confirms again at the end:
// "Review and save" opens the company's Benefits or Terms form filled in, and
// nothing is saved until they press Save there.

export type BenefitsTurn = {
  id: string; place: Place; said: string; chip: string; what: ToRead;
  /** Benefits, or terms of business; null: the file's name does not tell, so the card asks (unsure). */
  kind: Kind | null;
  /** ask: the card that asks first; other: a file that says it is something else; note: why nothing was read. */
  stage: "ask" | "other" | "reading" | "note";
  /** What "No, just chat" asks Bola: the words and the paste, once ("" for a file). */
  question: string; names: Names; unsure?: boolean; ask?: Ask;
  company?: Company; readingId?: string; note?: string;
};

const either = (kind: Kind | null) => (kind ? KIND_NAME[kind] : "benefits or terms of business");
const aiOff = (kind: Kind | null) => `The AI is off, so Bola cannot read ${either(kind)}: no AI provider is set up.`;
const role = (kind: Kind | null) => `Your role can't change a client's ${either(kind)}, so nothing was read.`;
const FILE_KINDS = "Bola reads PDF, Word, text files and pictures. For a spreadsheet, copy the cells and paste them here.";
const CHOOSE = "Choose the company first, or type its name.";
const CHOOSE_KIND = "Say what they are first: benefits, or terms of business.";
const sizeWords = (n: number) => `${n.toLocaleString("en")} characters`;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** The names found in words about terms, read as benefits are; first with their items as they stand when the client's own name may have such a word ("GHL Payment Services"). */
const namesIn = (find: (words: string) => Names, words: string): Names => ({ ...find(asBenefits(words)), ...(ownWord(words) ? { first: find(headed(words)) } : {}) });
/** With the client as the document itself names it, before the other names in its text. */
const orNamedIn = (text: string, names: Names): Names => ({ ...names, hints: [...clientsNamed(text), ...names.hints] });
const termsNames = (words: string, text: string) => orNamedIn(text, namesIn((w) => pasteNames(w, asBenefits(text)), words));

/**
 * The chat's benefits turns, and how pasted or typed text or a file starts
 * one: always with the card that asks. mayChange: the role may change a
 * client's benefits; without it there is no card and nothing is read.
 */
export function useBolaBenefits(enabled: boolean, askBola: (question: string) => void, mayChange: boolean) {
  const client = useQueryClient();
  const [turns, setShown] = useState<BenefitsTurn[]>([]);
  const now = useRef<BenefitsTurn[]>([]); // the same turns, for what ends later than the message it began with: a company or a kind chosen meanwhile stays
  const setTurns = useCallback((to: (ts: BenefitsTurn[]) => BenefitsTurn[]) => { now.current = to(now.current); setShown(now.current); }, []);
  const started = useRef(new Set<string>()); // turns read: a double click reads once
  const looks = useRef(new Map<string, number>()); // a turn's newest company search: an older one that ends later, or after No, does nothing
  const change = useCallback((id: string, to: Partial<BenefitsTurn>) => { setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, ...to } : t))); }, [setTurns]);
  const read = (asked: BenefitsTurn, company: Company) => {
    const turn = now.current.find((t) => t.id === asked.id) ?? asked, { kind } = turn;
    if (!kind) { change(turn.id, { ask: { ...(turn.ask ?? { choices: null, picked: null }), problem: CHOOSE_KIND } }); return; }
    if (started.current.has(turn.id)) return;
    started.current.add(turn.id);
    change(turn.id, { stage: "reading", company });
    (kind === "terms" ? readCompanyTerms : readCompanyBenefits)(company.id, turn.what).then((r) => {
      client.setQueryData(readingKey(company.id, kind, r.id), r);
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
  const add = (t: Pick<BenefitsTurn, "said" | "chip" | "what" | "kind" | "question" | "names"> & Partial<BenefitsTurn>) => {
    const turn: BenefitsTurn = { stage: "ask", ...t, id: `benefits-${String(Date.now())}-${String(Math.random()).slice(2, 6)}`, place: placeNow(client) };
    setTurns((ts) => [...ts, turn]);
    if (turn.stage === "ask" && !turn.ask) ask(turn);
  };
  /** The card; or without it, why not, for words that asked for one (told). False: an ordinary question. */
  const offer = (t: Parameters<typeof add>[0], told: boolean): boolean => {
    if (!mayChange && !told) return false;
    add(!mayChange ? { ...t, stage: "note", note: role(t.kind) } : enabled ? t : { ...t, stage: "note", note: aiOff(t.kind) });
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
    const names = pasteNames(words, text), named = saysCompany(names.said), spotted = spotPaste(words, text, named), terms = spotTerms(words, text, spotted.benefits);
    const turn = { said: words, chip: `Pasted: ${sizeWords(text.length)}`, what: { text }, question: `${words}\n\n${text}`.trim() };
    if (terms.terms) return offer({ ...turn, kind: "terms", names: termsNames(words, text) }, terms.told);
    return offerSpotted(named && maybeHis(words, text) ? { ...spotted, ifCompany: true } : spotted, { ...turn, kind: "benefits", names });
  };
  /** Benefits or terms typed (or said) in one message: false when it is an ordinary question. */
  const fromTyped = (words: string): boolean => {
    const spotted = spotTyped(words), terms = spotTermsTyped(words), turn = { said: words, chip: "", what: { text: words }, question: words };
    if (terms.terms && !spotted.benefits) return offer({ ...turn, kind: "terms", names: namesIn(typedNames, words) }, terms.told);
    return offerSpotted(spotted, { ...turn, kind: "benefits", names: typedNames(words) });
  };
  /** A file dropped on Bola (or a picture pasted): the card, unless its name, or a text file's words, say it is something else. */
  const fromFile = (file: File, how = "Dropped") => {
    const is = spotFile(file.name), kind = is === "benefits" || is === "terms" ? is : null;
    const names = (text = "") => (kind === "benefits" ? fileNames(file.name, text) : orNamedIn(text, namesIn((n) => fileNames(n, asBenefits(text)), file.name)));
    const turn = { said: "", chip: `${how}: ${file.name}`, what: { file }, kind, question: "", names: names(), unsure: !kind };
    if (mayChange && is === "unreadable") { add({ ...turn, stage: "note", note: FILE_KINDS }); return; }
    const notThese = (like: string) => { add({ ...turn, stage: "other", note: `${file.name} ${like}, not a client's benefits or terms of business, so nothing was read.` }); };
    if (!mayChange || !enabled) { offer(turn, true); return; }
    if (is === "other") { notThese("looks like a CV or a candidate's paper"); return; }
    if (!isTextFile(file.name)) { offer(turn, true); return; }
    file.slice(0, 64_000).text().then((text) => {
      const { benefits } = spotPaste("", text), reads = kind ?? (spotTerms("", text, benefits).terms ? "terms" : benefits ? "benefits" : null);
      if (!reads) { notThese("reads like something else"); return; }
      offer({ ...turn, kind: reads, unsure: false, names: names(text) }, true);
    }).catch(() => { offer(turn, true); }); // it could not be opened here: the recruiter knows what it is
  };
  /** Words sent while the card waits as the newest thing in the chat: yes, no or a company. False: an ordinary message. */
  const reply = (turn: BenefitsTurn, words: string): boolean => {
    if (turn.stage !== "ask") return false;
    const said = kindSaid(words), r = said ? (saysYes(words) ? { yes: true, name: "" } : null) : turn.kind === "benefits" ? replyToAsk(words) : replyToAsk(headed(words)) ?? replyToAsk(asBenefits(words));
    if (said) is(turn, said);
    if (said && !r) return true; // "terms of business", "no, its benefits": which they are, not yet to read them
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
  /** Which of the two they are, said or chosen on the card. */
  const is = (turn: BenefitsTurn, kind: Kind) => { change(turn.id, { kind, ...(turn.ask ? { ask: { ...turn.ask, problem: undefined } } : {}) }); };
  return {
    turns, fromPaste, fromTyped, fromFile, reply, read, decline, is,
    /** "It is a client's benefits" (or terms), of a file that said otherwise. */
    mean: (turn: BenefitsTurn, kind: Kind) => { change(turn.id, { unsure: false, kind }); ask(turn); },
    /** A company chosen on the card, from its list or searched for. */
    pick: (turn: BenefitsTurn, c: Company) => {
      const choices = turn.ask?.choices ?? [];
      newer(turn); // "yes, X" still being looked up no longer reads: this one was chosen after it
      change(turn.id, { ask: { ...turn.ask, problem: undefined, slip: undefined, choices: choices.some((x) => x.id === c.id) ? choices : [...choices, c], picked: c.id } });
    },
  };
}
export type BenefitsOn = ReturnType<typeof useBolaBenefits>;

/** One turn's answer: the question, why nothing was read, or what was read. */
export function BolaBenefitsAnswer({ turn, permissions, on, onReviewed }: { turn: BenefitsTurn; permissions: Permission[]; on: BenefitsOn; onReviewed: () => void }) {
  const { company, kind } = turn;
  if (turn.stage === "ask") return <BolaBenefitsAsk turn={turn} on={on} />;
  if (turn.stage === "other") return <BolaNotBenefits turn={turn} on={on} />;
  if (turn.stage === "note") return <p className="warning">{turn.note}</p>;
  if (!company || !kind || !turn.readingId) {
    return <p className="bola-typing" role="status"><span className="visually-hidden">Reading…</span><i /><i /><i /></p>;
  }
  return <BolaReadingAnswer kind={kind} company={company} readingId={turn.readingId} file={"file" in turn.what ? turn.what.file : undefined} permissions={permissions} onReviewed={onReviewed} />;
}
