package matching

// The AI scope check of a job's possible candidates: the next ones nobody
// has checked for the job, best first, read by the AI against the job's
// text 20 at a time, as AI candidate searches tied to the job (the same
// AI job, answer handling, allowance and usage ledger).

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

const (
	scopeBatch = 20   // candidates per AI answer (an AI candidate search's most)
	scopeReach = 2000 // the most possible candidates ranked to find the next ones
)

// ScopeCounts are the sizes a scope check may be.
var ScopeCounts = []int{30, 100, 300, 1000}

// CheckScope sends the job's next count unchecked possible candidates to the AI.
func (s *Service) CheckScope(ctx context.Context, p authz.Principal, jobID string, count int) (sent, batches int, err error) {
	if !validCount(count) {
		return 0, 0, apperr.Validation(apperr.FieldErrors{{Field: "count", Message: "check 30, 100, 300 or 1,000 at a time"}})
	}
	if err := s.mayFind(p); err != nil {
		return 0, 0, err
	}
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		ai, err := s.on(ctx, tx)
		if err != nil {
			return err
		}
		// No more batches than the AI limits leave room for (each is held
		// until answered): a 1,000 check near a limit sends what fits.
		slots, err := s.allowanceSlots(ctx, tx, p.TenantID, "talent_search")
		if err != nil {
			return err
		}
		j, onJob, dismissed, err := s.jobFor(ctx, tx, p, jobID)
		if err != nil {
			return err
		}
		text, ok := JobText(j)
		if !ok {
			return apperr.Validation(apperr.FieldErrors{{Field: "jobId", Message: "add the job's description or ad first: the AI checks candidates against it"}})
		}
		st, err := s.scopeOf(ctx, tx, jobID)
		if err != nil {
			return err
		}
		exclude := append(append([]string{}, onJob...), dismissedIDs(dismissed)...)
		for id := range st.results {
			exclude = append(exclude, id)
		}
		for id := range st.waiting {
			exclude = append(exclude, id)
		}
		ids, _, _, briefs, err := s.ranked(ctx, tx, p, j, exclude, min(scopeReach, 2*count))
		if err != nil {
			return err
		}
		requirements := clip(redact.WithoutSalary(TalentRequirements(text, api.CandidateSearch{})), 24000)
		var batch []string
		var cands []api.TalentCandidate
		flush := func() error {
			if len(batch) == 0 {
				return nil
			}
			row, err := store.New(tx).InsertTalentSearch(ctx, store.InsertTalentSearchParams{
				Status: "queued", Jd: nonBlank(clip(text, 20000)), Filters: []byte("{}"), Considered: int32(len(ids)), //nolint:gosec // at most scopeReach
				Sent: batch, JobID: &jobID,
			})
			if err != nil {
				return err
			}
			if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindTalentRank, api.TalentRankJob{
				SearchId: row.ID, Requirements: requirements, Candidates: cands, Ai: ai,
			}); err != nil {
				return err
			}
			sent, batches, batch, cands = sent+len(batch), batches+1, nil, nil
			return nil
		}
		for _, id := range ids {
			if sent+len(batch) == count || (len(batch) == 0 && int64(batches) == slots) {
				break
			}
			if no, err := s.consentWithdrawn(ctx, tx, id); err != nil {
				return err
			} else if no {
				continue
			}
			cv, err := s.cvText(ctx, tx, p, id)
			if err != nil {
				return err
			}
			profile := ""
			if t := briefs[id].Title; t != nil && strings.TrimSpace(*t) != "" {
				profile = "Current title: " + strings.TrimSpace(*t)
			}
			cands = append(cands, api.TalentCandidate{Ref: Ref(len(batch)), Profile: profile, Cv: clip(cv, talentCVText)})
			batch = append(batch, id)
			if len(batch) == scopeBatch {
				if err := flush(); err != nil {
					return err
				}
			}
		}
		if err := flush(); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "matching.scope_checked", EntityType: "job_order", EntityID: jobID,
			Changes: map[string]any{"asked": count, "sent": sent, "batches": batches}})
	})
	return sent, batches, err
}

func validCount(n int) bool {
	for _, c := range ScopeCounts {
		if n == c {
			return true
		}
	}
	return false
}

// Dismiss marks a candidate not for a job (reason optional).
func (s *Service) Dismiss(ctx context.Context, p authz.Principal, jobID, candidateID string, reason *string) error {
	if err := s.mayFind(p); err != nil {
		return err
	}
	if reason != nil {
		r := strings.TrimSpace(*reason)
		reason = nonBlank(clip(r, 300))
	}
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if _, _, _, err := s.jobFor(ctx, tx, p, jobID); err != nil {
			return err
		}
		if err := s.visible(ctx, tx, candidateID); err != nil {
			return err
		}
		if err := store.New(tx).DismissForJob(ctx, store.DismissForJobParams{JobID: jobID, CandidateID: candidateID, Reason: reason}); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "matching.dismissed", EntityType: "job_order", EntityID: jobID,
			Changes: map[string]any{"candidateId": candidateID, "withReason": reason != nil}})
	})
}

// Undismiss undoes Dismiss.
func (s *Service) Undismiss(ctx context.Context, p authz.Principal, jobID, candidateID string) error {
	if err := s.mayFind(p); err != nil {
		return err
	}
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if _, _, _, err := s.jobFor(ctx, tx, p, jobID); err != nil {
			return err
		}
		n, err := store.New(tx).UndismissForJob(ctx, store.UndismissForJobParams{JobID: jobID, CandidateID: candidateID})
		if err != nil {
			return err
		}
		if n == 0 {
			return apperr.NotFound("candidate marked not for this job")
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "matching.undismissed", EntityType: "job_order", EntityID: jobID,
			Changes: map[string]any{"candidateId": candidateID}})
	})
}

// visible says NotFound for a candidate the user may not see.
func (s *Service) visible(ctx context.Context, tx pgx.Tx, candidateID string) error {
	b, err := s.deps.Candidates.Briefs(ctx, tx, []string{candidateID})
	if err != nil {
		return err
	}
	if _, ok := b[candidateID]; !ok {
		return apperr.NotFound("candidate")
	}
	return nil
}
