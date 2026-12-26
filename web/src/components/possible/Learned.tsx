// What possible candidates learned from the AI's scores (1.272.0, 1.273.0), never from
// what the team decides: a line over those the AI has not read yet, with what
// the AI listed the job asks for, and how it is going in Settings > AI provider.
import type { Schemas } from "../../api/client";

type Learning = Schemas["MatchLearning"];

const n = (v: number, one: string) => `${v.toLocaleString("en-GB")} ${one}${v === 1 ? "" : "s"}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** The least it learns from: as the server's learnMinJobs and learnMinReadings. */
const LEAST = { jobs: 8, scores: 100 };

/** Over the candidates the AI has not read, when they are in the learned order (they have a likely score):
 *  a job not compared yet, or by another meaning model, is still in the usual one. */
export function LearnedNote({ learning }: { learning?: Learning }) {
  if (!learning?.inUse) return null;
  return (
    <p className="muted small pc-learned">
      Ordered by the score the AI would likely give (~), learned from its {n(learning.scores, "score")} and reasons on {n(learning.jobs, "job")}.
    </p>
  );
}

/** What the AI listed the job asks for the first time it read it (1.275.0): every CV is compared with it for its likely score. */
export function KeyRequirements({ list }: { list?: string[] }) {
  if (!list?.length) return null;
  return (
    <div className="suggestion-words pc-key" role="group" aria-label="What the job asks for">
      <span className="muted small">This job asks for (as the AI read it):</span>
      {list.map((one) => <span key={one} className="word-chip">{one}</span>)}
    </div>
  );
}

/** Settings: what was learned, how good it is, and what is missing when it is not in use. */
export function LearningStatus({ learning }: { learning?: Learning }) {
  if (!learning) return null; // an API from before it
  const l = learning;
  const enough = l.jobs >= LEAST.jobs && l.scores >= LEAST.scores;
  return (
    <div className="ai-learning" role="group" aria-label="Learning from the AI’s scores">
      <h4>Learning from the AI’s scores</h4>
      <p className="muted small">
        Every night HyPlug learns from the scores the AI gave and its reasons, and remembers what the AI said about each person on
        other jobs. Candidates it has not read yet then come in the order it would likely score them, and say why, with people the usual
        search leaves out when they are likely a fit. This costs no AI use. It learns only from the AI, never from what your team decides.
      </p>
      {l.inUse && (
        <ul className="small">
          <li><strong>In use</strong>: learned from {n(l.scores, "score")} on {n(l.jobs, "job")}{l.learnedAt && <> on {day(l.learnedAt)}</>}</li>
          <li>Agrees with the AI on which of two candidates is better {l.agreement} times out of 100 (before: {l.before})</li>
          <li>Its likely scores are about {n(l.offBy, "point")} from the AI’s own</li>
        </ul>
      )}
      {!l.inUse && enough && (
        <p className="small"><strong>Not in use</strong>: after {n(l.scores, "score")} on {n(l.jobs, "job")} it is not better than the usual order yet. It tries again every night.</p>
      )}
      {!l.inUse && !enough && (
        <p className="small">
          <strong>Not in use yet</strong>: it needs at least {LEAST.scores} AI scores on {LEAST.jobs} jobs
          {l.learnedAt ? <> and has {n(l.scores, "score")} on {n(l.jobs, "job")}.</> : "."}
        </p>
      )}
    </div>
  );
}
