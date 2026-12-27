package candidates

// What an archive says of someone besides who they are: whether they may work
// here, their skills and what they earn and ask for. It fills what their
// profile lacks (skills are added to theirs) and changes nothing they have. A
// salary is given only to someone with none at all here: one HyPlug has, even
// half of it, is newer than an archive's. Whoever brings them in need not see
// salaries for it: it goes behind candidates.compensation:read, and only that
// they have one is said back.

import (
	"context"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Extras is that, of one of their records.
type Extras struct {
	Skills            []string
	WorkAuthorization *WorkAuthorization
	Current           *SalaryAmount
	Expected          *SalaryRange
}

// salaryFilled is what a salary given is called among the fields filled.
const salaryFilled = "salary"

// profile is them as part of a profile HyPlug keeps: a skill longer than one
// may be is left out.
func (e Extras) profile() Profile {
	p := Profile{}
	if wa := e.WorkAuthorization; wa != nil {
		own := *wa
		p.WorkAuthorization = &own
	}
	for _, s := range e.Skills {
		if utf8.RuneCountInString(squeeze(s)) <= maxSkill {
			p.Skills = append(p.Skills, s)
		}
	}
	p.Skills = joinLabels(p.Skills, nil, maxSkills)
	return p
}

// salaryOf is what the records say they earn and ask for: each from the first
// that says it.
func salaryOf(records []Extras) (current *SalaryAmount, expected *SalaryRange) {
	for _, e := range records {
		if current == nil {
			current = e.Current
		}
		if expected == nil {
			expected = e.Expected
		}
	}
	return current, expected
}

// GiveExtras gives a candidate already here what their archive records say,
// in the caller's transaction, for p. filled are the fields it filled. held:
// a merge into them can still be undone, and nothing was given: what a merge
// filled must be as it left it for that (unfill), so this waits for its end.
func (m *Module) GiveExtras(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string, records ...Extras) (filled []string, held bool, err error) {
	s := m.service
	q := store.New(tx)
	merged, err := q.MergedInto(ctx, candidateID)
	if err != nil || len(merged) > 0 {
		return nil, len(merged) > 0, err
	}
	row, err := q.GetCandidate(ctx, candidateID)
	if database.IsNoRows(err) {
		return nil, false, apperr.NotFound("candidate")
	}
	if err != nil {
		return nil, false, err
	}
	before := fromRow(row).Profile
	after := before
	for _, e := range records {
		var more []string
		after, more = FillFrom(after, e.profile())
		filled = append(filled, more...)
	}
	if len(filled) > 0 {
		if _, err := q.UpdateCandidate(ctx, updateParams(row.ID, int(row.Version), after)); err != nil {
			return nil, false, err
		}
		s.used.learnAny(after)
		if err := audit.Record(ctx, tx, audit.Entry{Action: "candidate.updated", EntityType: "candidate", EntityID: row.ID,
			Changes: audit.Diff(profileFields(before), profileFields(after))}); err != nil {
			return nil, false, err
		}
	}
	gave, err := s.giveSalary(ctx, tx, p, candidateID, records)
	if gave {
		filled = append(filled, salaryFilled)
	}
	return filled, false, err
}

// giveSalary gives a candidate with no salary here what the records say.
func (s *Service) giveSalary(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string, records []Extras) (gave bool, err error) {
	current, expected := salaryOf(records)
	if (current == nil && expected == nil) || len(ValidateCompensation(current, expected)) > 0 {
		return false, nil
	}
	writer := authz.System(p.TenantID) // may write it, whoever p is, and it is p who did
	writer.UserID, writer.Name = p.UserID, p.Name
	err = database.AsPrincipal(ctx, tx, writer, func() error {
		version := 0
		row, err := store.New(tx).GetCompensation(ctx, candidateID)
		switch {
		case database.IsNoRows(err):
		case err != nil:
			return err
		case row.CurrentCurrency != nil || row.ExpectedCurrency != nil:
			return nil
		default: // notes about it only: they stay
			version = int(row.Version)
		}
		_, err = setCompensationIn(ctx, tx, candidateID, version, current, expected, Change[*string]{})
		gave = err == nil
		return err
	})
	return gave, err
}
