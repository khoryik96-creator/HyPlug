package shortlists

// The client's answers on their page: approve, reject, or a question first,
// and "Change my answer" for 30 minutes after one (ChangeWindow), which puts
// the candidate back at the stage they were at. Each is on the job's and the
// candidate's activity, and in the bell of whoever made the link.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/shortlists/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Answer records the client's answer about a candidate and moves the
// application by it (a question moves no one). Once approved or rejected,
// the answer stands unless taken back within ChangeWindow (TakeBack); a
// question can be followed by an approval or a rejection.
func (s *Service) Answer(ctx context.Context, token, itemID, decision string, comment *string, client string) (Page, error) {
	comment, errs := NormalizeAnswer(decision, comment)
	if err := errs.Err(); err != nil {
		return Page{}, err
	}
	if !s.limiter.Allow(client) {
		return Page{}, tooMany()
	}
	p, agency, hash, err := s.tenant(ctx, token)
	if err != nil {
		return Page{}, err
	}
	var out Page
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, it, err := s.open(ctx, tx, hash, itemID)
		if err != nil {
			return err
		}
		if it.Decision != nil && *it.Decision != Question {
			return apperr.New(api.ErrorCodeSHORTLISTALREADYANSWERED,
				"You have already answered about this candidate. To change it, use Change my answer (for 30 minutes after answering) or tell the recruiter.")
		}
		var mv Move
		switch decision {
		case Approved:
			mv, err = s.deps.Applications.Approved(ctx, tx, it.ApplicationID)
		case Rejected:
			mv, err = s.deps.Applications.Rejected(ctx, tx, it.ApplicationID, val(comment))
		}
		if err != nil {
			return err
		}
		params := store.AnswerShortlistCandidateParams{ID: it.ID, Decision: &decision, Comment: comment}
		if mv.From != "" { // where it moved from and to, to put it back if the client changes their mind
			params.StageBefore, params.StepBefore, params.StageAfter, params.VersionAfter = &mv.From, mv.FromStep, &mv.Stage, &mv.Version
			params.StageSinceBefore = mv.FromSince
		}
		if _, err := store.New(tx).AnswerShortlistCandidate(ctx, params); err != nil {
			return err
		}
		about := map[string]any{"shortlistId": row.ID, "decision": decision, "comment": comment}
		if decision != Question {
			about["stage"] = mv.Stage
		}
		if err := s.onActivity(ctx, tx, "client_shortlist.answered", row, it, about); err != nil {
			return err
		}
		out, err = s.page(ctx, tx, agency, row)
		return err
	})
	return out, err
}

// TakeBack is "Change my answer": within ChangeWindow of answering, the
// answer is taken back and the application goes back where the answer moved
// it from (unless someone moved it since, even within that stage). With no
// answer, the page is as it was.
func (s *Service) TakeBack(ctx context.Context, token, itemID, client string) (Page, error) {
	if !s.limiter.Allow(client) {
		return Page{}, tooMany()
	}
	p, agency, hash, err := s.tenant(ctx, token)
	if err != nil {
		return Page{}, err
	}
	var out Page
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, it, err := s.open(ctx, tx, hash, itemID)
		if err != nil {
			return err
		}
		if it.Decision != nil {
			if ChangeableUntil(it.AnsweredAt, s.now()) == nil {
				return apperr.New(api.ErrorCodeSHORTLISTANSWERFINAL,
					"It is more than 30 minutes since you answered, so your answer stands. To change it, contact the recruiter.")
			}
			if err := s.takeBack(ctx, tx, row, it); err != nil {
				return err
			}
		}
		out, err = s.page(ctx, tx, agency, row)
		return err
	})
	return out, err
}

func (s *Service) takeBack(ctx context.Context, tx pgx.Tx, row store.ClientShortlist, it store.ClientShortlistCandidate) error {
	about := map[string]any{"shortlistId": row.ID, "decision": *it.Decision}
	if it.StageBefore != nil && it.StageAfter != nil {
		mv := Move{Stage: *it.StageAfter, From: *it.StageBefore, FromStep: it.StepBefore, FromSince: it.StageSinceBefore}
		if it.VersionAfter != nil {
			mv.Version = *it.VersionAfter
		}
		stage, err := s.deps.Applications.TakenBack(ctx, tx, it.ApplicationID, mv)
		if err != nil {
			return err
		}
		about["stage"] = stage
	}
	if _, err := store.New(tx).TakeBackShortlistAnswer(ctx, it.ID); err != nil {
		return err
	}
	return s.onActivity(ctx, tx, "client_shortlist.answer_changed", row, it, about)
}

// onActivity records what the client did on the candidate's and the job's
// activity, each with the other's name.
func (s *Service) onActivity(ctx context.Context, tx pgx.Tx, action string, row store.ClientShortlist, it store.ClientShortlistCandidate, about map[string]any) error {
	job, err := s.deps.Jobs.Job(ctx, tx, row.JobID)
	if err != nil {
		return err
	}
	names, err := s.deps.Candidates.Names(ctx, tx, []string{it.CandidateID})
	if err != nil {
		return err
	}
	onCandidate := map[string]any{"jobId": row.JobID, "jobTitle": job.Title}
	onJob := map[string]any{"candidateId": it.CandidateID, "candidateName": names[it.CandidateID]}
	for k, v := range about {
		onCandidate[k], onJob[k] = v, v
	}
	if err := audit.Record(ctx, tx, audit.Entry{Action: action, EntityType: "candidate", EntityID: it.CandidateID, Changes: onCandidate}); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: action, EntityType: "job", EntityID: row.JobID, Changes: onJob})
}

func val(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
