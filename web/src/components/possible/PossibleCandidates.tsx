import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../../api/client";
import { applicationsKey, jobSuggestionsKey } from "../../api/keys";
import { ErrorMessage } from "../ErrorMessage";
import { READING_POLLS, readingInterval } from "../search/MeaningSearch";
import { AddAllFits } from "./AddAllFits";
import { useCallAgainAsked } from "./callAgain";
import { KeyRequirements, LearnedNote } from "./Learned";
import { DismissedRow, PossibleRow } from "./PossibleRow";
import { ScopeCheckCard } from "./ScopeCheckCard";
import "./possible.css";

export { Highlighted, matchedWords, tidySnippet } from "./snippets";

type Tab = "strong" | "possible" | "weak" | "unchecked" | "again" | "dismissed";
const TABS: { key: Tab; label: string }[] = [
  { key: "strong", label: "AI says fits" },
  { key: "possible", label: "Partly" },
  { key: "weak", label: "Weak" },
  { key: "unchecked", label: "Not checked yet" },
  { key: "again", label: "Worth a call again" },
  { key: "dismissed", label: "Not for this job" },
];

const tabOf = (s: Schemas["MatchSuggestion"]): Tab => s.scope?.verdict ?? "unchecked";

/** Below this AI score someone is not a fit: folded away under the tabs, with the AI's reason. */
export const NOT_A_FIT = 40;
const notAFit = (s: Schemas["MatchSuggestion"]) => s.scope != null && s.scope.fit < NOT_A_FIT;

const NO_CHECK: Schemas["ScopeCheckProgress"] = { checked: 0, waiting: 0, failed: 0 };

/** The scope check's progress, which an API from before it does not send. */
const sentProgress = (d: { scopeCheck?: Schemas["ScopeCheckProgress"] }): Schemas["ScopeCheckProgress"] | undefined => d.scopeCheck;

/** While the AI scope check reads CVs, how often to ask how far it is. */
const SCOPE_POLL_MS = 5000;

/**
 * Possible candidates for a job: people not on it whose work matches the job
 * by meaning (its title and what its description asks for, read as a
 * recruiter reads them, whatever their titles and CVs say), and those whose
 * CVs share the most words with the job's text. The AI scope check reads the
 * closest CVs against the job and sorts them by what it judged (those it
 * scored under 40 fold away as not a fit, with its reason); those it has not
 * read come in the order learned from its scores (1.272.0); someone marked
 * not for this job leaves the list until put back; a past rejection by this
 * job's client shows. Added to the job, they are scored like everyone else.
 * Those of them worth a call again, and more of them further down the job's
 * best matches, have a tab of their own (1.278.0), which Today opens it at.
 * Folded under the pipeline.
 */
