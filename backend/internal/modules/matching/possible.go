package matching

// A job's possible candidates (layout B): one ranking (by meaning and by
// the job's words), the AI scope check's readings, those marked not for the
// job, and the client's past rejections.

import (
	"context"
	"encoding/json"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

const (
	maxSuggestions = 20  // not yet checked by the AI, shown at once
	maxChecked     = 300 // checked by the AI, shown (best first)
)

// ClientRejection is a time the job's client turned a candidate down.
type ClientRejection struct {
	JobTitle string
	At       time.Time
	Note     *string
}

// ScopeResult is the AI scope check's reading of a candidate for a job.
type ScopeResult struct {
	TalentResult
	CheckedAt time.Time
}

// Dismissed is someone marked not for a job.
type Dismissed struct {
	CandidateID, Name string
	Title             *string
	Reason            *string
	ByName            string
	At                time.Time
}

// ScopeProgress counts a job's AI scope check.
type ScopeProgress struct{ Checked, Waiting, Failed int }

// Possible is what a job's possible candidates show.
type Possible struct {
	Items     []Suggestion
	NeedsText bool
	Meaning   *api.MeaningOutcome
	Dismissed []Dismissed
	Scope     ScopeProgress
}

// scopeState is a job's AI scope check so far: each candidate's reading,
// and who was sent and is waiting or whose batch failed.
type scopeState struct {
	results         map[string]ScopeResult
	waiting, failed map[string]bool
}

func (s *Service) scopeOf(ctx context.Context, tx pgx.Tx, jobID string) (scopeState, error) {
	st := scopeState{results: map[string]ScopeResult{}, waiting: map[string]bool{}, failed: map[string]bool{}}
	rows, err := store.New(tx).JobScopeBatches(ctx, &jobID)
	if err != nil {
		return st, err
	}
	for _, r := range rows {
		switch {
		case r.Status == "queued" && s.now().Sub(r.CreatedAt) < TalentGivesUpAfter:
			for _, id := range r.Sent {
				st.waiting[id] = true
			}
		case r.Status == "done":
			var got []TalentResult
			if err := json.Unmarshal(r.Results, &got); err != nil {
				return st, err
			}
			at := r.CreatedAt
			if r.FinishedAt != nil {
				at = *r.FinishedAt
			}
			for _, g := range got {
				st.results[g.CandidateID] = ScopeResult{TalentResult: g, CheckedAt: at}
			}
		default: // failed, or waited too long
			for _, id := range r.Sent {
				if _, ok := st.results[id]; !ok {
					st.failed[id] = true
				}
			}
		}
	}
	for id := range st.results {
		delete(st.failed, id) // a later batch answered for them
	}
	return st, nil
}

// ranked returns a job's possible candidates, best first, as the user may
// see them (exclude: left out), with what found each.
func (s *Service) ranked(ctx context.Context, tx pgx.Tx, p authz.Principal, j Job, exclude []string, limit int,
) (ids []string, found MeaningFound, hits []CVHit, briefs map[string]CandidateBrief, err error) {
	if hits, err = s.deps.CVs.SearchCVs(ctx, tx, SearchTerms(j), exclude, limit); err != nil {
		return
	}
	if s.deps.Meaning != nil {
		if found, err = s.deps.Meaning.ForJob(ctx, tx, p, j.Title, JobMeaningText(j), exclude, hits, limit); err != nil {
			return
		}
	}
	if briefs, err = s.deps.Candidates.Briefs(ctx, tx, suggestionOrder(found, hits)); err != nil {
		return
	}
	updated := make(map[string]time.Time, len(briefs))
	titles := make(map[string]string, len(briefs))
	for id, b := range briefs {
		updated[id] = b.UpdatedAt
		if b.Title != nil {
			titles[id] = *b.Title
		}
	}
	// Two or more levels from the job, or another job function: pushed down (no AI needed).
	for _, id := range rankSuggestions(found, hits, updated, s.now(), guardsFor(j.Title, titles)) {
		if _, ok := briefs[id]; ok {
			ids = append(ids, id)
		}
	}
	return
}

func (s *Service) mayFind(p authz.Principal) error {
	if !p.Can(api.PermissionCandidatesRead) || !p.Can(api.PermissionDocumentsRead) || !p.Can(api.PermissionPipelineRead) {
		return apperr.New(api.ErrorCodeFORBIDDEN, "Finding possible candidates reads CVs and the job's pipeline, which you may not see.")
	}
	return nil
}

// jobFor returns the job, as the user may see it, and who is on it or marked not for it.
func (s *Service) jobFor(ctx context.Context, tx pgx.Tx, p authz.Principal, jobID string) (Job, []string, []store.JobDismissalsRow, error) {
	if !p.Can(api.PermissionJobsRead) {
		return Job{}, nil, nil, apperr.NotFound("job")
	}
	j, err := s.deps.Jobs.ForMatching(ctx, tx, p, jobID)
	if err != nil {
		return j, nil, nil, err
	}
	onJob, err := s.deps.Applications.CandidatesOnJob(ctx, tx, jobID)
	if err != nil {
		return j, nil, nil, err
	}
	dismissed, err := store.New(tx).JobDismissals(ctx, jobID)
	return j, onJob, dismissed, err
}

// Suggest returns a job's possible candidates: those the AI scope check
// read (best first), then the best of the rest by meaning and by the job's
// words, leaving out those on the job, marked not for it, who withdrew
// consent and (by the database) those the user may not see.
func (s *Service) Suggest(ctx context.Context, p authz.Principal, jobID string) (out Possible, err error) {
	if err := s.mayFind(p); err != nil {
		return out, err
	}
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		out, err = s.suggestIn(ctx, tx, p, jobID)
		return err
	})
	return out, err
}

