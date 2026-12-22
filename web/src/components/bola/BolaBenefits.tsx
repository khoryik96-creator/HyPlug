import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import { api, type Permission, unwrap } from "../../api/client";
import { keepCompanyDocument, readCompanyBenefits } from "../../api/files";
import { companyKey, fieldSettingsKey } from "../../api/keys";
import { goTo } from "../../leaveGuard";
import { AiError } from "../AiError";
import { companyDocumentsKey } from "../CompanyDocuments";
import { benefitsIntent, foundWords, namedClient } from "./benefitsIntent";
import { offerFill } from "./bolaFill";
import { onScreenPage } from "./bolaScreen";

// Bola reads a client's benefits (1.249.0): the client's own benefits text,
// pasted into the chat, or a file dropped on Bola on a company's page, read
// by the AI into the agency's benefits template. Bola offers, the recruiter
// confirms: "Review and save" opens the company's Benefits form filled in,
// and nothing is saved until they press Save there.

type Company = { id: string; name: string };
/** What was given to read: pasted text or a dropped file. */
type What = { text: string } | { file: File };
export type BenefitsTurn = {
  id: string; at: string; said: string; chip: string; what: What;
  stage: "confirm" | "choose" | "reading" | "note";
  company?: Company; choices?: Company[]; readingId?: string; note?: string;
};

export const AI_OFF_BENEFITS = "The AI is off, so Bola cannot read benefits: no AI provider is set up.";
const WHICH = "Which client are these benefits for? Open the company's page, or name it, e.g. “fill Northwind's benefits with this”.";
/** How long the chat waits for a reading before it stops asking. */
export const READING_PATIENCE_MS = 5 * 60_000;
const TOO_LONG = "Bola has been reading these benefits for five minutes and has not finished, so it has stopped waiting. Paste or drop them again to try once more.";
const sizeWords = (n: number) => `${n.toLocaleString("en")} characters`;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** The chat's benefits turns, and how pasted text or a dropped file starts one. */
export function useBolaBenefits(enabled: boolean, askBola: (question: string) => void) {
  const client = useQueryClient();
  const [turns, setTurns] = useState<BenefitsTurn[]>([]);
  const change = useCallback((id: string, to: Partial<BenefitsTurn>) => { setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, ...to } : t))); }, []);
  /** Not benefits after all (no such client, or "No"): the words and the paste go to Bola as a question, as before. */
  const handBack = (turn: BenefitsTurn) => {
    setTurns((ts) => ts.filter((t) => t.id !== turn.id));
    if ("text" in turn.what) askBola(`${turn.said}\n\n${turn.what.text}`.trim());
  };
  const read = useCallback((turn: BenefitsTurn, company: Company) => {
    change(turn.id, { stage: "reading", company, choices: undefined });
    if (!enabled) { change(turn.id, { stage: "note", note: AI_OFF_BENEFITS }); return; }
    readCompanyBenefits(company.id, turn.what).then((r) => {
      client.setQueryData(readingKey(company.id, r.id), r);
      change(turn.id, { readingId: r.id });
    }).catch((e: unknown) => { change(turn.id, { stage: "note", note: messageOf(e) }); });
  }, [client, change, enabled]);
  const companyNamed = useCallback(async (id: string): Promise<Company> => {
    const c = await client.query({ queryKey: companyKey(id),
      queryFn: async () => unwrap(await api.GET("/v1/companies/{companyId}", { params: { path: { companyId: id } } })) });
    return { id: c.id, name: c.name };
  }, [client]);
  const add = (t: Omit<BenefitsTurn, "id" | "at">) => {
    const turn = { ...t, id: `benefits-${String(Date.now())}-${String(Math.random()).slice(2, 6)}`, at: new Date().toISOString() };
    setTurns((ts) => [...ts, turn]);
    return turn;
  };
  /** Pasted text with the words typed: false when it is an ordinary question (the chat asks it). */
  const fromPaste = (words: string, text: string): boolean => {
    const intent = benefitsIntent(words, text);
    if (intent === "none") return false;
    const turn = add({ said: words, chip: `Pasted: ${sizeWords(text.length)}`, what: { text }, stage: "reading" });
    const page = onScreenPage();
    const named = namedClient(words);
    const go = (company: Company) => { if (intent === "read") read(turn, company); else change(turn.id, { stage: "confirm", company }); };
    void (async () => {
      try {
        if (named) {
          const found = unwrap(await api.GET("/v1/companies", { params: { query: { q: named, limit: 5 } } })).items;
          if (found.length === 1 && found[0]) { go({ id: found[0].id, name: found[0].name }); return; }
          if (found.length > 1) { change(turn.id, { stage: "choose", choices: found.map((c) => ({ id: c.id, name: c.name })) }); return; }
        }
        if (page?.type === "company") { go(await companyNamed(page.id)); return; }
        // No client to fill: words naming something else, or a paste with no words, are Bola's question; "fill these benefits" asks which client.
        if (named || intent === "ask") { handBack(turn); return; }
        change(turn.id, { stage: "note", note: WHICH });
      } catch (e) { change(turn.id, { stage: "note", note: messageOf(e) }); }
    })();
    return true;
  };
  /** A file dropped on Bola on a company's page: read at once as its benefits. */
  const fromFile = (file: File) => {
    const page = onScreenPage();
    if (page?.type !== "company") return;
    const turn = add({ said: "", chip: `Dropped: ${file.name}`, what: { file }, stage: "reading" });
    companyNamed(page.id).then((c) => { read(turn, c); }).catch((e: unknown) => { change(turn.id, { stage: "note", note: messageOf(e) }); });
  };
  return {
    turns, fromPaste, fromFile,
    confirm: (t: BenefitsTurn) => { if (t.company) read(t, t.company); },
    choose: (t: BenefitsTurn, c: Company) => { read(t, c); },
    decline: (t: BenefitsTurn) => { handBack(t); },
  };
}

