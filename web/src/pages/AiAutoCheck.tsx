// Settings > AI provider: whether the AI checks each new CV against the open
// jobs (and each new job's top possible candidates) by itself, and the most
// pairs it checks in a day, so the monthly AI limit lasts (1.252.0); and what
// possible candidates learned from its scores (1.272.0).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { ErrorMessage } from "../components/ErrorMessage";
import { LearningStatus } from "../components/possible/Learned";

export const autoCheckKey = ["match-auto-check"] as const;

export function AiAutoCheck() {
  const state = useQuery({ queryKey: autoCheckKey, queryFn: async () => unwrap(await api.GET("/v1/matches/auto-check")) });
  const st = state.data;
  return (
    <section className="panel ai-auto" aria-label="Checking new CVs">
      <h3>Checking new CVs</h3>
      <ErrorMessage error={state.error} />
      {/* Starts again from what is saved each time it is saved. */}
      {st && <AutoCheckForm key={`${String(st.version)}-${String(st.enabled)}-${String(st.dailyPairs)}`} st={st} />}
      <LearningStatus learning={st?.learning} />
    </section>
  );
}

function AutoCheckForm({ st }: { st: Schemas["MatchAutoCheck"] }) {
  const queryClient = useQueryClient();
  const [enabled, setEnabled] = useState(st.enabled);
  const [pairs, setPairs] = useState(String(st.dailyPairs));
  const save = useMutation({
    mutationFn: async (body: Schemas["MatchAutoCheckUpdate"]) => unwrap(await api.PUT("/v1/matches/auto-check", { body })),
    onSuccess: (saved) => { queryClient.setQueryData(autoCheckKey, saved); },
    // Someone else saved first: show theirs.
    onError: async () => { await queryClient.invalidateQueries({ queryKey: autoCheckKey }); },
  });
  const changed = enabled !== st.enabled || pairs !== String(st.dailyPairs);
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      save.mutate({ enabled, dailyPairs: Number(pairs), version: st.version });
    }}>
      <label className="check-line">
        <input type="checkbox" checked={enabled} onChange={(e) => { setEnabled(e.target.checked); }} />
        Check new CVs against open jobs with the AI
      </label>
      <p className="muted small">
        Each new profile is read against its closest open jobs, and each new job against its top possible candidates.
        The AI’s score and reason show under the job’s possible candidates; strong fits come as match alerts.
        Salaries are never sent.
      </p>
      <div className="field ai-auto-cap">
        <label htmlFor="ai-auto-pairs">Most checks a day</label>
        <input id="ai-auto-pairs" type="number" min={0} max={5000} step={1} required disabled={!enabled}
          value={pairs} onChange={(e) => { setPairs(e.target.value); }} />
        <span className="muted small">{st.checkedToday.toLocaleString("en-GB")} checked in the last 24 hours</span>
      </div>
      {!st.aiOn && <p className="muted small" role="status">Nothing is checked until an AI provider is in use.</p>}
      <ErrorMessage error={save.error} />
      <div className="row">
        <button type="submit" className="primary" disabled={!changed || save.isPending}>Save</button>
      </div>
    </form>
  );
}
