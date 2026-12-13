package candidates

// CV readings corrected (1.183.0): a person changing a value that a CV
// reading of the candidate gave tells the documents module, which keeps
// which field of which CV was corrected (never the values). hp cv-recheck
// compares the candidate's values now (what the recruiter set) with what
// the current rules read from those CVs.

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// CVReadings is told when a person changes values a CV reading may have
// given (documents): before and after by CV read field (cvReadValues).
type CVReadings interface {
	PersonChanged(ctx context.Context, tx pgx.Tx, actorID, candidateID string, before, after map[string]string) error
}

// RecordCVCorrectionsWith sets who is told of a person's changes (called by internal/app).
func (m *Module) RecordCVCorrectionsWith(r CVReadings) { m.service.cvReadings = r }

// cvReadValues are a profile's values as a CV reading names them (the
// fields Review details offers): "" for none.
func cvReadValues(p Profile) map[string]string {
	text := func(s *string) string {
		if s == nil {
			return ""
		}
		return *s
	}
	notice := ""
	if p.NoticePeriod != nil {
		notice = fmt.Sprintf("%d %s", p.NoticePeriod.Value, p.NoticePeriod.Unit)
	}
	return map[string]string{
		"name":             strings.TrimSpace(p.FirstName + " " + p.LastName),
		"email":            text(p.Email),
		"phone":            text(p.Phone),
		"linkedinUrl":      text(p.LinkedinURL),
		"location":         text(p.Location),
		"nationality":      text(p.Nationality),
		"residenceCountry": text(p.ResidenceCountry),
		"industry":         text(p.Industry),
		"noticePeriod":     notice,
		"currentTitle":     text(p.CurrentTitle),
		"currentCompany":   text(p.CurrentCompany),
	}
}

// CVReadValues are the candidates' values now, by CV read field, by
// candidate (one gone: left out), in the caller's transaction: hp
// cv-recheck compares them with what the rules read, in memory.
func CVReadValues(ctx context.Context, tx pgx.Tx, ids []string) (map[string]map[string]string, error) {
	q := store.New(tx)
	out := map[string]map[string]string{}
	for _, id := range ids {
		if _, done := out[id]; done {
			continue
		}
		row, err := q.GetCandidate(ctx, id)
		if database.IsNoRows(err) {
			continue
		}
		if err != nil {
			return nil, err
		}
		out[id] = cvReadValues(fromRow(row).Profile)
	}
	return out, nil
}

// CVLearnValues are the candidates' values now for the CV reader to learn
// from (1.194.0): by CV read field, with their work authorization as
// "status" or "status/basis" (LearnWorkAuthorization), by candidate. Those in
// the Bin (or gone) are left out. In the caller's transaction; compared in
// memory, never kept.
func CVLearnValues(ctx context.Context, tx pgx.Tx, ids []string) (map[string]map[string]string, error) {
	q := store.New(tx)
	out := map[string]map[string]string{}
	for _, id := range ids {
		if _, done := out[id]; done {
			continue
		}
		row, err := q.GetCandidate(ctx, id)
		if database.IsNoRows(err) {
			continue
		}
		if err != nil {
			return nil, err
		}
		if row.BinnedAt != nil {
			continue
		}
		values := cvReadValues(fromRow(row).Profile)
		if row.WorkAuthorization != nil {
			values[LearnWorkAuthorization] = *row.WorkAuthorization
			if row.WorkAuthorizationBasis != nil {
				values[LearnWorkAuthorization] += "/" + *row.WorkAuthorizationBasis
			}
		}
		out[id] = values
	}
	return out, nil
}

// LearnWorkAuthorization is the key of a candidate's work authorization among CVLearnValues.
const LearnWorkAuthorization = "workAuthorization"