export function PossibleCandidates({ jobId, permissions }: { jobId: string; permissions: Permission[] }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Tab | null>(null);
  const allowed = ["matching:read", "candidates:read", "documents:read", "pipeline:read"].every((p) => permissions.includes(p as Permission));
  const canMark = permissions.includes("matching:create");
  const canAdd = permissions.includes("pipeline:update");
  const stillChecking = useRef(0); // the latest answer that had the AI still reading CVs
  const fold = useRef<HTMLDetailsElement>(null);
  const goThere = useRef(false); // asked to show those worth a call again, and the list is still to come
  useCallAgainAsked(useCallback(() => {
    setPicked("again");
    setOpen(true);
    goThere.current = true;
    if (!fold.current) return;
    fold.current.open = true;
    fold.current.scrollIntoView({ block: "start" });
  }, []));
  const list = useQuery({
    queryKey: jobSuggestionsKey(jobId),
    queryFn: async () => {
      const d = unwrap(await api.GET("/v1/matches/suggestions", { params: { query: { jobId } } }));
      // An API from before the scope check (mid-update) sends neither.
      return { ...d, dismissed: Array.isArray(d.dismissed) ? d.dismissed : [], scopeCheck: sentProgress(d) ?? NO_CHECK };
    },
    enabled: allowed,
    // While the job is being read by meaning (a moment), or the AI scope check
    // is reading CVs, ask again: only while the list is open, and not for
    // ever (the AI worker may be down: a check gives up after a while). Once
    // more after the AI's last answer: everyone is compared with what it said
    // a moment later.
    refetchInterval: (query) => {
      if (!open) return false;
      const d = query.state.data;
      const answers = query.state.dataUpdateCount;
      const reading = readingInterval(d?.meaning?.status === "reading", answers);
      if ((d?.scopeCheck.waiting ?? 0) > 0) stillChecking.current = answers;
      const justDone = stillChecking.current > 0 && answers <= stillChecking.current + 1;
      return reading || (justDone ? SCOPE_POLL_MS : false);
    },
  });
  const loaded = list.data !== undefined;
  useEffect(() => { // now that it has its height
    if (!loaded || !goThere.current || !fold.current) return;
    goThere.current = false;
    fold.current.scrollIntoView({ block: "start" });
  }, [loaded]);
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: jobSuggestionsKey(jobId) });
  };
  const add = useMutation({
    mutationFn: async (candidateId: string) =>
      unwrap(await api.POST("/v1/jobs/{jobId}/applications", { params: { path: { jobId } }, body: { candidateId } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: applicationsKey });
      await refresh();
    },
  });
  const dismiss = useMutation({
    mutationFn: async ({ candidateId, reason }: { candidateId: string; reason: string }) => {
      unwrap(await api.PUT("/v1/matches/dismissals", { body: { jobId, candidateId, reason: reason || null } }));
    },
    onSuccess: refresh,
  });
  const undo = useMutation({
    mutationFn: async (candidateId: string) => {
      unwrap(await api.DELETE("/v1/matches/dismissals", { params: { query: { jobId, candidateId } } }));
    },
    onSuccess: refresh,
  });
  if (!allowed) return null;
  const data = list.data;
  const noText = data?.needsText === true;
  const found = data?.items;
  const dismissed = data?.dismissed ?? [];
  const meaning = data?.meaning;
  const showLevel = Boolean(meaning?.understood?.levelName);
  const listed = (found ?? []).filter((s) => !notAFit(s));
  const unfit = (found ?? []).filter(notAFit);
  const again = [...listed.filter((s) => s.again), ...(data?.callAgain ?? [])];
  const counts: Record<Tab, number> = { strong: 0, possible: 0, weak: 0, unchecked: 0, again: again.length, dismissed: dismissed.length };
  for (const s of listed) counts[tabOf(s)]++;
  const shown = TABS.filter((t) => counts[t.key] > 0);
  // The tab picked, else the best one there is.
  const tab: Tab = picked && counts[picked] > 0 ? picked : (shown[0]?.key ?? "unchecked");
  const rows = tab === "again" ? again : listed.filter((s) => tabOf(s) === tab);
  const busy = add.isPending || dismiss.isPending || undo.isPending;
  return (
    <details className="fold pc-fold" aria-label="Possible candidates" ref={fold} onToggle={(e) => {
      const nowOpen = e.currentTarget.open;
      setOpen(nowOpen);
      if (nowOpen && (data?.meaning?.status === "reading" || (data?.scopeCheck.waiting ?? 0) > 0)) void list.refetch();
    }}>
      <summary>
        <span className="fold-title">Possible candidates</span>
        {found && !noText && <span className="count-chip">{String(found.length)}</span>}
      </summary>
      {noText && <p className="muted">Add a description or an ad to find matches.</p>}
      {meaning?.status === "reading" && (
        <p className="meaning-banner" role="status">
          <span className="spinner" aria-hidden="true" /> Reading the job the way a recruiter would… meanwhile, CVs with its words.
          {(queryClient.getQueryState(jobSuggestionsKey(jobId))?.dataUpdateCount ?? 0) > READING_POLLS && <> This is taking longer than usual: is the AI worker running?{" "}
            <button type="button" className="link" onClick={() => { void list.refetch(); }}>Check again</button></>}
        </p>
      )}
      {meaning?.status === "unavailable" && <p className="muted small">Matching by meaning is not set up on this server: CVs with the job’s words only.</p>}
      <ErrorMessage error={list.error ?? add.error ?? dismiss.error ?? undo.error} />
      {data && !noText && (
        <div className="pc-layout">
          <div className="pc-main">
            {shown.length > 1 && (
              <div role="tablist" aria-label="Which possible candidates" className="pc-tabs">
                {shown.map((t) => (
                  <button key={t.key} type="button" role="tab" aria-selected={t.key === tab} onClick={() => { setPicked(t.key); }}>
                    {t.label} · {counts[t.key]}
                  </button>
                ))}
              </div>
            )}
            {found?.length === 0 && shown.length === 0 && meaning?.status !== "reading" && <p className="muted">No one matches yet.</p>}
            {/* Kept while on another tab: once added, the fits leave the list, and the line says how it went. */}
            {canAdd && <AddAllFits jobId={jobId} candidateIds={tab === "strong" ? rows.map((s) => s.candidateId) : []} onAdded={refresh} />}
            {tab === "unchecked" && rows.some((s) => s.expected != null) && (
              <>
                <LearnedNote learning={data.learning} />
                <KeyRequirements list={data.keyRequirements} />
              </>
            )}
            {tab === "again" && <p className="muted small pc-learned">People already in HyPlug who fit this job and may be ready to move: 2 years or more in the same
              role, or marked Looking out, and nobody in touch for 6 months.</p>}
            <ul className="pc-list scroll-box" role={shown.length > 1 ? "tabpanel" : undefined}
              aria-label={shown.length > 1 ? TABS.find((t) => t.key === tab)?.label : undefined}>
              {tab === "dismissed"
                ? dismissed.map((d) => (
                  <DismissedRow key={d.candidateId} d={d} canUndo={canMark} busy={busy} onUndo={() => { undo.mutate(d.candidateId); }} />
                ))
                : rows.map((s) => (
                  <PossibleRow key={s.candidateId} s={s} showLevel={showLevel} busy={busy}
                    canAdd={canAdd} canMark={canMark} inAgain={tab === "again"}
                    onAdd={() => { add.mutate(s.candidateId); }}
                    onNotForThis={(reason) => { dismiss.mutate({ candidateId: s.candidateId, reason }); }} />
                ))}
            </ul>
            {unfit.length > 0 && (
              <details className="pc-unfit">
                <summary>Not a fit ({unfit.length})</summary>
                <ul className="pc-list" aria-label="Not a fit">
                  {unfit.map((s) => (
                    <PossibleRow key={s.candidateId} s={s} showLevel={showLevel} busy={busy}
                      canAdd={canAdd} canMark={canMark}
                      onAdd={() => { add.mutate(s.candidateId); }}
                      onNotForThis={(reason) => { dismiss.mutate({ candidateId: s.candidateId, reason }); }} />
                  ))}
                </ul>
              </details>
            )}
          </div>
          {canMark && <ScopeCheckCard jobId={jobId} progress={data.scopeCheck} />}
        </div>
      )}
    </details>
  );
}
