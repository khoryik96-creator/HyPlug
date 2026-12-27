import type { CandidateSearch } from "./useCandidateSearch";

/** How a search went: how many, in what order, and what to try when it found no one. */
export function SearchStatus({ search, beside = false }: {
  search: CandidateSearch;
  /** Over the list beside the CVs, which says the count and marks the words itself: only what is left to say is shown. */
  beside?: boolean;
}) {
  const { hits, folder, meaningText, bestFor, plainQ, terms, order } = search;
  const n = hits.length;
  const everyone = !search.q.trim() && !search.advanced && search.owners.length === 0;
  const first = meaningText ? "best match first" : bestFor ? `best for ${bestFor} first` : "";
  const count = `${String(n)}${search.hasMore ? "+" : ""} candidate${n === 1 ? "" : "s"}`;
  const says = [
    search.found && (n === 0
      ? (folder && everyone ? "Nothing in this folder yet: choose candidates under All candidates, then Add to folder (or drag them onto it)." : meaningText ? "No one matches by meaning." : "No candidates match.")
      : beside ? <>{first && capital(first)}<span className="visually-hidden"> {count}</span></> : `${count}${first && `, ${first}`}`),
    search.offerMeaning && <><button type="button" className="link small" onClick={() => { search.setByMeaning(true); }}>Search “{plainQ.trim()}” by meaning</button>: titles that differ, CVs without the words</>,
    !beside && search.advanced && terms.length > 0 && n > 0 && <><mark>marked</mark>: where their CV has {terms.join(", ")}</>,
    order !== null && order !== "newest" && <button type="button" className="link small" onClick={() => { search.sortList("newest"); }}>Back to newest first</button>,
  ].filter(Boolean);
  return <span role="status">{says.map((part, i) => <span key={i}>{i > 0 && !(beside && i === 1 && !first && n > 0) && " · "}{part}</span>)}</span>;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
