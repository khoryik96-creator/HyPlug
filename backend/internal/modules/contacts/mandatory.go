package contacts

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// FieldRules is what this module needs from the settings module: the fields
// a company made mandatory on the contact form.
type FieldRules interface {
	Mandatory(ctx context.Context, tx pgx.Tx, form string) ([]string, error)
}

// UseFieldRules checks the company's mandatory fields when a contact is
// added or changed.
func (m *Module) UseFieldRules(r FieldRules) { m.service.rules = r }

// filled reports whether a contact has a value for a field (its API name).
func filled(d Details, field string) bool {
	set := func(s *string) bool { return s != nil && *s != "" }
	switch field {
	case "lastName":
		return d.LastName != ""
	case "title":
		return set(d.Title)
	case "email":
		return set(d.Email)
	case "mobile":
		return set(d.Mobile)
	case "phone":
		return set(d.Phone)
	case "linkedinUrl":
		return set(d.LinkedinURL)
	case "role":
		return set(d.Role)
	}
	return true
}

// MissingMandatory checks a company's mandatory fields: a new contact
// (before nil) needs them all; a change may not empty one, so contacts from
// before a field became mandatory can still be edited. Pure: unit tested.
func MissingMandatory(mandatory []string, before *Details, after Details) apperr.FieldErrors {
	var errs apperr.FieldErrors
	for _, f := range mandatory {
		if !filled(after, f) && (before == nil || filled(*before, f)) {
			errs.Add(f, "is mandatory in your company's settings")
		}
	}
	return errs
}

func (s *Service) checkMandatory(ctx context.Context, tx pgx.Tx, before *Details, after Details) error {
	if s.rules == nil {
		return nil
	}
	mandatory, err := s.rules.Mandatory(ctx, tx, "contact")
	if err != nil {
		return err
	}
	return MissingMandatory(mandatory, before, after).Err()
}
