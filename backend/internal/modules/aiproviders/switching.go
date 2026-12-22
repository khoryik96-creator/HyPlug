package aiproviders

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/aiproviders/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// switchToSaved switches a company with no provider in use to the provider
// it has just saved a key for, with an audit entry. The choice it had is
// kept until the key's check passes, so a check that fails can switch it
// back (afterCheck).
func (s *Service) switchToSaved(ctx context.Context, tx pgx.Tx, from, to string) error {
	if err := store.New(tx).SetChoice(ctx, store.SetChoiceParams{Provider: to, SwitchedFrom: &from}); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{
		Action: "aiprovider.chosen", EntityType: "ai_provider", EntityID: to,
		Changes: map[string]any{"provider": map[string]any{"from": from, "to": to}, "automatic": true},
	})
}

// afterCheck follows a check of the key a provider has saved now (a check
// of a replaced key never gets here). A company switched to the provider
// automatically keeps it once the key works, and goes back to what it used
// before when it does not (it chose nothing: the AI must not stay on a key
// that cannot answer). When the provider is the one in use, the check also
// counts as its latest call, so the notice everyone sees goes up or down at
// once rather than at the next AI job.
func (s *Service) afterCheck(ctx context.Context, tx pgx.Tx, provider string, ok bool, message *string) error {
	q := store.New(tx)
	from, err := q.GetSwitchedFrom(ctx, provider)
	if database.IsNoRows(err) {
		return nil // the company uses another provider (or none)
	} else if err != nil {
		return err
	}
	switch {
	case from == nil: // chosen by the company: it stays
	case ok:
		if err := q.KeepSwitch(ctx, provider); err != nil {
			return err
		}
	default:
		return s.switchBack(ctx, tx, provider, *from, message)
	}
	return q.ReportProvider(ctx, store.ReportProviderParams{Provider: provider, Ok: ok, At: time.Now(), Error: message})
}

// switchBack undoes an automatic switch to a provider whose key failed its
// check, saying why in the audit entry.
func (s *Service) switchBack(ctx context.Context, tx pgx.Tx, provider, to string, message *string) error {
	if err := store.New(tx).SetChoice(ctx, store.SetChoiceParams{Provider: to}); err != nil {
		return err
	}
	why := "the provider did not answer"
	if message != nil {
		why = WithoutSettingsPointer(*message)
	}
	return audit.Record(ctx, tx, audit.Entry{
		Action: "aiprovider.chosen", EntityType: "ai_provider", EntityID: to,
		Changes: map[string]any{"provider": map[string]any{"from": provider, "to": to}, "automatic": true, "reason": "check failed: " + why},
	})
}
