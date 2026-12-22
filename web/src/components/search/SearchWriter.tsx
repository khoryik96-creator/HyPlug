// Say who you want (1.70.0): typed or said (the 🎤), the AI writes the
// search, a boolean and the filters, from the company's own lists; you
// check it, change it, then search. Undo puts back the search as it was.
// Amounts of money never reach the AI (HyPlug reads a salary cap itself).
import { useEffect, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { CheckIcon, SparkIcon } from "../ActionIcons";
import { AiError } from "../AiError";
import { sentence } from "../AiNotice";
import { AI_WAIT_MS } from "../aiEmail/AiEmailHelp";
import { DictationTextarea } from "../dictation/Dictate";
import { ErrorMessage } from "../ErrorMessage";
import { categoryLabel, useIndustries } from "../IndustryPicker";
import { useCan } from "../useCan";
import { useFieldSettings } from "../useFieldSettings";
import { useUsedValuesQuery } from "../useUsedValues";
import { fromWritten, type SearchState } from "./candidateSearch";

const ASK_EVERY_MS = 1500;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Each value once, as first written (the Settings list's spelling before a candidate's), at most 500, none longer than longest. */
function each(vs: string[], longest = 100): string[] {
  const seen = new Map<string, string>();
  for (const v of vs.map((x) => x.trim()).filter((x) => x && x.length <= longest)) if (!seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v);
  return [...seen.values()].slice(0, 500);
}

type Step = { kind: "writing" } | { kind: "written"; before: SearchState } | { kind: "failed"; why: string } | null;

export function SearchWriter({ draft, onWritten }: { draft: SearchState; onWritten: (s: SearchState) => void }) {
  const mayWrite = useCan("matching:create");
  const canSpeak = useCan("dictations:create");
  const { values: used, settled: usedIn } = useUsedValuesQuery();
  const industries = useIndustries();
  const fs = useFieldSettings();
  const [said, setSaid] = useState("");
  const [step, setStep] = useState<Step>(null);
  const [error, setError] = useState<unknown>(null);
  const latest = useRef(draft); // the search as it is when the answer comes (changed meanwhile, perhaps)
  useEffect(() => { latest.current = draft; }, [draft]);
  const gone = useRef(false); // closed (Advanced search shut): stop asking
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
  const closed = () => gone.current;
  if (!mayWrite) return null;
  // The AI chooses from the lists: asked once they are here, or not to be had (a role without settings:read: from what candidates have).
  const listsIn = (fs.loaded || fs.failed) && usedIn && !industries.isPending;

  // The dropdowns' choices: what the AI may pick from (industries by name).
  const items = industries.data?.items.filter((i) => !i.retired) ?? [];
  const options: Schemas["SearchWritingOptions"] = {
    specialization: each([...fs.options("specialization").map((o) => o.label), ...used.specializations]),
    skills: each([...fs.options("it_skill").map((o) => o.label), ...used.skills], 60),
    certifications: each([...fs.options("certification").map((o) => o.label), ...used.certifications]),
    industry: each(items.length ? items.map((i) => categoryLabel(i, items)) : used.industries),
  };
  const industryId = (name: string) => items.find((i) => categoryLabel(i, items).toLowerCase() === name.toLowerCase())?.id;

  const write = async () => {
    setError(null);
    setStep({ kind: "writing" });
    try {
      const started = unwrap(await api.POST("/v1/talent-searches/writings", { body: { said: said.trim(), options } }));
      const until = Date.now() + AI_WAIT_MS;
      for (;;) {
        if (Date.now() > until) { setStep({ kind: "failed", why: "The AI took too long: try again, or fill in the search yourself." }); return; }
        await wait(ASK_EVERY_MS);
        if (closed()) return;
        const w = unwrap(await api.GET("/v1/talent-searches/writings/{writingId}", { params: { path: { writingId: started.id } } }));
        if (w.status === "failed") { setStep({ kind: "failed", why: w.error ?? "The AI could not write the search." }); return; }
        if (closed()) return;
        if (w.status === "done" && w.search) {
          const before = latest.current; // Undo brings back what was there, changes made while waiting too
          onWritten(fromWritten(w.search, industryId, before));
          setStep({ kind: "written", before });
          return;
        }
      }
    } catch (e) {
      if (closed()) return;
      setError(e);
      setStep(null);
    }
  };

  const writing = step?.kind === "writing";
  return (
    <div className="search-writer">
      <label className="power-search-label" htmlFor="search-writer-said">Who are you looking for?</label>
      <DictationTextarea id="search-writer-said" rows={2} value={said} onValue={setSaid} dictate={canSpeak} what="who you want"
        maxLength={2000} readOnly={writing} placeholder="finance manager or head of finance, ACCA or CPA, manufacturing, in KL, not from audit firms…" />
      <div className="search-writer-row">
        <button type="button" className="search-writer-make" disabled={writing || !listsIn || said.trim().length < 2} onClick={() => { void write(); }}>
          <SparkIcon /> {writing ? "Writing the search…" : "Make the search"}
        </button>
        {step?.kind === "written" && (
          <span className="spoken-bar done" role="status">
            <CheckIcon /> Written by AI: check it, then search
            <button type="button" className="link" onClick={() => { onWritten(step.before); setStep(null); }}>Undo</button>
          </span>
        )}
      </div>
      {step?.kind === "failed" && <p className="warning small" role="alert"><AiError text={sentence(step.why)} /></p>}
      <ErrorMessage error={error} />
    </div>
  );
}
