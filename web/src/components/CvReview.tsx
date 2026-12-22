import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { api, type Candidate, type Schemas, unwrap } from "../api/client";
import { candidateKey } from "../api/keys";
import { RefreshIcon } from "./ActionIcons";
import { applyBody, historyFromProfile, newSkills, pickedOnProfile, type SuggestionKey, suggestions, unlistedSkills, withReadings } from "./cvSuggestions";
import { ReadWrong, sendUnticked, TwoWayDetail } from "./CvReadingFeedback";
import { ErrorMessage } from "./ErrorMessage";
import { fieldErrors, refusedValues } from "./forms";
import { DuplicateEmail } from "./DuplicateEmail";
import { CvFieldSuggestions } from "./CvFieldSuggestions";
import { SaveError } from "./SaveError";
import { useFieldSettings } from "./useFieldSettings";
import { keepSaved } from "../api/keepSaved";

/**
 * Details read from a CV, next to what the profile has now, a card each (a
 * click anywhere on it ticks it), with Select all and Unselect all. The
 * recruiter ticks what to use; empty profile fields are ticked by default,
 * filled ones never are. Each value shows the CV text it came from.
 */
/**
 * canMerge: an email another candidate has offers to merge this one into
 * them. canFlag: "This was read wrong" is offered.
 */
export function CvReview({ documentId, candidate, onDone, onReread, canMerge = false, canFlag = false }: {
  documentId: string; candidate: Candidate; onDone: () => void; onReread?: () => void; canMerge?: boolean; canFlag?: boolean;
}) {
  const doc = useQuery({
    queryKey: ["document", documentId],
    queryFn: async () => unwrap(await api.GET("/v1/documents/{documentId}", { params: { path: { documentId } } })),
    refetchOnMount: "always",
  });
  const profile = doc.data?.parsedProfile;
  const fs = useFieldSettings();
  if (doc.error) return <ErrorMessage error={doc.error} />;
  // The details as read now: a copy cached before "Read again" would offer the old ones (the review keeps what it opened with).
  // The skills offered are the company's (its IT skills list), so its list is loaded first.
  // A role refused the company's lists (no settings:read) reviews without it, never Loading… for ever: every skill the
  // CV says is offered (HyPlug has no list of its own), and the server says which are not in the list.
  if (!doc.data || !doc.isFetchedAfterMount || !(fs.loaded || fs.failed)) return <p className="muted">Loading…</p>;
  if (!profile) return <p className="muted">No details were read from this CV.</p>;
  const skillList = fs.loaded ? fs.options("it_skill").map((o) => o.label) : undefined;
  const flag = canFlag ? <ReadWrong documentId={documentId} flagged={doc.data.readWrong === true} /> : null;
  return <Review documentId={documentId} profile={profile} candidate={candidate} skillList={skillList} onDone={onDone} onReread={onReread} canMerge={canMerge} flag={flag} />;
}

/** A skill as the server compares it: its spaces squeezed, ignoring case. */
const asWord = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();

const ANSWERABLE: readonly string[] = ["currentTitle", "currentCompany", "industry", "location", "phone"] satisfies Schemas["CvSuggestionField"][];
const isAnswerable = (key: SuggestionKey): key is Schemas["CvSuggestionField"] => ANSWERABLE.includes(key);