// suggestIn is Suggest in the caller's transaction (its permission checked).
func (s *Service) suggestIn(ctx context.Context, tx pgx.Tx, p authz.Principal, jobID string) (out Possible, err error) {
	j, onJob, dismissed, err := s.jobFor(ctx, tx, p, jobID)
	if err != nil {
		return out, err
	}
	if out.Dismissed, err = s.dismissedList(ctx, tx, dismissed); err != nil {
		return out, err
	}
	st, err := s.scopeOf(ctx, tx, jobID)
	if err != nil {
		return out, err
	}
	out.Scope = ScopeProgress{Checked: len(st.results), Waiting: len(st.waiting), Failed: len(st.failed)}
	if _, ok := JobText(j); !ok {
		out.NeedsText = true
		return out, nil
	}
	exclude := append(append([]string{}, onJob...), dismissedIDs(dismissed)...)
	// The checked are listed from their readings: the ranking finds the
	// best of the rest, however many were checked.
	rest := append([]string{}, exclude...)
	for id := range st.results {
		rest = append(rest, id)
	}
	ids, found, hits, briefs, err := s.ranked(ctx, tx, p, j, rest, 2*maxSuggestions)
	if err != nil {
		return out, err
	}
	if s.deps.Meaning != nil {
		out.Meaning = &found.Outcome
	}
	out.Items, err = s.possibleItems(ctx, tx, j, exclude, st, ids, found, hits, briefs)
	return out, err
}

func dismissedIDs(rows []store.JobDismissalsRow) []string {
	out := make([]string, len(rows))
	for i, r := range rows {
		out[i] = r.CandidateID
	}
	return out
}

// possibleItems lists the checked candidates (best first) and then the best unchecked.
func (s *Service) possibleItems(ctx context.Context, tx pgx.Tx, j Job, exclude []string, st scopeState,
	ids []string, found MeaningFound, hits []CVHit, briefs map[string]CandidateBrief,
) ([]Suggestion, error) {
	out := []Suggestion{}
	skip := map[string]bool{}
	for _, id := range exclude {
		skip[id] = true
	}
	checked := make([]string, 0, len(st.results))
	for id := range st.results {
		if !skip[id] {
			checked = append(checked, id)
		}
	}
	sort.Slice(checked, func(a, b int) bool {
		ra, rb := st.results[checked[a]], st.results[checked[b]]
		if ra.Fit != rb.Fit {
			return ra.Fit > rb.Fit
		}
		return checked[a] < checked[b]
	})
	checked = checked[:min(len(checked), maxChecked)]
	more, err := s.deps.Candidates.Briefs(ctx, tx, checked)
	if err != nil {
		return nil, err
	}
	for id, b := range more {
		briefs[id] = b
	}
	byWords := map[string]CVHit{}
	for _, h := range hits {
		byWords[h.CandidateID] = h
	}
	why := map[string]MeaningMatch{}
	for _, m := range found.Matches {
		why[m.CandidateID] = m
	}
	unchecked := 0
	for _, id := range append(checked, ids...) {
		b, ok := briefs[id]
		r, isChecked := st.results[id]
		if !ok || skip[id] || (!isChecked && unchecked == maxSuggestions) {
			continue
		}
		skip[id] = true // once
		if no, err := s.consentWithdrawn(ctx, tx, id); err != nil {
			return nil, err
		} else if no {
			continue
		}
		hit, ok := byWords[id]
		if !ok {
			hit = CVHit{CandidateID: id}
		}
		sug := Suggestion{CVHit: hit, ByWords: ok, Name: b.Name, Title: b.Title, UpdatedAt: b.UpdatedAt}
		if b.Title != nil {
			if f, why := Guard(j.Title, *b.Title); why != "" {
				sug.Mismatch, sug.pushed = &why, f
			}
		}
		if m, ok := why[id]; ok {
			w := m.Why
			sug.Why, sug.Rank = &w, min(1, m.Score)
		}
		if isChecked {
			sug.Scope = &r
		} else {
			unchecked++
		}
		out = append(out, sug)
	}
	if s.deps.Clients == nil || j.CompanyID == "" || len(out) == 0 {
		return out, nil
	}
	ids = make([]string, len(out))
	for i, o := range out {
		ids[i] = o.CandidateID
	}
	turned, err := s.deps.Clients.TurnedDown(ctx, tx, j.CompanyID, ids)
	if err != nil {
		return nil, err
	}
	for i := range out {
		if t, ok := turned[out[i].CandidateID]; ok {
			out[i].TurnedDown = &t
		}
	}
	return out, nil
}

func (s *Service) dismissedList(ctx context.Context, tx pgx.Tx, rows []store.JobDismissalsRow) ([]Dismissed, error) {
	out := []Dismissed{}
	if len(rows) == 0 {
		return out, nil
	}
	briefs, err := s.deps.Candidates.Briefs(ctx, tx, dismissedIDs(rows))
	if err != nil {
		return nil, err
	}
	names := map[string]string{}
	if s.deps.Users != nil {
		by := make([]string, len(rows))
		for i, r := range rows {
			by[i] = r.DismissedBy
		}
		if names, err = s.deps.Users.UserNames(ctx, tx, by); err != nil {
			return nil, err
		}
	}
	for _, r := range rows {
		b, ok := briefs[r.CandidateID]
		if !ok {
			continue // someone the user may not see
		}
		name := names[r.DismissedBy]
		if name == "" {
			name = "Someone"
		}
		out = append(out, Dismissed{CandidateID: r.CandidateID, Name: b.Name, Title: b.Title, Reason: r.Reason, ByName: name, At: r.CreatedAt})
	}
	return out, nil
}
