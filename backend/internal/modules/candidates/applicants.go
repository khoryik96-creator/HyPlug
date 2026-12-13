package candidates

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
)

// Applicant is someone applying through the careers page.
type Applicant struct {
	FirstName, LastName string
	Email               string
	Phone               *string
	Source              string // a candidate source (careers_page, jobstreet, linkedin, referral)
}

// FindOrCreateApplicant returns the candidate the applicant already is, by
// the one duplicate check (the same email, or the same phone and a name that
// agrees; 1.192.0), or adds them (source: careers page), in the caller's
// transaction. An existing candidate is left unchanged: a public form must
// not overwrite what the team recorded. A new one with the phone of someone
// with another name is put on the list to review with them. created says
// which happened.
func (m *Module) FindOrCreateApplicant(ctx context.Context, tx pgx.Tx, a Applicant) (id string, created bool, err error) {
	source := a.Source
	if source == "" {
		source = "careers_page"
	}
	profile, errs := NormalizeProfile(Profile{
		FirstName: a.FirstName, LastName: a.LastName, Email: &a.Email, Phone: a.Phone, Source: &source,
	}, m.service.phoneRegion)
	if err := errs.Err(); err != nil {
		return "", false, err
	}
	match, err := m.service.match(ctx, tx, "", incomingOf(profile))
	if err != nil {
		return "", false, err
	}
	if match.ID != "" {
		return match.ID, false, audit.Record(ctx, tx, joinedEntry(match.ID, match.By, ViaCareers, map[string]any{"source": source}))
	}
	row, err := m.service.insertNew(ctx, tx, profile, nil) // applied: nobody's until someone takes them
	if err != nil {
		return "", false, err
	}
	if err := audit.Record(ctx, tx, audit.Entry{
		Action: "candidate.created", EntityType: "candidate", EntityID: row.ID, Changes: map[string]any{"via": "careers page", "source": source},
	}); err != nil {
		return "", false, err
	}
	return row.ID, true, m.service.toReview(ctx, tx, row.ID, match.Review, ViaCareers)
}
