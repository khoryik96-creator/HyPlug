// Add company: its LinkedIn page found from a name, beside the LinkedIn page
// box, as Leads › Find HR finds it (useLinkedinCompanySearch: the LinkedIn
// companion searches LinkedIn in the recruiter's own browser). Picking one of
// the companies found fills the box. When LinkedIn cannot find it, takes long,
// or there is no companion, the form is filled in by hand (LinkedinByHand).
import { useEffect, useId, useRef, useState } from "react";

import { useCompanion } from "../companion";
import { companionLacks } from "./linkedin/byHandWords";
import { LinkedinByHand } from "./linkedin/LinkedinByHand";
import { companyPage } from "./linkedinCompany";
import { type LinkedinCompanyFound, LinkedinFoundList, SEARCH_NEEDS, useLinkedinCompanySearch } from "./LinkedinPageFinder";

/**
 * name: the company's name in the form, searched for until another is typed
 * here; value: its LinkedIn page. `first` (the job form's Add company): the
 * form's leading search bar, which searches the name once as it opens.
 * `top`: Add company's own form, where it leads the form on a row of its own.
 * onHand: gone on by hand, with the name looked for here (not typed twice).
 */
export function CompanyLinkedinFind({ name, value, onPick, onHand, disabled = false, first = false, top = false }: {
  name: string; value: string; onPick: (company: LinkedinCompanyFound) => void; onHand: (name: string) => void;
  disabled?: boolean; first?: boolean; top?: boolean;
}) {
  const companion = useCompanion();
  const id = useId();
  // Leading the form, it keeps the name it opened with: a pick renaming the company leaves what was found shown, to pick another.
  const [typed, setTyped] = useState<string | null>(first ? name : null);
  const query = typed ?? name;
  const lacks = companionLacks(companion, SEARCH_NEEDS);
  const canSearch = companion.ready === true && !lacks;
  const { search, found, why, stop, byHand } = useLinkedinCompanySearch(query);
  const [lookedFor, setLookedFor] = useState("");
  const find = () => {
    if (!query.trim() || search.isPending) return;
    setLookedFor(query);
    search.mutate();
  };
  // The form's name typed on while LinkedIn looks for it: the search goes on for the name it was given, in its box.
  if (typed === null && search.isPending && name !== lookedFor) setTyped(lookedFor);
  const label = first ? "Search LinkedIn for the company" : "Find on LinkedIn";
  // Searched once by itself, as soon as the companion answers.
  const searched = useRef(false);
  useEffect(() => {
    if (!first || !canSearch || searched.current) return;
    searched.current = true;
    find();
  }, [first, canSearch]); // eslint-disable-line react-hooks/exhaustive-deps -- once, with the name it opened with
  // Its page given by hand while LinkedIn looks for it: the search stops, so the companion is free to read that page.
  const page = companyPage(value);
  useEffect(() => { if (page) stop(); }, [page, stop]);
  // Once its page is there, how the search went no longer matters; a missing companion still does.
  const say = page && !lacks ? null : why(lacks);
  return (
    <>
      {(canSearch || companion.ready === null) && (
        <div className={`field company-linkedin-find${first ? " full company-linkedin-first" : top ? " full" : ""}`}>
          {canSearch ? (
            <>
              <label htmlFor={id}>{label}</label>
              <div className="row tight">
                <input id={id} type="search" className="grow" placeholder="Company name, e.g. Meta" value={query} maxLength={200} disabled={disabled}
                  onChange={(e) => { setTyped(e.target.value); }}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); find(); } }} />
                <button type="button" className={first ? "" : "doc-btn"} disabled={disabled || search.isPending || !query.trim()} onClick={find}>
                  {first ? (search.isPending ? "Searching…" : "Search") : search.isPending ? "Finding…" : "Find"}
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="field-label">{label}</span>
              <span className="muted small">Looking for the LinkedIn companion…</span>
            </>
          )}
        </div>
      )}
      <LinkedinByHand what="find" why={say} error={search.error} onHand={() => { byHand(); onHand(query.trim()); }} onStop={stop} onRetry={find} />
      {canSearch && found && found.length > 0 && (
        <div className="full company-linkedin-results">
          <p className="muted small">Found on LinkedIn for “{query.trim()}”: pick the right one.</p>
          <LinkedinFoundList found={found} value={value} disabled={disabled} onPick={onPick} />
        </div>
      )}
    </>
  );
}
