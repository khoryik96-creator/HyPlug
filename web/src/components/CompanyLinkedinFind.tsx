// Add company: its LinkedIn page found from a name, beside the LinkedIn page
// box, as Leads › Find HR finds it (useLinkedinCompanySearch: the LinkedIn
// companion searches LinkedIn in the recruiter's own browser). Picking one of
// the companies found fills the box; without the companion a page is pasted.
import { useId, useState } from "react";

import { companionAtLeast, useCompanion } from "../companion";
import { ErrorMessage } from "./ErrorMessage";
import { type LinkedinCompanyFound, LinkedinFoundList, SEARCH_NEEDS, useLinkedinCompanySearch } from "./LinkedinPageFinder";

/** name: the company's name in the form, searched for until another is typed here; value: its LinkedIn page. */
export function CompanyLinkedinFind({ name, value, onPick, disabled = false }: {
  name: string; value: string; onPick: (company: LinkedinCompanyFound) => void; disabled?: boolean;
}) {
  const companion = useCompanion();
  const id = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const query = typed ?? name;
  const canSearch = companion.ready === true && companionAtLeast(companion.version, SEARCH_NEEDS);
  const { search, found } = useLinkedinCompanySearch(query);
  const find = () => { if (query.trim() && !search.isPending) search.mutate(); };
  return (
    <>
      <div className="field company-linkedin-find">
        {canSearch ? (
          <>
            <label htmlFor={id}>Find on LinkedIn</label>
            <div className="row tight">
              <input id={id} type="search" className="grow" placeholder="Company name, e.g. Meta" value={query} maxLength={200} disabled={disabled}
                onChange={(e) => { setTyped(e.target.value); }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); find(); } }} />
              <button type="button" className="doc-btn" disabled={disabled || search.isPending || !query.trim()} onClick={find}>
                {search.isPending ? "Finding…" : "Find"}
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="field-label">Find on LinkedIn</span>
            {companion.ready === null && <span className="muted small">Looking for the LinkedIn companion…</span>}
            {companion.ready === false && (
              <span className="muted small">
                Finding a company on LinkedIn needs the HyPlug LinkedIn companion in this browser. <a href="#/companion">Set it up</a>, or paste its LinkedIn page.
              </span>
            )}
            {companion.ready === true && (
              <span className="muted small">
                Finding a company on LinkedIn needs HyPlug LinkedIn companion {SEARCH_NEEDS} or later: <a href="#/companion">download it again</a>, or paste its LinkedIn page.
              </span>
            )}
          </>
        )}
      </div>
      {canSearch && (search.error || found) && (
        <div className="full company-linkedin-results">
          <ErrorMessage error={search.error} />
          {found?.length === 0 && <p className="muted small">LinkedIn found no company by this name. Paste its page instead.</p>}
          {found && found.length > 0 && (
            <>
              <p className="muted small">Found on LinkedIn for “{query.trim()}”: pick the right one.</p>
              <LinkedinFoundList found={found} value={value} disabled={disabled} onPick={onPick} />
            </>
          )}
        </div>
      )}
    </>
  );
}
