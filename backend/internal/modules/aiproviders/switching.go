package aiproviders

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/aiproviders/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// switchTo switches the company's AI by itself, with an audit entry (reason:
// why, if it needs saying). A switch to a key not known to work yet keeps
// undoTo, what the company used before, until the provider has answered.
func (s *Service) switchTo(ctx context.Context, tx pgx.Tx, from, to string, undoTo *string, reason string) error {
	if err := store.New(tx).SetChoice(ctx, store.SetChoiceParams{Provider: to, SwitchedFrom: undoTo}); err != nil {
		return err
	}
	changes := map[string]any{"provider": map[string]any{"from": from, "to": to}, "automatic": true}
	if reason != "" {
		changes["reason"] = reason
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "aiprovider.chosen", EntityType: "ai_provider", EntityID: to, Changes: changes})
}

// afterCheck follows a check of the key and model a provider has saved now
// (any other check never gets here); failure is why it failed, nil when it
// passed:
//
//   - it passed: a switch to the provider made by itself is kept, and a
//     company with no AI in use (that did not switch it off) starts using it;
//   - the provider refused the key: a switch made by itself is undone, as the
//     company chose nothing and the AI must not stay on a key that cannot
//     answer. One the company chose, or that has answered before, stays;
//   - it failed otherwise: nothing is switched. A provider that is busy or
//     timed out works again by itself, and a model or an empty account is put
//     right without choosing again.
//
// A check of the provider in use that passed, or that found something people
// must put right, also counts as its latest call: the notice everyone sees
// goes down or up at once, not at the next AI job. One that may pass by
// itself is left to the AI jobs, which tell when the AI answers again.
func (s *Service) afterCheck(ctx context.Context, tx pgx.Tx, provider string, failure *string) error {
	q := store.New(tx)
	row, err := q.LockChoice(ctx)
	if database.IsNoRows(err) {
		row.Provider = "server" // no choice yet (choiceIn)
	} else if err != nil {
		return err
	}
	ok, problem := failure == nil, ProblemPassing
	if !ok {
		problem = ProblemOf(*failure)
	}
	switch {
	case ok && row.Provider == provider:
		if err := q.KeepSwitch(ctx, provider); err != nil {
			return err
		}
	case ok && row.Provider == "server" && !s.settings.ServerOn:
		if err := s.switchTo(ctx, tx, row.Provider, provider, nil, "check passed, and no AI was in use"); err != nil {
			return err
		}
	case row.Provider != provider: // the company uses another, or switched its AI off
		return nil
	case !ok && problem == ProblemKey && row.SwitchedFrom != nil:
		return s.undoSwitch(ctx, tx, provider, *row.SwitchedFrom, *failure)
	case !ok && problem == ProblemPassing:
		return nil
	}
	return q.ReportProvider(ctx, store.ReportProviderParams{Provider: provider, Ok: ok, At: time.Now(), Error: failure})
}

// undoSwitch undoes a switch made by itself to a provider that refused the
// key, saying why in the audit entry: back to what the company used before,
// or, when that is no AI, on to a provider whose key passed its check
// meanwhile (saved while the refused one was still being checked).
func (s *Service) undoSwitch(ctx context.Context, tx pgx.Tx, provider, to, message string) error {
	if !s.settings.ServerOn {
		saved, err := store.New(tx).ListProviders(ctx)
		if err != nil {
			return err
		}
		var latest time.Time
		for _, p := range saved {
			if p.Provider != provider && p.CheckStatus != nil && *p.CheckStatus == checkOK && p.UpdatedAt.After(latest) {
				to, latest = p.Provider, p.UpdatedAt
			}
		}
	}
	return s.switchTo(ctx, tx, provider, to, nil, "check failed: "+WithoutSettingsPointer(message))
}
