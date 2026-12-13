package assistant

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// CatchUp is Catch me up without the AI (it is off): a candidate's or a
// job's recent history as the user may see it, none of it sensitive.
func (s *Service) CatchUp(ctx context.Context, p authz.Principal, subjectType, subjectID string) (Plain, error) {
	var out Plain
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		now := time.Now()
		_, h, _, err := s.history(ctx, tx, p, subjectType, subjectID, now)
		out = PlainCatchUp(h, now.AddDate(0, 0, -CatchUpDays), now, s.deps.Zone)
		return err
	})
	return out, err
}

// catchUpSections is what the AI sees for Catch me up, and what it read in
// words.
func (s *Service) catchUpSections(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question) ([]Section, redact.Identity, string, error) {
	now := time.Now()
	about, h, person, err := s.history(ctx, tx, p, q.SubjectType, q.SubjectID, now)
	if err != nil {
		return nil, person, "", err
	}
	return CatchUpSections(about, h, person, now, s.deps.Zone), person, ReadText(CountsOf(Capped(h))), nil
}

// history gathers what Catch me up reads of a candidate or a job: what it
// is (a profile, or the job without its description) and its last 90 days,
// only what the user may see (a record they may not see is "not found"),
// and who the candidate is, to take them out of the text.
func (s *Service) history(ctx context.Context, tx pgx.Tx, p authz.Principal, subjectType, subjectID string, now time.Time) (Section, History, redact.Identity, error) {
	var (
		about  Section
		person redact.Identity
	)
	switch subjectType {
	case "candidate":
		if !p.Can(api.PermissionCandidatesRead) {
			return about, History{}, person, apperr.NotFound("candidate")
		}
		c, err := s.deps.Candidates.ForAssistant(ctx, tx, p, subjectID)
		if err != nil {
			return about, History{}, person, err
		}
		person = redact.IdentityOf(c.Name, c.Email, c.Phone).With(c.AltEmail, c.AltPhone)
		about = CandidateSections(c, "")[0]
	case "job":
		if !p.Can(api.PermissionJobsRead) {
			return about, History{}, person, apperr.NotFound("job")
		}
		j, err := s.deps.Jobs.ForAssistant(ctx, tx, p, subjectID)
		if err != nil {
			return about, History{}, person, err
		}
		about = JobSections(j)[0]
	default:
		return about, History{}, person, apperr.Validation(apperr.FieldErrors{{Field: "subjectType", Message: "Catch me up is for a candidate or a job"}})
	}
	if s.deps.History == nil {
		return about, History{}, person, nil
	}
	h, err := s.deps.History.CatchUp(ctx, tx, p, subjectType, subjectID, now.AddDate(0, 0, -CatchUpDays))
	return about, h, person, err
}