export const readingKey = (companyId: string, id: string) => ["company", companyId, "benefits-reading", id] as const;

/** One benefits turn's answer: the question, the choice of client, or what was read. */
export function BolaBenefitsAnswer({ turn, permissions, on }: {
  turn: BenefitsTurn; permissions: Permission[]; on: ReturnType<typeof useBolaBenefits>;
}) {
  const { company } = turn;
  if (turn.stage === "note") return <p className="warning">{turn.note}</p>;
  if (turn.stage === "confirm" && company) {
    return (
      <div className="bola-offer">
        <p>Fill {company.name}&apos;s benefits with this?</p>
        <div className="row">
          <button type="button" onClick={() => { on.confirm(turn); }}>Yes, read them</button>
          <button type="button" className="link" onClick={() => { on.decline(turn); }}>No</button>
        </div>
      </div>
    );
  }
  if (turn.stage === "choose") {
    return (
      <div className="bola-found"><strong>Which client are these benefits for?</strong>
        <ul>{(turn.choices ?? []).map((c) => <li key={c.id}><button type="button" className="link" onClick={() => { on.choose(turn, c); }}>{c.name}</button></li>)}</ul>
      </div>
    );
  }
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
  const settings = useQuery({ queryKey: fieldSettingsKey, queryFn: async () => unwrap(await api.GET("/v1/settings/fields")), staleTime: 60_000 });
  const [kept, setKept] = useState<string | null>(null); // "keeping", "kept" or why not
  const r = reading.data;
  if (reading.error) return <p className="warning">{messageOf(reading.error)}</p>;
  if (gaveUp && (!r || r.status === "reading")) return <p className="warning">{TOO_LONG}</p>;
  if (!r || r.status === "reading") return <p className="bola-typing" role="status"><span className="visually-hidden">Reading…</span><i /><i /><i /></p>;
  if (r.status === "failed") return <p className="warning">Bola could not read these benefits: <AiError text={r.error} /></p>;
  const canSave = permissions.includes("companies:update");
  const labelOf = (list: string, key: string) => settings.data?.lists.find((l) => l.name === list)?.options.find((o) => o.key === key)?.label ?? key;
  const filled = [...r.benefits.map((b) => labelOf("company_benefits", b.key)), ...r.preOffer.map((s) => labelOf("pre_offer_process", s.key))];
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
