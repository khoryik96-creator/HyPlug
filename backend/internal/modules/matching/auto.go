package matching

// Scoring without being asked (while an AI provider is set up): a candidate
// put on a job is scored, and so are a candidate's open jobs when a new CV
// of theirs is read. Also possible candidates for a job, found by the words
// of their CVs (no AI needed).

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// maxSuggestions is how many possible candidates are shown for a job.

// Suggestion is a possible candidate for a job.
type Suggestion struct {
	CVHit
	Name       string
	Title      *string
	ByWords    bool             // found by the job's words in their CV (Rank is the meaning score when found by meaning too)
	Why        *api.MeaningWhy  // found by meaning: why
	Scope      *ScopeResult     // the AI scope check's reading (nil: not checked)
	TurnedDown *ClientRejection // the latest time this job's client turned them down
	UpdatedAt  time.Time        // their profile's last change
	Mismatch   *string          // why the level and function guard pushed them down (nil: it did not)
	Expected   *float64         // the score the AI would likely give them, 0 to 100 (nil: read by the AI, or nothing learned to go by)
	Reasons    []string         // why that score: what speaks for them,
	Gaps       []string         // ... and what against
	Again      *CallAgain       // worth a call again, and why (nil: not, or the user may not read notes and emails)
	pushed     float64          // what the guard left their place counting for (0: not pushed down)
}

// WhenAdded scores a candidate just put on a job, in the caller's
// transaction (a hook of the pipeline module).
func (m *Module) WhenAdded(ctx context.Context, tx pgx.Tx, tenantID string, a Application) error {
	return m.service.autoScore(ctx, tx, tenantID, []Application{a})
}

// WhenCVRead scores a candidate's open jobs again once a new CV of theirs
// has been read, and has the AI check them against the closest open jobs a
// few minutes later (1.252.0: a new profile, or a new CV), in the caller's
// transaction (a hook of the documents module).
func (m *Module) WhenCVRead(ctx context.Context, tx pgx.Tx, tenantID, candidateID string) error {
	apps, err := m.service.deps.Applications.OpenOfCandidate(ctx, tx, candidateID)
	if err != nil {
		return err
	}
	if err := m.service.autoScore(ctx, tx, tenantID, apps); err != nil {
		return err
	}
	return m.service.queueProfileCheck(ctx, tx, tenantID, candidateID)
}

// autoScore queues a score for each application, as the app (not a person),
// leaving out those it cannot score now: matching off, the allowance used,
// already waiting, consent withdrawn, no CV text yet, no job text, or
// scored already from the same job text and CV text (a CV read again). Only a
// database failure is an error (it undoes what triggered it).
func (s *Service) autoScore(ctx context.Context, tx pgx.Tx, tenantID string, apps []Application) error {
	if len(apps) == 0 {
		return nil
	}
	ai, on, err := s.deps.AI.Access(ctx, tx)
	if err != nil || !on {
		return err
	}
	p := authz.System(tenantID)
	q := store.New(tx)
	var slots int64
	for _, a := range apps {
		latest, err := q.LatestForApplication(ctx, a.ID)
		if err != nil {
			return err
		}
		if len(latest) == 1 && latest[0].Status == "queued" {
			continue
		}
		if no, err := s.consentWithdrawn(ctx, tx, a.CandidateID); err != nil || no {
			if err != nil {
				return err
			}
			continue
		}
		job, err := s.jobText(ctx, tx, p, a.JobID)
		if err != nil {
			if err := skipIfExpected(err); err != nil {
				return err
			}
			continue
		}
		cv, err := s.cvText(ctx, tx, p, a.CandidateID)
		if err != nil {
			if err := skipIfExpected(err); err != nil {
				return err
			}
			continue
		}
		if cv == "" {
			continue // scored once a CV has been read
		}
		if same, err := scoredFrom(ctx, q, a.ID, job, cv); err != nil || same {
			if err != nil {
				return err
			}
			continue // the same CV read again: its score stands, not paid for twice
		}
		if slots == 0 {
			slots, err = s.allowanceSlots(ctx, tx, tenantID, "fit_score")
			if err != nil {
				return skipIfExpected(err)
			}
		}
		if _, err := s.queue(ctx, tx, p, ai, a, job, cv); err != nil {
			return err
		}
		slots--
		if slots == 0 {
			break
		}
	}
	return nil
}

// scoredFrom: the application's latest score was made from this very job
// text and CV text (their fingerprints).
func scoredFrom(ctx context.Context, q *store.Queries, applicationID, job, cv string) (bool, error) {
	latest, err := q.LatestFingerprints(ctx, applicationID)
	if err != nil || len(latest) == 0 {
		return false, err
	}
	l := latest[0]
	return l.Status == "done" && l.JobHash != nil && *l.JobHash == Hash(job) && l.CvHash != nil && *l.CvHash == Hash(cv), nil
}

// skipIfExpected turns the reasons not to score (an apperr: limit, no text,
// not found) into nil, and keeps real failures.
func skipIfExpected(err error) error {
	var e *apperr.Error
	if errors.As(err, &e) {
		return nil
	}
	return err
}

func (s *Service) consentWithdrawn(ctx context.Context, tx pgx.Tx, candidateID string) (bool, error) {
	if s.deps.Consent == nil {
		return false, nil
	}
	return s.deps.Consent.DoNotContact(ctx, tx, candidateID)
}

// currentHash identifies the job's text now ("" for a job that is gone), to
// tell which scores are outdated. It reveals nothing, so it reads as the app.
func (s *Service) currentHash(ctx context.Context, tx pgx.Tx, tenantID, jobID string) (string, error) {
	j, err := s.deps.Jobs.ForMatching(ctx, tx, authz.System(tenantID), jobID)
	if err != nil {
		return "", skipIfExpected(err)
	}
	text, _ := JobText(j)
	return Hash(text), nil
}