function Review({ documentId, profile, candidate, skillList, onDone, onReread, canMerge, flag }: {
  documentId: string; profile: Schemas["ParsedProfile"]; candidate: Candidate; skillList: string[] | undefined; onDone: () => void; onReread?: () => void;
  canMerge: boolean; flag: ReactNode;
}) {
  const queryClient = useQueryClient();
  // Captured when the review opens: a background refresh must not change what is offered.
  // Only an answer to what the CV says, given here, moves the candidate on (their own change).
  const [opened, setOpened] = useState(() => ({
    candidate, rows: suggestions(profile, candidate), skills: newSkills(profile, candidate, skillList),
    unlisted: skillList ? unlistedSkills(profile, skillList) : [], listRead: skillList !== undefined,
  }));
  const [ticked, setTicked] = useState(() => new Set(opened.rows.filter((r) => r.checked).map((r) => r.key)));
  const [skills, setSkills] = useState(() => new Set(opened.skills.map((s) => s.value)));
  // Fields read two ways whose AI reading is chosen (the rules' otherwise).
  const [picked, setPicked] = useState(() => pickedOnProfile(opened.rows));
  // Choosing one of a field's two readings ticks it.
  const pick = (key: SuggestionKey, ai: boolean) => {
    const next = new Set(picked);
    if (ai) next.add(key);
    else next.delete(key);
    setPicked(next);
    setTicked(new Set([...ticked, key]));
  };
  // What the CV says, answered here: the details are saved on top of it, and its row says what the profile has now.
  const answered = (saved: Candidate) => {
    setOpened((o) => ({ ...o, candidate: saved,
      rows: o.rows.map((r) => (isAnswerable(r.key) ? { ...r, current: saved[r.key] ?? null } : r)) }));
  };
  const toggle = <T,>(set: Set<T>, value: T) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  };

  const cvHistory = historyFromProfile(profile);
  const hasHistory = cvHistory.experience.length + cvHistory.education.length > 0;
  const profileHasHistory = opened.candidate.experience.length + opened.candidate.education.length > 0;
  // Ticked by default only when the profile has no history: never replaced unasked.
  const [useHistory, setUseHistory] = useState(() => hasHistory && !profileHasHistory);

  const apply = useMutation({
    mutationFn: async () => {
      let saved = opened.candidate;
      if (ticked.size > 0 || skills.size > 0) {
        saved = unwrap(
          await api.PATCH("/v1/candidates/{candidateId}", {
            params: { path: { candidateId: candidate.id } },
            body: applyBody(withReadings(profile, picked), opened.candidate, ticked, [...skills]),
          }),
        );
      }
      if (useHistory) {
        saved = unwrap(
          await api.PUT("/v1/candidates/{candidateId}/history", {
            params: { path: { candidateId: candidate.id } },
            body: { version: saved.version, ...cvHistory },
          }),
        );
      }
      // The details ticked for the recruiter that they unticked: kept as corrections of the reading.
      await sendUnticked(documentId, opened.rows.filter((r) => r.checked && !ticked.has(r.key)).map((r) => r.key));
      return saved;
    },
    onSuccess: (saved) => {
      void keepSaved(queryClient, candidateKey(saved.id), saved);
      onDone();
    },
    onError: (error) => {
      // Skills the server says are not in the company's list (it names every one) are offered no more: the rest saves
      // on the next press.
      const out = new Set(refusedValues(error, "skills").map(asWord));
      const refused = (value: string) => out.has(asWord(value));
      if (out.size > 0) {
        setOpened((o) => ({ ...o, listRead: true, skills: o.skills.filter((s) => !refused(s.value)),
          unlisted: [...o.unlisted, ...o.skills.map((s) => s.value).filter(refused)] }));
        setSkills((had) => new Set([...had].filter((v) => !refused(v))));
      }
      // A partial save (details saved, history refused) still changed the profile.
      return queryClient.invalidateQueries({ queryKey: candidateKey(candidate.id) });
    },
  });
  const takenOut = refusedValues(apply.error, "skills");
  const onlySkills = takenOut.length > 0 && Object.keys(fieldErrors(apply.error)).every((f) => f === "skills");
  const count = ticked.size + skills.size + (useHistory ? 1 : 0);
  const total = opened.rows.length + opened.skills.length + (hasHistory ? 1 : 0);
  const nothing = count === 0;
  const all = (on: boolean) => {
    setTicked(new Set(on ? opened.rows.map((r) => r.key) : []));
    setSkills(new Set(on ? opened.skills.map((s) => s.value) : []));
    setUseHistory(on && hasHistory);
  };
  const jobs = profile.experience.length;
  const schools = profile.education.length;
  const historySize = [jobs > 0 ? `${String(jobs)} job${jobs === 1 ? "" : "s"}` : "", schools > 0 ? `${String(schools)} qualification${schools === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ");

  return (
    <section className="panel cv-review" aria-label="Details from this CV">
      <div className="row spread">
        <h4>Details from this CV</h4>
        {total > 0 && <span className="muted small" role="status">{count} of {total} ticked</span>}
      </div>
      {total > 1 && (
        <div className="row cv-review-all">
          <button type="button" className="doc-btn" onClick={() => { all(true); }}>Select all</button>
          <button type="button" className="doc-btn" onClick={() => { all(false); }}>Unselect all</button>
        </div>
      )}
      {/* Values a person set that a CV read since says otherwise: answered here too. */}
      <CvFieldSuggestions candidate={candidate} canEdit onAnswered={answered} />
      {opened.rows.length === 0 && opened.skills.length === 0 && <p className="muted">The profile already has everything this CV says.</p>}
      {/* A card per detail: a click anywhere on it ticks it. */}
      {opened.rows.map((r) => r.other ? (
        <TwoWayDetail key={r.key} row={{ ...r, other: r.other }} ticked={ticked.has(r.key)} ai={picked.has(r.key)}
          onTick={() => { setTicked(toggle(ticked, r.key)); }}
          onPick={(ai) => { pick(r.key, ai); }} />
      ) : (
        <label key={r.key} className={`cv-detail${ticked.has(r.key) ? " on" : ""}`}>
          <span className="cv-detail-head">
            <input type="checkbox" aria-label={`Use ${r.label}`} checked={ticked.has(r.key)} onChange={() => { setTicked(toggle(ticked, r.key)); }} />
            <span className="cv-detail-name">{r.label}</span>
          </span>
          <span className="cv-detail-value">
            <span>{r.value}{r.quote !== r.value && <span className="muted small cv-detail-quote">CV says: “{r.quote}”</span>}</span>
            <span className="muted small">Now: {r.current ?? "—"}</span>
          </span>
        </label>
      ))}
      {opened.skills.length > 0 && (
        <fieldset className="cv-review-skills">
          <legend>New skills ({opened.skills.length})</legend>
          {!opened.listRead && <p className="muted small">Your company&apos;s IT skills list could not be read here, so these are all the CV says. Any not in the list are taken out when you save.</p>}
          <div className="chips">
            {opened.skills.map((s) => (
              <label key={s.value} className={`chip${skills.has(s.value) ? " on" : ""}`} title={`CV says: “${s.quote}”`}>
                <input type="checkbox" checked={skills.has(s.value)} onChange={() => { setSkills(toggle(skills, s.value)); }} /> {s.value}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {opened.unlisted.length > 0 && (
        <details className="cv-review-fold">
          <summary>{opened.unlisted.length} skill{opened.unlisted.length === 1 ? "" : "s"} not in your IT skills list</summary>
          <p className="muted small">Not in your company&apos;s IT skills list, so not offered: {opened.unlisted.join(", ")} (Settings › Dropdowns).</p>
        </details>
      )}
      {hasHistory && (
        <div className="cv-review-fold">
          <label className={`cv-detail${useHistory ? " on" : ""}`}>
            <span className="cv-detail-head">
              <input type="checkbox" checked={useHistory} onChange={(e) => { setUseHistory(e.target.checked); }} />
              <span>{profileHasHistory ? "Replace the profile's work history and education" : "Save the work history and education"}
                {" "}<span className="muted small">· {historySize}</span></span>
            </span>
          </label>
          <details><summary>See them</summary><History profile={profile} /></details>
        </div>
      )}
      <div className="row cv-review-foot">
        <button type="button" className="primary" disabled={nothing || apply.isPending} onClick={() => { apply.mutate(); }}>
          Use ticked details
        </button>
        <button type="button" className="doc-btn" onClick={onDone}>Close</button>
        {onReread && <button type="button" className="doc-btn" onClick={onReread}><RefreshIcon /> Read this CV again</button>}
        {flag}
      </div>
      {takenOut.length > 0 && (
        <p className="warning small" role="alert">
          Not in your company&apos;s IT skills list, so taken out: {takenOut.join(", ")}. Nothing is saved yet{nothing ? "." : ": press Use ticked details again to save the rest."}
        </p>
      )}
      <SaveError error={onlySkills ? null : apply.error} shown={takenOut.length > 0 ? ["skills"] : []} onReload={() => { void queryClient.invalidateQueries({ queryKey: candidateKey(candidate.id) }); onDone(); }} />
      <DuplicateEmail error={apply.error} merge={canMerge ? { id: candidate.id, name: candidate.fullName } : undefined} />
      {profile.dropped > 0 && (
        <p className="muted small">{profile.dropped} value(s) were left out because the CV text did not support them.</p>
      )}
    </section>
  );
}

function History({ profile }: { profile: Schemas["ParsedProfile"] }) {
  if (profile.experience.length === 0 && profile.education.length === 0) return null;
  return (
    <div>
      {profile.experience.length > 0 && (
        <>
          <h5>Work history in this CV</h5>
          <ul>
            {profile.experience.map((j, i) => (
              <li key={i}>
                {[j.title?.value, j.company?.value].filter(Boolean).join(" — ")}{" "}
                <span className="muted">{j.dates?.value}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {profile.education.length > 0 && (
        <>
          <h5>Education in this CV</h5>
          <ul>
            {profile.education.map((e, i) => (
              <li key={i}>
                {[e.qualification?.value, e.institution?.value].filter(Boolean).join(" — ")}{" "}
                <span className="muted">{e.dates?.value}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
