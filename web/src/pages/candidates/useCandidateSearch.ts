// What the Candidates page looks for: the words typed (plain, boolean or by
// meaning), the filters, whose, the folder and the order, with the people
// found. Its two views, the table and the CVs, show the same search; in the
// CVs what is typed is looked for in the CVs' own words too, and marked there.
import { useInfiniteQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { candidatesKey } from "../../api/keys";
import { searchFromHash, useBolaAddress } from "../../components/bola/bolaFound";
import type { useCandidateColumns } from "../../components/candidateColumns";
import type { FolderView } from "../../components/folders/FolderView";
import { categoryLabel, useIndustries } from "../../components/IndustryPicker";
import { useOwners, useOwnersChip } from "../../components/OwnerFilter";
import { looksBoolean } from "../../components/search/BooleanSearchBox";
import { activeChips, type CandidateSort, countsSalary, EMPTY, isEmpty, loadSearch, nextPage, type PageAt, saveSearch, type SearchState, SORTABLE, toBody, wantsSalary } from "../../components/search/candidateSearch";
import type { Shown } from "../../components/list/views/views";
import type { FilterChip } from "../../components/search/ListFilters";
import { readingInterval, useMeaningMode, useMeaningOffer, useReadingTooLong } from "../../components/search/MeaningSearch";
import { runSearch } from "../../components/search/roleFit";
import { useDebounced } from "../../components/useDebounced";
import { hashParam } from "../../hashQuery";
import { wordsToMark } from "./wordsToMark";

export type Hit = Schemas["CandidateSearchHit"];
export type CandidateSearch = ReturnType<typeof useCandidateSearch>;

export function useCandidateSearch({ canSeeSalary, meId, folders, cols, inCvs }: {
  canSeeSalary: boolean; meId: string;
  folders: Pick<FolderView, "filter" | "ready" | "open">;
  cols: Pick<ReturnType<typeof useCandidateColumns>, "columns" | "ready" | "look">;
  /** The CVs are shown beside the list. */
  inCvs: boolean;
}) {
  const [q, setQ] = useState(() => hashParam("q")); // a search from the dashboard
  const said = useCallback((text: string) => { setQ((cur) => (cur.trim() ? `${cur.trim()} ${text}` : text)); }, []);
  const [owners, setOwners] = useOwners(); // whose: kept in the address
  // Bola's Open in search (1.250.0) gives its search in the address; a folder opened from Bola shows everyone in it.
  const [fromBola] = useState(() => searchFromHash(EMPTY));
  const [adv, setAdv] = useState<SearchState>(() => fromBola ?? (hashParam("folder") ? EMPTY : loadSearch()));
  useBolaAddress(setAdv);
  const folder = folders.filter;
  // Boolean rules typed in the search box (AND, OR, NOT, "…", word*) run the boolean search of CVs and profiles.
  // One search once typing pauses (not one per key, nor errors for a half-typed boolean).
  const typed = useDebounced(q, 350);
  // Search by meaning: the typed words are a role or the work, ranked by meaning (with the filters).
  // A search given in the address (a name, email or phone from the dashboard) is by words, this visit.
  const [byMeaning, setByMeaning] = useMeaningMode(hashParam("q") !== "" || fromBola !== null);
  const meaningText = byMeaning ? typed.trim() : "";
  const boolQ = !byMeaning && looksBoolean(typed);
  const rulesTyped = byMeaning && looksBoolean(q); // AND, OR, NOT or quotes, which a search by meaning does not read
  const effective: SearchState = boolQ ? { ...adv, boolean: adv.boolean.trim() ? `(${adv.boolean.trim()}) AND (${typed.trim()})` : typed.trim() } : adv;
  const plainQ = boolQ || byMeaning ? "" : typed;
  const wordsInCvs = inCvs && plainQ.trim() !== ""; // the search that reads the CVs too, and says which words to mark
  const advanced = meaningText !== "" || !isEmpty(effective) || wordsInCvs;
  const apply = (s: SearchState) => { setAdv(s); saveSearch(s); };
  // An order there is, by what they may see; else the newest first.
  const known = (v: string) => Object.values(SORTABLE).flatMap((s) => (s.salary && !canSeeSalary ? [] : [s.asc, s.desc])).find((s) => s === v) ?? "newest";
  const [sortBy, setSortBy] = useState<CandidateSort>(() => known(readSort()));
  // A search for a role (Bola's Open in search, 1.254.8) lists the best for it first; choosing an order puts the role aside.
  const role = meaningText ? "" : effective.role.trim();
  const orderBy = (v: CandidateSort) => { setSortBy(v); keepSort(v); };
  const sortList = (v: CandidateSort) => { orderBy(v); if (role) apply({ ...adv, role: "" }); };
  // A search by meaning is best match first: no order applies (the kept one is back with the words).
  const order = meaningText || role ? null : sortBy;
  const headed = role ? "newest" : order; // no column shows as sorted, each still sorts
  // Salaries only when shown: a salary column, or beside the CVs. A page with them, or sorted or
  // found by salary, is logged, so it is not fetched again just because the window got focus.
  const includeSalary = wantsSalary(canSeeSalary, cols.columns, inCvs);
  const list = useInfiniteQuery({
    queryKey: [...candidatesKey, plainQ, owners, sortBy, folder, includeSalary],
    enabled: !advanced && folders.ready && cols.ready, // the columns say whether salaries are shown
    refetchOnWindowFocus: !countsSalary(includeSalary, sortBy),
    initialPageParam: undefined as PageAt | undefined,
    queryFn: async ({ pageParam }) => {
      const query: { q?: string; owner?: string[]; sort?: CandidateSort; cursor?: string; offset?: number; folder?: string; includeSalary?: boolean } = {};
      if (includeSalary) query.includeSalary = true;
      if (plainQ.trim()) query.q = plainQ.trim();
      if (folder) query.folder = folder;
      if (owners.length > 0) query.owner = owners;
      if (sortBy !== "newest") query.sort = sortBy;
      if (pageParam?.cursor) query.cursor = pageParam.cursor;
      if (pageParam?.offset) query.offset = pageParam.offset;
      return unwrap(await api.GET("/v1/candidates", { params: { query } }));
    },
    getNextPageParam: nextPage,
  });
  const searchBody = (page?: PageAt) => ({
    ...(meaningText
      ? { ...toBody(effective, "", owners, undefined, "newest", folder), meaning: meaningText, limit: 100 }
      : toBody(effective, plainQ, owners, page, order ?? "newest", folder)),
    ...(wordsInCvs ? { qInCvs: true } : {}),
    ...(includeSalary ? { includeSalary: true } : {}),
  });
  const found = useInfiniteQuery({
    queryKey: [...candidatesKey, "search", plainQ, owners, effective, order, folder, meaningText, includeSalary, wordsInCvs],
    enabled: advanced && folders.ready && cols.ready,
    refetchOnWindowFocus: !role && !countsSalary(includeSalary, order, effective.salaryMax), // one ranked for a role stays in the order it was shown
    initialPageParam: undefined as PageAt | undefined,
    queryFn: ({ pageParam }) => runSearch(searchBody(pageParam)),
    getNextPageParam: nextPage,
    // While the meaning words are being read (a moment), ask again.
    refetchInterval: (query) => readingInterval(query.state.data?.pages[0]?.meaning?.status === "reading", query.state.dataUpdateCount),
  });
  const meaning = meaningText ? found.data?.pages[0]?.meaning : undefined;
  // The role the list was ranked for: none when the one in the address is no job title.
  const bestFor = role && found.data ? (found.data.pages[0]?.ranking?.role ?? "") : role;
  const tooLong = useReadingTooLong(meaning?.status === "reading", meaningText);
  const shownList = advanced ? found : list;
  const foundPages = found.data, listPages = list.data;
  const hits = useMemo(() => {
    const all: Hit[] = advanced
      ? (foundPages?.pages.flatMap((pg) => pg.items) ?? [])
      : (listPages?.pages.flatMap((pg) => pg.items.map((c) => ({ candidate: c, matchedIn: [], cvSnippet: null }))) ?? []);
    // A sorted list pages by position: if a record moved between pages, it is shown once.
    const shown = new Set<string>();
    return all.filter((h) => (shown.has(h.candidate.id) ? false : shown.add(h.candidate.id)));
  }, [advanced, foundPages, listPages]);
  const offerMeaning = useMeaningOffer(plainQ, shownList.data !== undefined && hits.length === 0); // words that found no one
  const terms = found.data?.pages[0]?.terms ?? [];
  const boolean = advanced ? effective.boolean.trim() : "";
  const industries = useIndustries();
  const ownerChip = useOwnersChip(owners, meId);
  const searchChips = activeChips(meaningText ? { ...adv, role: "" } : adv, (k) => cols.look.label("candidate_source", k), (k) => { const item = industries.data?.items.find((i) => i.id === k); return item && industries.data ? categoryLabel(item, industries.data.items) : k.startsWith("industry_") ? "Unavailable category" : k; });
  // The owner is chosen in the Filters panel too (1.198.0), and shows as a chip with the others.
  const chips: FilterChip[] = [
    ...(ownerChip ? [{ label: ownerChip, clear: () => { setOwners([]); } }] : []),
    ...searchChips.map((c) => ({ label: c.label, clear: () => { apply(c.clear(adv)); } })),
  ];
  const clearAll = () => { apply(EMPTY); setOwners([]); };
  /** What the list is narrowed to, as its views keep it; `show` brings such a one back. */
  const shown: Shown<SearchState> = { q, byMeaning, filters: adv, owners, folder: folder ?? null, sort: sortBy };
  const show = (s: Shown<SearchState>) => {
    setQ(s.q);
    if (s.q.trim()) setByMeaning(s.byMeaning); // no words: how the next are looked for stays as it was
    apply(canSeeSalary ? s.filters : { ...s.filters, salaryMax: "" });
    setOwners(s.owners);
    folders.open(s.folder);
    orderBy(known(s.sort));
  };
  // Pages of a search for a role are of one order: those shown before meaning had read it are read again first.
  const nextOf = () => { void (role && found.data?.pages[0]?.ranking?.meaning === "reading" ? found.refetch().then(() => found.fetchNextPage()) : shownList.fetchNextPage()); };

  return {
    q, setQ, said, owners, setOwners, adv, apply, folder,
    byMeaning, setByMeaning, meaningText, meaning, tooLong, rulesTyped,
    plainQ, advanced, terms, order, headed, sortList, bestFor, chips, clearAll, offerMeaning, shown, show,
    /** Looked for again (the reading by meaning failed or took too long). */
    again: () => { void found.refetch(); },
    /** Every search this one is not: a list starts again at its first person. */
    key: JSON.stringify([plainQ, owners, effective, sortBy, folder, meaningText]),
    hits,
    /** Nothing found or refused yet. */
    waiting: shownList.data === undefined ? !shownList.error : meaning?.status === "reading",
    found: shownList.data !== undefined && meaning?.status !== "reading",
    error: shownList.error,
    hasMore: shownList.hasNextPage, loadingMore: shownList.isFetchingNextPage, nextOf, searchBody,
    /** Why each was found names their level (a search by meaning for one). */
    showLevel: Boolean(meaning?.understood?.levelName),
    /** Their profile marks the words of a boolean search in their CV. */
    hl: boolean ? `?hl=${encodeURIComponent(boolean)}` : "",
    /** The words marked in the CV beside the list, as a boolean ("" for none). */
    marks: wordsInCvs ? wordsToMark(boolean, terms) : boolean,
  };
}

// The chosen order is kept on this device (a convenience only).
const SORT_KEY = "hiringplug.candidates.sort";
function readSort(): string { try { return window.localStorage.getItem(SORT_KEY) ?? ""; } catch { return ""; } }
function keepSort(v: CandidateSort) { try { window.localStorage.setItem(SORT_KEY, v); } catch { /* only a convenience */ } }
