package matching

// The AI scope check of a job's possible candidates: the next ones nobody
// has checked for the job (with the brief it has now), best first, read by the
// AI against the job's text 20 at a time, as AI candidate searches tied to the
// job (the same AI job, answer handling, allowance and usage ledger).

import (
	"context"
	"maps"
	"slices"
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
		job, ok := sentOf(j)
		if !ok {
			return apperr.Validation(apperr.FieldErrors{{Field: "jobId", Message: "add the job's description, an ad or a job brief first: the AI checks candidates against it"}})
		}
		st, err := s.scopeOf(ctx, tx, jobID, job.brief)
		if err != nil {
			return err
		}
		exclude := append(append([]string{}, onJob...), dismissedIDs(dismissed)...)
		again, profiles, err := s.fittedBefore(ctx, tx, st, exclude)
		if err != nil {
			return err
		}
		exclude = append(exclude, again...)
		for id, r := range st.results {
			if !r.Outdated { // else read again where the job as it is now finds them
				exclude = append(exclude, id)
			}
		}
		for id := range st.waiting {
			exclude = append(exclude, id)
		}
		list, err := s.ranked(ctx, tx, p, j, exclude, min(scopeReach, 2*count), byLikelyScore)
		if err != nil {
			return err
		}
		ids := append(again, list.ids...)
		maps.Copy(list.briefs, profiles)
		var batch []scopeCandidate
		flush := func() error {
			if len(batch) == 0 {
				return nil
			}
			if err := s.sendScope(ctx, tx, p.TenantID, ai, job, batch, len(ids), false); err != nil {
				return err
			}
			sent, batches, batch = sent+len(batch), batches+1, nil
			return nil
		}
		for _, id := range ids {
			if sent+len(batch) == count || (len(batch) == 0 && int64(batches) == slots) {
				break
			}
			c, ok, err := s.scopeCandidate(ctx, tx, p, id, list.briefs[id].Title)
			if err != nil {
				return err
			}
			if !ok {
				continue
			}
			batch = append(batch, c)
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

// fittedBefore is whom the AI found to fit, fully or partly, with another
// brief than the job has now: those the user may see, the best first. They
// stand at the top of the job's list, so a check reads them again first, also
// when nothing of the job finds them any more.
func (s *Service) fittedBefore(ctx context.Context, tx pgx.Tx, st scopeState, exclude []string) ([]string, map[string]CandidateBrief, error) {
	ids := st.read(func(id string, r ScopeResult) bool {
		return r.Outdated && r.Verdict != string(api.TalentVerdictWeak) && !st.waiting[id] && !slices.Contains(exclude, id)
	})
	if len(ids) == 0 {
		return nil, nil, nil
	}
	profiles, err := s.deps.Candidates.Briefs(ctx, tx, ids)
	return seen(profiles, ids), profiles, err
}

// scopeCandidate is a candidate as the AI reads them for a job: what their
// profile says (their current title) and their CV, without names, contact
// details or salary, and its fingerprint.
type scopeCandidate struct {
	id, profile, cv, cvHash string
	full                    string // the whole CV text (cv is cut for the AI)
}

// scopeCandidate gathers what the AI reads of a candidate; ok is false for
// one who withdrew consent (never sent).
func (s *Service) scopeCandidate(ctx context.Context, tx pgx.Tx, p authz.Principal, id string, title *string) (scopeCandidate, bool, error) {
	if no, err := s.consentWithdrawn(ctx, tx, id); err != nil || no {
		return scopeCandidate{}, false, err
	}
	cv, err := s.cvText(ctx, tx, p, id)
	if err != nil {
		return scopeCandidate{}, false, err
	}
	c := scopeCandidate{id: id, cv: clip(cv, talentCVText), cvHash: Hash(cv), full: cv}
	if t := trimmed(title); t != "" {
		c.profile = "Current title: " + t
	}
	return c, true, nil
}

// sendScope sends a batch (at most 20) to the AI as an AI candidate search
// tied to the job (its scope check), and notes each pair with the versions
// of the texts read. An automatic check sends less of the job's text and
// asks only for the ratings. Until an answer about this version of the job's
// text has brought its key requirements (key_requirements.go), every batch
// asks for them too, with the whole text: one may fail, and they are kept.
func (s *Service) sendScope(ctx context.Context, tx pgx.Tx, tenantID string, ai *api.AiAccess, job sentJob,
	batch []scopeCandidate, considered int, automatic bool,
) error {
	q := store.New(tx)
	listed, err := q.JobKeyRequirements(ctx, store.JobKeyRequirementsParams{JobID: &job.id, JobHash: &job.version})
	if err != nil {
		return err
	}
	list, asked := len(listed) == 0, 24000
	if automatic && !list {
		asked = job.lean
	}
	requirements := clip(redact.WithoutSalary(TalentRequirements(job.text, api.CandidateSearch{})), asked)
	ids := make([]string, len(batch))
	cands := make([]api.TalentCandidate, len(batch))
	for i, c := range batch {
		ids[i] = c.id
		cands[i] = api.TalentCandidate{Ref: Ref(i), Profile: c.profile, Cv: c.cv}
	}
	row, err := q.InsertTalentSearch(ctx, store.InsertTalentSearchParams{
		Status: "queued", Jd: nonBlank(clip(job.text, 20000)), Filters: []byte("{}"), Considered: int32(min(considered, 1<<30)), //nolint:gosec // capped
		Sent: ids, JobID: &job.id, JobHash: &job.version, BriefHash: nonBlank(job.brief),
	})
	if err != nil {
		return err
	}
	if _, err := jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindTalentRank, api.TalentRankJob{
		SearchId: row.ID, Requirements: requirements, Candidates: cands, Ai: ai, Lean: &automatic, ListKeyRequirements: &list,
	}); err != nil {
		return err
	}
	for _, c := range batch {
		if err := q.AddPairCheck(ctx, store.AddPairCheckParams{
			JobID: job.id, CandidateID: c.id, JobHash: job.version, CvHash: c.cvHash, Automatic: automatic, SearchID: row.ID,
		}); err != nil {
			return err
		}
	}
	return nil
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
