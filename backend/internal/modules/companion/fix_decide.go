package companion

// Applying, dismissing and undoing a suggested fix (1.207.0), by an owner or
// admin: an applied fix's places are served to the agency's companions over
// the server's file (a later fix of the same place takes it over), until it
// is undone. Audited with the places and counts only.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// The decisions on a fix (CompanionFixDecision).
const (
	DecisionApply   = "apply"
	DecisionDismiss = "dismiss"
	DecisionUndo    = "undo"
)

// DecideFix applies, dismisses or undoes a fix, and returns it as it now is.
func (s *Service) DecideFix(ctx context.Context, p authz.Principal, id, decision string) (Fix, error) {
	var out Fix
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.LockFix(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("fix")
		}
		if err != nil {
			return err
		}
		fix, err := fixOf(row.ID, row.Read, row.CompanionVersion, row.Status, row.Reason, row.Changes, row.AskedAt, row.DecidedAt)
		if err != nil {
			return err
		}
		next, entry, err := s.decide(ctx, tx, fix, decision)
		if err != nil {
			return err
		}
		if err := q.DecideFix(ctx, store.DecideFixParams{ID: id, Status: next}); err != nil {
			return err
		}
		if err := audit.Record(ctx, tx, entry); err != nil {
			return err
		}
		got, err := q.LockFix(ctx, id)
		if err != nil {
			return err
		}
		out, err = fixOf(got.ID, got.Read, got.CompanionVersion, got.Status, got.Reason, got.Changes, got.AskedAt, got.DecidedAt)
		return err
	})
	return out, err
}

// decide makes a decision's change, returning the fix's next status and its
// audit entry.
func (s *Service) decide(ctx context.Context, tx pgx.Tx, fix Fix, decision string) (string, audit.Entry, error) {
	q := store.New(tx)
	entry := audit.Entry{EntityType: "companion_fix", EntityID: fix.ID}
	refuse := func(why string) (string, audit.Entry, error) {
		return "", entry, apperr.New(api.ErrorCodeCOMPANIONFIXDECIDED, why)
	}
	switch decision {
	case DecisionApply:
		if fix.Status != FixReady || len(fix.Changes) == 0 {
			return refuse("Only a suggested fix that is ready can be applied.")
		}
		places, found := make([]string, len(fix.Changes)), map[string][2]int{}
		for i, c := range fix.Changes {
			if err := q.ApplyOverride(ctx, store.ApplyOverrideParams{Key: c.Key, Selectors: c.After, FixID: fix.ID}); err != nil {
				return "", entry, err
			}
			places[i], found[c.Key] = c.Key, [2]int{c.FoundBefore, c.FoundAfter}
		}
		// An earlier fix whose places this one took over entirely is no longer applied.
		replaced, err := q.ReplacedFixes(ctx)
		if err != nil {
			return "", entry, err
		}
		why := ReasonReplaced
		for _, other := range replaced {
			if other == fix.ID {
				continue
			}
			if err := q.DecideFix(ctx, store.DecideFixParams{ID: other, Status: FixUndone, Reason: &why}); err != nil {
				return "", entry, err
			}
		}
		entry.Action, entry.Changes = "companion_fix.applied", map[string]any{"read": fix.Read, "places": places, "found": found}
		return FixApplied, entry, nil
	case DecisionDismiss:
		if fix.Status != FixReady && fix.Status != FixNone && fix.Status != FixFailed {
			return refuse("Only a suggested fix not applied can be dismissed.")
		}
		entry.Action, entry.Changes = "companion_fix.dismissed", map[string]any{"read": fix.Read, "places": len(fix.Changes)}
		return FixDismissed, entry, nil
	case DecisionUndo:
		if fix.Status != FixApplied {
			return refuse("Only an applied fix can be undone.")
		}
		n, err := q.RemoveOverrides(ctx, fix.ID)
		if err != nil {
			return "", entry, err
		}
		entry.Action, entry.Changes = "companion_fix.undone", map[string]any{"read": fix.Read, "places": n}
		return FixUndone, entry, nil
	}
	return "", entry, apperr.Validation(apperr.FieldErrors{{Field: "decision", Message: "is apply, dismiss or undo"}})
}
