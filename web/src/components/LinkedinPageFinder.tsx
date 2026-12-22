// A company's LinkedIn page, pasted or found from its name by the LinkedIn
// companion (its companySearch reads LinkedIn's company search in the
// recruiter's own browser). Picking one of the companies found fills the box.
import { useMutation } from "@tanstack/react-query";
import { useEffect, useId, useRef } from "react";

import { useCompanion } from "../companion";
import { companionLacks, type LinkedinWhy } from "./linkedin/byHandWords";
import { GIVE_UP_MS, useLinkedinAsk } from "./linkedin/linkedinAsk";
import { LinkedinByHand } from "./linkedin/LinkedinByHand";
import { companyPage } from "./linkedinCompany";

/** The companion version that finds a company's page from its name. */
export const SEARCH_NEEDS = "1.6.0";

export interface LinkedinCompanyFound { url: string; name: string; subtitle: string }

/** A company's name without case, punctuation or its legal words ("Maju Foods Sdn. Bhd." is "maju foods"). */
export const plainName = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")
  .replace(/\b(sdn|bhd|berhad|pte|pvt|ltd|limited|inc|plc|llc|corp|corporation|co|company|the|pt|tbk|gmbh)\b/g, " ").replace(/\s+/g, " ").trim();

/** The companion's search for companies by a name: up to five, each with its page (Leads › Find HR, Add company). */
export function useLinkedinCompanySearch(name: string) {
  // The search running in the companion stops when the box goes away or another starts (linkedinAsk.ts).
  const { ask, stop, slow, hand, byHand } = useLinkedinAsk(GIVE_UP_MS.search);
  const search = useMutation({
    mutationFn: async () => (await ask<{ companies: LinkedinCompanyFound[] }>("companySearch", { name: name.trim().slice(0, 200) }))?.companies ?? null,
  });
  // Another name: what was found for the last one goes (and a search for it still running stops).
  const { reset } = search;
  const searchedName = name.trim();
  const named = useRef(searchedName);
  useEffect(() => {
    if (named.current === searchedName) return;
    named.current = searchedName;
    stop();
    reset();
  }, [searchedName, stop, reset]);
  const found = search.data ?? undefined; // null: stopped
  /** Why the by-hand message shows (lacks: the companion is missing or too old); null when it has nothing to say. */
  const why = (lacks: LinkedinWhy | null): LinkedinWhy | null =>
    hand ? null : lacks ?? (slow ? "slow" : search.error ? "failed" : found?.length === 0 ? "none" : null);
  return { search, found, why, stop, byHand };
}

/** The companies found, to pick one of; the one chosen (value) is pressed. */
export function LinkedinFoundList({ found, value, disabled = false, onPick }: {
  found: LinkedinCompanyFound[]; value: string; disabled?: boolean; onPick: (company: LinkedinCompanyFound) => void;
}) {
  return (
    <ul className="linkedin-found" aria-label="Found on LinkedIn">
      {found.map((c) => {
        const chosen = companyPage(value) === c.url;
        return (
          <li key={c.url}>
            <button type="button" aria-pressed={chosen} disabled={disabled} onClick={() => { onPick(c); }}>
              <span className="linkedin-found-name">{c.name}</span>
              {c.subtitle && <span className="muted small">{c.subtitle}</span>}
            </button>
            <a className="muted small" href={c.url} target="_blank" rel="noreferrer" aria-label={`Open ${c.name} on LinkedIn`}>↗</a>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * auto (1.169.0): with no page yet, it is looked for at once, and the one company of the same name is chosen.
 * pageOnly: a form that asks for the page alone, so the way on by hand is pasting it.
 */
export function LinkedinPageFinder({ name, value, onChange, disabled = false, auto = false, pageOnly = false }: {
  name: string; value: string; onChange: (url: string) => void; disabled?: boolean; auto?: boolean; pageOnly?: boolean;
}) {
  const companion = useCompanion();
  const id = useId();
  const lacks = companionLacks(companion, SEARCH_NEEDS);
  const canSearch = companion.ready === true && !lacks;
  const { search, found, why, stop, byHand } = useLinkedinCompanySearch(name);
  const tried = useRef(false);
  useEffect(() => {
    if (!auto || tried.current || !canSearch || disabled || value.trim() || !name.trim()) return;
    tried.current = true;
    search.mutate(undefined, {
      onSuccess: (companies) => {
        const same = (companies ?? []).filter((c) => plainName(c.name) === plainName(name));
        const only = same.length === 1 ? same[0] : undefined;
        if (only) onChange(only.url);
      },
    });
  }, [auto, canSearch, disabled, value, name]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when it can
  const wrong = value.trim() !== "" && companyPage(value) === "";
  // A page there already: nothing more to look for, so nothing to say.
  const say = disabled || companyPage(value) ? null : why(lacks);
  return (
    <div className="linkedin-finder">
      <label className="finder-label" htmlFor={id}>LinkedIn page</label>
      <div className="row tight">
        <input id={id} className="grow" placeholder="linkedin.com/company/…" value={value} disabled={disabled} maxLength={300}
          aria-invalid={wrong || undefined}
          // Typed by hand: a search still running stops, so what it finds never replaces it.
          onChange={(e) => { stop(); onChange(e.target.value); }} />
        {canSearch && <button type="button" className="doc-btn" disabled={disabled || search.isPending || !name.trim()}
          onClick={() => { search.mutate(); }}>{search.isPending ? "Finding…" : "Find on LinkedIn"}</button>}
      </div>
      {wrong && <p className="warning small">That is not a LinkedIn company page (linkedin.com/company/…).</p>}
      <LinkedinByHand what="find" why={say} error={search.error} onHand={byHand} onStop={stop} onRetry={() => { search.mutate(); }}
        {...(pageOnly ? { button: "Paste its page", way: "You can paste its LinkedIn page instead." } : {})} />
      {found && found.length > 0 && (
        <LinkedinFoundList found={found} value={value} disabled={disabled} onPick={(c) => { onChange(c.url); }} />
      )}
    </div>
  );
}
