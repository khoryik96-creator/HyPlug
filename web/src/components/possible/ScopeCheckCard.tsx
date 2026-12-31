// The AI scope check beside a job's possible candidates: the AI reads the
// next 30, 100, 300 or 1,000 closest CVs against the job (and the calls chosen
// as its brief) and judges the work, not the title. Shows how many it has read,
// is reading, or could not read, how many it read before the brief changed, and
// how much of this month's AI limit is used.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { jobSuggestionsKey } from "../../api/keys";
import { SparkIcon } from "../ActionIcons";
import { aiUsageStatusKey } from "../AiLimitNotice";
import { ErrorMessage } from "../ErrorMessage";

type Count = Schemas["ScopeCheckRequest"]["count"];
export const SCOPE_COUNTS: Count[] = [30, 100, 300, 1000];

/** About how long the AI takes for that many: 20 a batch, about 35 seconds each. */
export function scopeMinutes(count: number): number {
  return Math.max(1, Math.round((Math.ceil(count / 20) * 35) / 60));
}

const n = (v: number) => v.toLocaleString("en-GB");

export function ScopeCheckCard({ jobId, progress, brief = false, old = 0 }: { jobId: string; progress: Schemas["ScopeCheckProgress"];
  /** The job has a brief, read with its description. */
  brief?: boolean;
  /** How many were read before that brief changed. */
  old?: number }) {
  const queryClient = useQueryClient();
  const [count, setCount] = useState<Count>(100);
  const usage = useQuery({
    queryKey: aiUsageStatusKey,
    queryFn: async () => {
      const s = unwrap(await api.GET("/v1/ai-usage/status"));
      return { ...s, featuresReached: Array.isArray(s.featuresReached) ? s.featuresReached : [] };
    },
  });
  const check = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/matches/scope-checks", { body: { jobId, count } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: jobSuggestionsKey(jobId) });
      await queryClient.invalidateQueries({ queryKey: aiUsageStatusKey });
    },
  });
  const waiting = progress.waiting > 0;
  const sent = check.data;
  return (
    <aside className="pc-scope" aria-label="AI scope check">
      <h3><SparkIcon /> AI scope check</h3>
      <p>Reads each CV against this job{brief && " and its brief,"} and judges the work, not the title.</p>
      {(progress.checked > 0 || waiting || progress.failed > 0) && (
        <p className="pc-progress" role="status">
          {progress.checked > 0 && <span>Checked: {n(progress.checked)}</span>}
          {old > 0 && <span>Before the job brief changed: {n(old)}</span>}
          {waiting && <span><span className="spinner" aria-hidden="true" /> Reading {n(progress.waiting)}…</span>}
          {progress.failed > 0 && <span className="pc-failed">{n(progress.failed)} the AI did not answer</span>}
        </p>
      )}
      <fieldset className="pc-counts">
        <legend>Check more</legend>
        <div>
          {SCOPE_COUNTS.map((c) => (
            <label key={c} className={c === count ? "on" : undefined}>
              <input type="radio" name={`scope-count-${jobId}`} value={c} checked={c === count} onChange={() => { setCount(c); }} />
              {n(c)}
            </label>
          ))}
        </div>
        <span className="pc-estimate">Next {n(count)}: about {scopeMinutes(count)} min</span>
      </fieldset>
      <button type="button" className="pc-go" aria-label={`Check the next ${n(count)} with AI`}
        disabled={check.isPending || waiting} title={waiting ? "Wait for this check to finish" : undefined}
        onClick={() => { check.mutate(); }}>
        <SparkIcon /> {n(count)}
      </button>
      {sent && !waiting && sent.sent === 0 && <p className="pc-note" role="status">Everyone found so far is checked.</p>}
      <ErrorMessage error={check.error} />
      {usage.data && <p className="pc-usage">This month’s AI use: {Math.round(usage.data.usedPercent)}% of the limit</p>}
    </aside>
  );
}
