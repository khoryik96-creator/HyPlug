package candidates

// Answering what a CV says against a value a person set: keep theirs, or use
// the CV's (the field is then the CV's, kept up to date by newer CVs).

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// AnswerCVSuggestion keeps the person's value of field (use false) or puts
// the CV's suggestion in its place (use true). Either way the suggestion is
// answered; none standing is not found.
func (s *Service) AnswerCVSuggestion(ctx context.Context, p authz.Principal, id, field string, use bool) (View, error) {
	var view View
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if s.industries != nil {
			if err := s.industries.LockIn(ctx, tx); err != nil {
				return err
			}
		}
		q := store.New(tx)
		row, err := q.GetCandidate(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("candidate")
		}
		if err != nil {
			return err
		}
		sources, err := loadSources(ctx, q, id)
		if err != nil {
			return err
		}
		said := sources.suggestion(field)
		if said == nil || cvText(&Profile{}, field) == nil {
			return apperr.NotFound("suggestion")
		}
		if use {
			if err := s.useCVValue(ctx, tx, q, row, *said); err != nil {
				return err
			}
		} else {
			if _, err := q.DeclineFieldSuggestion(ctx, store.DeclineFieldSuggestionParams{CandidateID: id, Field: field}); err != nil {
				return err
			}
			if err := audit.Record(ctx, tx, audit.Entry{Action: "candidate.cv_value_kept", EntityType: "candidate", EntityID: id,
				Changes: map[string]any{"field": field, "documentId": said.DocumentID}}); err != nil {
				return err
			}
		}
		updated, err := q.GetCandidate(ctx, id)
		if err != nil {
			return err
		}
		if view, err = s.loadView(ctx, tx, s.users, p, fromRow(updated)); err != nil {
			return err
		}
		return s.pageShown(ctx, tx, view) // the candidate as the answer left them, with their salary: counted as shown
	})
	return view, err
}

// useCVValue puts what the CV said in place of the person's value: the
// field is the CV's from now on.
func (s *Service) useCVValue(ctx context.Context, tx pgx.Tx, q *store.Queries, row store.Candidate, said CVSuggestion) error {
	before := fromRow(row).Profile
	after := before
	value := said.Value
	*cvText(&after, said.Field) = &value
	normal, errs := NormalizeProfile(after, s.phoneRegion)
	if err := errs.Err(); err != nil {
		return err
	}
	if _, err := q.UpdateCandidate(ctx, updateParams(row.ID, int(row.Version), normal)); database.IsNoRows(err) {
		return apperr.StaleVersion("candidate")
	} else if err != nil {
		return err
	}
	if said.Field == "industry" {
		if err := s.saveIndustries(ctx, tx, row.ID, normal); err != nil {
			return err
		}
	}
	if err := q.SetFieldSource(ctx, store.SetFieldSourceParams{CandidateID: row.ID, Field: said.Field, Source: byCV}); err != nil {
		return err
	}
	s.used.learnAny(normal)
	changes := audit.Diff(profileFields(before), profileFields(normal))
	changes["documentId"] = said.DocumentID
	return audit.Record(ctx, tx, audit.Entry{Action: "candidate.cv_value_used", EntityType: "candidate", EntityID: row.ID, Changes: changes})
}
