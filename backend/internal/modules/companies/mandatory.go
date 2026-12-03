package companies

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// FieldRules is what this module needs from the settings module: the fields
// a company made mandatory on the company form.
type FieldRules interface {
	Mandatory(ctx context.Context, tx pgx.Tx, form string) ([]string, error)
}

// UseFieldRules checks the agency's mandatory fields when a company is added
// or changed.
func (m *Module) UseFieldRules(r FieldRules) { m.service.rules = r }

// filled reports whether a company has a value for a field (its API name).
func filled(d Details, field string) bool {
	set := func(s *string) bool { return s != nil && *s != "" }
	switch field {
	case "website":
		return set(d.Website)
	case "linkedinUrl":
		return set(d.LinkedinURL)
	case "industry":
		return set(d.Industry) || (d.IndustrySelections != nil && len(d.IndustrySelections.Ids) > 0)
	case "size":
		return set(d.Size)
	case "phone":
		return set(d.Phone)
	case "address":
		return set(d.Address)
	case "city":
		return set(d.City)
	case "country":
		return set(d.Country)
	case "registrationNumber":
		return set(d.RegistrationNumber)
	case "about":
		return set(d.About)
	}
	return true
}

// MissingMandatory checks the agency's mandatory fields: a new company
// (before nil) needs them all; a change may not empty one, so companies from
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
	mandatory, err := s.rules.Mandatory(ctx, tx, "company")
	if err != nil {
		return err
	}
	return MissingMandatory(mandatory, before, after).Err()
}
