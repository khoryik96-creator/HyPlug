package companion

// Applying, dismissing and undoing a fix (1.207.0), by an owner or admin, and
// (1.264.0) keeping or stopping one being tried: an applied fix's places are
// served to the agency's companions over the server's file (a later fix of
// the same place takes it over), until it is undone. Audited with the places
// and counts only.

import (
	"context"
	"encoding/json"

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
		if err := q.LockHealing(ctx); err != nil {
			return err
		}
		row, err := q.LockFix(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("fix")
		}
		if err != nil {
			return err
		}
		fix, err := fixOf(row)
		if err != nil {
			return err
		}
		if err := s.decide(ctx, tx, fix, decision); err != nil {
			return err
		}
		if row, err = q.LockFix(ctx, id); err != nil {
			return err
		}
		out, err = fixOf(row)
		return err
	})
	return out, err
}

// decide makes an owner's or admin's decision.
func (s *Service) decide(ctx context.Context, tx pgx.Tx, fix Fix, decision string) error {
	refuse := func(why string) error { return apperr.New(api.ErrorCodeCOMPANIONFIXDECIDED, why) }
	switch decision {
	case DecisionApply:
		if (fix.Status != FixReady && fix.Status != FixTrial) || len(fix.Changes) == 0 {
			return refuse("Only a suggested fix that is ready, or one being tried, can be applied.")
		}
		for _, c := range fix.Changes {
			if s.file.CheckValue(c.Key, c.Value()) != "" {
				return refuse("This fix changes a place that fixes can no longer change. Dismiss it.")
			}
		}
		return s.apply(ctx, tx, fix, "companion_fix.applied")
	case DecisionDismiss:
		if fix.Status != FixReady && fix.Status != FixNone && fix.Status != FixFailed {
			return refuse("Only a suggested fix not applied can be dismissed.")
		}
		return s.finish(ctx, tx, fix, FixDismissed, "", "companion_fix.dismissed", map[string]any{"places": len(fix.Changes)})
	case DecisionUndo:
		if fix.Status == FixTrial {
			return s.rollBack(ctx, tx, fix, WhyOwner, "")
		}
		if fix.Status != FixApplied {
			return refuse("Only an applied fix, or one being tried, can be undone.")
		}
		n, err := s.undo(ctx, tx, fix)
		if err != nil {
			return err
		}
		return s.finish(ctx, tx, fix, FixUndone, "", "companion_fix.undone", map[string]any{"places": n})
	}
	return apperr.Validation(apperr.FieldErrors{{Field: "decision", Message: "is apply, dismiss or undo"}})
}

// undo takes an applied fix's places back (how many), and forgets the pages
// read with it: what it read there may be wrong, and the next fix is checked
// on what the pages that worked were read as.
func (s *Service) undo(ctx context.Context, tx pgx.Tx, fix Fix) (int64, error) {
	q := store.New(tx)
	places := make([]string, len(fix.Changes))
	for i, c := range fix.Changes {
		places[i] = c.Key
	}
	if fix.DecidedAt != nil {
		if err := q.ForgetReadWith(ctx, store.ForgetReadWithParams{Since: *fix.DecidedAt, Places: places}); err != nil {
			return 0, err
		}
	}
	return q.RemoveOverrides(ctx, fix.ID)
}

// finish gives a fix its decided status, as the transaction's user, audited.
func (s *Service) finish(ctx context.Context, tx pgx.Tx, fix Fix, status, reason, action string, changes map[string]any) error {
	params := store.DecideFixParams{ID: fix.ID, Status: status, DecidedAt: s.now()}
	if reason != "" {
		params.Reason = &reason
	}
	if err := store.New(tx).DecideFix(ctx, params); err != nil {
		return err
	}
	changes["read"] = fix.Read
	return audit.Record(ctx, tx, audit.Entry{Action: action, EntityType: "companion_fix", EntityID: fix.ID, Changes: changes})
}

// apply puts a fix's places over the server's file for the agency, and says
// of a fix it took every place from that it was replaced.
func (s *Service) apply(ctx context.Context, tx pgx.Tx, fix Fix, action string) error {
	q := store.New(tx)
	places, found := make([]string, len(fix.Changes)), map[string][2]int{}
	for i, c := range fix.Changes {
		base, err := json.Marshal(s.file.Base(c.Key))
		if err != nil {
			return err
		}
		var recipes []byte
		if len(c.RecipesAfter) > 0 {
			if recipes, err = json.Marshal(c.RecipesAfter); err != nil {
				return err
			}
		}
		if err := q.ApplyOverride(ctx, store.ApplyOverrideParams{Key: c.Key, Selectors: append([]string{}, c.After...), Recipes: recipes,
			Base: base, FixID: fix.ID}); err != nil {
			return err
		}
		places[i], found[c.Key] = c.Key, [2]int{c.FoundBefore, c.FoundAfter}
	}
	// Its reads are counted anew from here (StoppedWorking), whatever its trial saw.
	if err := q.SetOutcome(ctx, store.SetOutcomeParams{ID: fix.ID, Outcome: []byte("{}")}); err != nil {
		return err
	}
	if err := s.finish(ctx, tx, fix, FixApplied, "", action, map[string]any{"places": places, "found": found}); err != nil {
		return err
	}
	return s.replaced(ctx, tx, ReasonReplaced, fix.ID)
}

// replaced marks applied fixes that have no place left as undone, saying why.
func (s *Service) replaced(ctx context.Context, tx pgx.Tx, why, but string) error {
	q := store.New(tx)
	ids, err := q.ReplacedFixes(ctx)
	if err != nil {
		return err
	}
	for _, id := range ids {
		if id == but {
			continue
		}
		if err := q.DecideFix(ctx, store.DecideFixParams{ID: id, Status: FixUndone, Reason: &why, DecidedAt: s.now()}); err != nil {
			return err
		}
	}
	return nil
}
