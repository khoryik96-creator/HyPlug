package matching

// The new possible candidates the hourly check found (watch.go), as the
// Today list shows them to the jobs' owners (1.218.0).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
)

// MatchedCandidate is someone found for a job.
type MatchedCandidate struct{ ID, Name string }

// JobMatches is who was found for one job, the newest first.
type JobMatches struct {
	JobID      string
	Candidates []MatchedCandidate
	// Newest is when the newest was noted, shown or not: someone since put on
	// the job (or marked not for it) does not change it, so the Today row's
	// Done stays until someone new is found.
	Newest time.Time
}

// NewMatches returns, for these jobs, who the hourly check found since
// then, in the caller's transaction (as the user may see them), leaving
// out anyone since put on the job or marked not for it, or who withdrew
// consent; jobs with nobody left are left out. The newest finds first.
func (m *Module) NewMatches(ctx context.Context, tx pgx.Tx, jobIDs []string, since time.Time) ([]JobMatches, error) {
	return m.service.newMatches(ctx, tx, jobIDs, since)
}

func (s *Service) newMatches(ctx context.Context, tx pgx.Tx, jobIDs []string, since time.Time) ([]JobMatches, error) {
	if len(jobIDs) == 0 {
		return nil, nil
	}
	rows, err := store.New(tx).NewMatchAlerts(ctx, store.NewMatchAlertsParams{JobIds: jobIDs, Since: since})
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	noted := make([]notedFor, len(rows))
	for i, r := range rows {
		noted[i] = notedFor{JobID: r.JobID, CandidateID: r.CandidateID, At: r.FoundAt}
	}
	return s.byJob(ctx, tx, noted, func(string) bool { return true })
}

// notedFor is someone noted for a job.
type notedFor struct {
	JobID, CandidateID string
	At                 time.Time
}

// byJob lists those noted (the newest first) by job, as the user may see
// them: those still to tell of (still), not on the job or marked not for it
// since, who did not withdraw consent.
func (s *Service) byJob(ctx context.Context, tx pgx.Tx, noted []notedFor, still func(candidateID string) bool) ([]JobMatches, error) {
	var order []string
	byJob := map[string][]notedFor{}
	var everyone []string
	for _, r := range noted {
		if _, ok := byJob[r.JobID]; !ok {
			order = append(order, r.JobID)
		}
		byJob[r.JobID] = append(byJob[r.JobID], r)
		everyone = append(everyone, r.CandidateID)
	}
	briefs, err := s.deps.Candidates.Briefs(ctx, tx, everyone)
	if err != nil {
		return nil, err
	}
	var out []JobMatches
	for _, jobID := range order {
		skip, err := s.leftOut(ctx, tx, jobID)
		if err != nil {
			return nil, err
		}
		jm := JobMatches{JobID: jobID, Newest: byJob[jobID][0].At} // the newest first
		for _, r := range byJob[jobID] {
			b, ok := briefs[r.CandidateID]
			if !ok || skip[r.CandidateID] || !still(r.CandidateID) {
				continue
			}
			if no, err := s.consentWithdrawn(ctx, tx, r.CandidateID); err != nil {
				return nil, err
			} else if no {
				continue
			}
			jm.Candidates = append(jm.Candidates, MatchedCandidate{ID: r.CandidateID, Name: b.Name})
		}
		if len(jm.Candidates) > 0 {
			out = append(out, jm)
		}
	}
	return out, nil
}

// leftOut is who is on a job (any stage) or marked not for it.
func (s *Service) leftOut(ctx context.Context, tx pgx.Tx, jobID string) (map[string]bool, error) {
	onJob, err := s.deps.Applications.CandidatesOnJob(ctx, tx, jobID)
	if err != nil {
		return nil, err
	}
	dismissed, err := store.New(tx).JobDismissals(ctx, jobID)
	if err != nil {
		return nil, err
	}
	skip := make(map[string]bool, len(onJob)+len(dismissed))
	for _, id := range append(onJob, dismissedIDs(dismissed)...) {
		skip[id] = true
	}
	return skip, nil
}

// JobsNoting returns the jobs the hourly check noted a candidate for
// (1.225.0: Bola matches a candidate to open jobs), the newest first, in the
// caller's transaction, leaving out jobs they are now on or were marked not
// for. The jobs' status and who may see them are the caller's to check.
func (m *Module) JobsNoting(ctx context.Context, tx pgx.Tx, candidateID string) ([]string, error) {
	rows, err := store.New(tx).MatchAlertJobsOf(ctx, candidateID)
	if err != nil {
		return nil, err
	}
	var out []string
	for _, r := range rows {
		left, err := m.LeftOutOf(ctx, tx, r.JobID, candidateID)
		if err != nil {
			return nil, err
		}
		if !left {
			out = append(out, r.JobID)
		}
	}
	return out, nil
}

// LeftOutOf reports whether a candidate is on a job (at any stage, rejected
// or withdrawn too) or was marked not for it, in the caller's transaction:
// a job not to suggest for them (1.225.0: Bola matches a candidate to jobs).
func (m *Module) LeftOutOf(ctx context.Context, tx pgx.Tx, jobID, candidateID string) (bool, error) {
	skip, err := m.service.leftOut(ctx, tx, jobID)
	return skip[candidateID], err
}
