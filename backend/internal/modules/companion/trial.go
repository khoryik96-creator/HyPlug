package companion

// Trying a fix (1.264.0): the agency's companions use it for a while (served
// as heal.trial, each falls back to its own way when it finds nothing right),
// and how their reads go decides: kept, taken back, or left for an owner or
// admin. One at a time in an agency.

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// waitsFor is why a fix HyPlug asked for itself is not tried now ("": it is).
func (s *Service) waitsFor(ctx context.Context, tx pgx.Tx, fix Fix, unsure string) (string, error) {
	q := store.New(tx)
	refused, err := q.RefusedChanges(ctx, store.RefusedChangesParams{Read: fix.Read, System: authz.SystemUserID, Replaced: ReasonReplaced})
	if err != nil {
		return "", err
	}
	for _, data := range refused {
		var changes []FixChange
		if err := json.Unmarshal(data, &changes); err != nil {
			return "", err
		}
		if SaidNoTo(fix.Changes, changes) {
			unsure = NoteRefused
		}
	}
	set, err := healSetting(ctx, q)
	if err != nil {
		return "", err
	}
	capable, err := q.TrialCapable(ctx)
	if err != nil {
		return "", err
	}
	_, err = q.TrialFix(ctx)
	if err != nil && !database.IsNoRows(err) {
		return "", err
	}
	return WaitsFor(s.file, fix.Changes, unsure, set.Mode, capable, err == nil), nil
}

// startTrial has the agency's companions try a ready fix, with how its reads
// went before to compare with.
func (s *Service) startTrial(ctx context.Context, tx pgx.Tx, fix Fix) error {
	q := store.New(tx)
	rates, err := q.ReadRates(ctx)
	if err != nil {
		return err
	}
	fix.Evidence.Baseline = map[string]ReadRate{}
	for _, r := range rates {
		fix.Evidence.Baseline[r.Read] = ReadRate{Worked: int(r.Worked), Failed: int(r.Failed)}
	}
	evidence, err := json.Marshal(fix.Evidence)
	if err != nil {
		return err
	}
	now := s.now()
	if n, err := q.StartTrial(ctx, store.StartTrialParams{ID: fix.ID, Evidence: evidence, StartedAt: now, EndsAt: now.Add(trialAtMost)}); err != nil || n == 0 {
		return err
	}
	places := make([]string, len(fix.Changes))
	for i, c := range fix.Changes {
		places[i] = c.Key
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "companion_fix.trial_started", EntityType: "companion_fix", EntityID: fix.ID,
		Changes: map[string]any{"read": fix.Read, "places": places}})
}

// overtaken reports whether a place of a fix has another value now than the
// one the fix was made for: a HyPlug update or another fix changed it.
func (s *Service) overtaken(overrides []Override, fix Fix) bool {
	for _, c := range fix.Changes {
		before := PlaceValue{Selectors: c.Before, Recipes: c.RecipesBefore}
		if s.file.CheckValue(c.Key, c.Value()) != "" || !before.Same(s.file.InUse(overrides, c.Key)) {
			return true
		}
	}
	return false
}

// judgeTrial keeps the fix being tried, takes it back, or leaves it to an
// owner or admin when it could not be told in time.
func (s *Service) judgeTrial(ctx context.Context, tx pgx.Tx) error {
	q := store.New(tx)
	row, err := q.TrialFix(ctx)
	if database.IsNoRows(err) {
		return nil
	}
	if err != nil {
		return err
	}
	fix, err := fixOf(row)
	if err != nil {
		return err
	}
	overrides, err := s.overrides(ctx, tx)
	if err != nil {
		return err
	}
	if s.overtaken(overrides, fix) {
		return s.finish(ctx, tx, fix, FixUndone, ReasonUpdated, "companion_fix.superseded", map[string]any{"why": "updated"})
	}
	verdict, why, other := TrialVerdict(fix.Read, fix.Outcome, fix.Evidence.Baseline, *fix.TrialStartedAt, *fix.TrialEndsAt, s.now())
	switch verdict {
	case VerdictKeep:
		return s.apply(ctx, tx, fix, "companion_fix.kept")
	case VerdictRollBack:
		return s.rollBack(ctx, tx, fix, why, other)
	case VerdictExpired:
		return s.endTrial(ctx, tx, fix, NoteNoReads)
	}
	return nil
}

// rollBack takes a fix being tried back, saying why.
func (s *Service) rollBack(ctx context.Context, tx pgx.Tx, fix Fix, why, other string) error {
	counts := outcomeCounts(fix.Outcome)
	counts["why"] = why
	if other != "" {
		counts["other"] = other
	}
	reason := RolledBackReason(why, other)
	if why != WhyOwner {
		rows, err := store.New(tx).HealFixes(ctx)
		if err != nil {
			return err
		}
		now := s.now()
		fixes := []FixBrief{{Read: fix.Read, Status: FixRolledBack, DecidedAt: &now}}
		for _, r := range rows {
			fixes = append(fixes, FixBrief{Read: r.Read, Status: r.Status, DecidedAt: r.DecidedAt})
		}
		if Paused(fix.Read, fixes, now) {
			reason += " " + ReasonPaused
		}
	}
	return s.finish(ctx, tx, fix, FixRolledBack, reason, "companion_fix.rolled_back", counts)
}

// endTrial ends a trial without a verdict: the fix waits for an owner or admin.
func (s *Service) endTrial(ctx context.Context, tx pgx.Tx, fix Fix, note string) error {
	if err := store.New(tx).ReadyAgain(ctx, store.ReadyAgainParams{ID: fix.ID, Note: &note, At: s.now()}); err != nil {
		return err
	}
	counts := outcomeCounts(fix.Outcome)
	counts["read"], counts["note"] = fix.Read, note
	return audit.Record(ctx, tx, audit.Entry{Action: "companion_fix.trial_ended", EntityType: "companion_fix", EntityID: fix.ID, Changes: counts})
}

// tryWaiting tries the oldest of HyPlug's own fixes that waited only for the
// companions to be updated, for another trial to end, or for the agency to
// let it try.
func (s *Service) tryWaiting(ctx context.Context, tx pgx.Tx) error {
	rows, err := store.New(tx).WaitingFixes(ctx, []string{NoteOther, NoteCompanion, NoteSuggest})
	if err != nil {
		return err
	}
	for _, row := range rows {
		fix, err := fixOf(row)
		if err != nil {
			return err
		}
		overrides, err := s.overrides(ctx, tx)
		if err != nil {
			return err
		}
		if s.overtaken(overrides, fix) {
			continue
		}
		_, unsure := fix.Evidence.Settle(fix.Changes)
		note, err := s.waitsFor(ctx, tx, fix, unsure)
		if err != nil {
			return err
		}
		if note == "" {
			return s.startTrial(ctx, tx, fix)
		}
	}
	return nil
}
