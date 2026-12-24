package companion

// Healing by itself (1.264.0), by the rules of domain_heal.go: after each
// companion's report that says something went wrong, and every hour for every
// agency with something to look at. One at a time per agency (an advisory
// lock taken first, before any fix is locked), as the system, everything it
// decides audited with counts only.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Heal looks after an agency's fixes: those its server's file has overtaken
// are set aside; the one being tried is kept, taken back or left; an applied
// one that stopped working is undone; a waiting one is tried when nothing
// holds it any more; and a read that keeps failing gets a fix asked for.
func (s *Service) Heal(ctx context.Context, tenantID string) error {
	return database.InTx(ctx, s.pool, authz.System(tenantID), func(tx pgx.Tx) error {
		if err := store.New(tx).LockHealing(ctx); err != nil {
			return err
		}
		if err := s.setAside(ctx, tx); err != nil {
			return fmt.Errorf("fixes overtaken: %w", err)
		}
		if err := s.judgeTrial(ctx, tx); err != nil {
			return fmt.Errorf("the fix being tried: %w", err)
		}
		set, err := healSetting(ctx, store.New(tx))
		if err != nil || set.Mode == HealOff {
			return err // "Do nothing until I ask"
		}
		if err := s.undoStopped(ctx, tx); err != nil {
			return fmt.Errorf("applied fixes: %w", err)
		}
		if err := s.tryWaiting(ctx, tx); err != nil {
			return fmt.Errorf("waiting fixes: %w", err)
		}
		if err := s.askFailing(ctx, tx, tenantID); err != nil {
			return fmt.Errorf("failing reads: %w", err)
		}
		return nil
	})
}

// HealSweep looks after every agency with something to heal, and returns how
// many it looked at; one agency's trouble never keeps the others waiting.
func (s *Service) HealSweep(ctx context.Context) (int, error) {
	tenants, err := store.New(s.pool).HealDueTenants(ctx)
	if err != nil {
		return 0, err
	}
	var problems []error
	for _, t := range tenants {
		if err := s.Heal(ctx, t); err != nil {
			problems = append(problems, err)
		}
	}
	return len(tenants), errors.Join(problems...)
}

// setAside removes an applied fix's places the file no longer lets a fix
// change (they choose what the companion clicks), or that a HyPlug update
// changed itself; one applied before 1.264.0 is given the file's value it is
// used over.
func (s *Service) setAside(ctx context.Context, tx pgx.Tx) error {
	overrides, err := s.overrides(ctx, tx)
	if err != nil {
		return err
	}
	q := store.New(tx)
	for _, o := range overrides {
		why, reason := "", ""
		switch {
		case s.file.CheckValue(o.Key, o.Value) != "":
			why, reason = "pinned", ReasonPinned
		case o.Base == nil:
			base, err := json.Marshal(s.file.Base(o.Key))
			if err != nil {
				return err
			}
			if err := q.StampBase(ctx, store.StampBaseParams{Key: o.Key, Base: base}); err != nil {
				return err
			}
		case !s.file.Usable(o):
			why, reason = "updated", ReasonUpdated
		}
		if why == "" {
			continue
		}
		if err := q.RemoveOverride(ctx, o.Key); err != nil {
			return err
		}
		if err := audit.Record(ctx, tx, audit.Entry{Action: "companion_fix.superseded", EntityType: "companion_fix", EntityID: o.FixID,
			Changes: map[string]any{"place": o.Key, "why": why}}); err != nil {
			return err
		}
		if err := s.replaced(ctx, tx, reason, ""); err != nil {
			return err
		}
	}
	return nil
}

// undoStopped undoes the applied fixes the companions kept falling back from.
func (s *Service) undoStopped(ctx context.Context, tx pgx.Tx) error {
	rows, err := store.New(tx).AppliedFixes(ctx)
	if err != nil {
		return err
	}
	for _, r := range rows {
		fix, err := fixOf(r)
		if err != nil {
			return err
		}
		if !StoppedWorking(fix.Outcome) {
			continue
		}
		if _, err := s.undo(ctx, tx, fix); err != nil {
			return err
		}
		if err := s.finish(ctx, tx, fix, FixUndone, ReasonStopped, "companion_fix.undone_auto", outcomeCounts(fix.Outcome)); err != nil {
			return err
		}
	}
	return nil
}

// outcomeCounts are the counts of an outcome, for the audit log.
func outcomeCounts(out Outcome) map[string]any {
	var sum ReadOutcome
	for _, r := range out.Reads {
		sum.Worked, sum.Failed, sum.FellBack = sum.Worked+r.Worked, sum.Failed+r.Failed, sum.FellBack+r.FellBack
	}
	return map[string]any{"worked": sum.Worked, "failed": sum.Failed, "fellBack": sum.FellBack, "reports": out.Reports, "dropped": out.Dropped}
}

// outdatedCompanion reports whether a companion's version is an older one than
// the agency has, or than the first that heals (Outdated).
func outdatedCompanion(ctx context.Context, q *store.Queries, version string) (bool, error) {
	newest, err := q.NewestCompanion(ctx)
	if err != nil && !database.IsNoRows(err) {
		return false, err
	}
	return Outdated(version, newest), nil
}

// askFailing asks for a fix of the reads that keep failing (HealDue), the
// most failing first; for each, as its newest companion sees it first.
func (s *Service) askFailing(ctx context.Context, tx pgx.Tx, tenantID string) error {
	q := store.New(tx)
	failing, err := q.FailingReads(ctx)
	if err != nil || len(failing) == 0 {
		return err
	}
	rows, err := q.HealFixes(ctx)
	if err != nil {
		return err
	}
	fixes := make([]FixBrief, len(rows))
	for i, r := range rows {
		fixes[i] = FixBrief{Read: r.Read, Version: r.CompanionVersion, Origin: r.Origin, Status: r.Status, Reason: orZero(r.Reason), AskedAt: r.AskedAt, DecidedAt: r.DecidedAt,
			ByOwner: r.DecidedBy != nil && *r.DecidedBy != authz.SystemUserID && SaidNo(r.Status, orZero(r.Reason), int(r.Places))}
	}
	for _, r := range failing {
		if !HealDue(FailingRead{Read: r.Read, Version: r.CompanionVersion, Worked: int(r.Worked), Failed: int(r.Failed), Unsure: int(r.Unsure), LastAt: r.LastAt, Pages: int(r.Pages)}, fixes, s.now()) {
			continue
		}
		pool, err := poolOf(ctx, tx, r.Read)
		if err != nil {
			return err
		}
		in := fixAsk{read: r.Read, version: r.CompanionVersion, origin: OriginAuto, sent: Sent(nil, pool, r.CompanionVersion)}
		update, err := s.needsUpdate(ctx, q, in)
		if err != nil {
			return err
		}
		if len(in.sent) == 0 || update {
			continue // nothing to make one from, or nothing a fix could change
		}
		fix, err := s.ask(ctx, tx, tenantID, in)
		if err != nil {
			return err
		}
		fixes = append(fixes, FixBrief{Read: fix.Read, Version: fix.CompanionVersion, Origin: OriginAuto, Status: fix.Status, Reason: orZero(fix.Reason), AskedAt: fix.AskedAt})
	}
	return nil
}

// addOutcomes counts how the fixes a companion used did, for those applied or
// being tried (as the system: any recruiter's companion reports).
func (s *Service) addOutcomes(ctx context.Context, tx pgx.Tx, tenantID string, reports []FixReport) error {
	if len(reports) == 0 {
		return nil
	}
	ids := make([]string, 0, len(reports))
	for _, r := range reports {
		if !slices.Contains(ids, r.Fix) {
			ids = append(ids, r.Fix)
		}
	}
	return database.AsSystem(ctx, tx, tenantID, func() error {
		q := store.New(tx)
		rows, err := q.UsedFixes(ctx, ids)
		if err != nil {
			return err
		}
		for _, row := range rows {
			var out Outcome
			if err := json.Unmarshal(row.Outcome, &out); err != nil {
				return err
			}
			window := watchWindow
			if row.Status == FixTrial {
				window = 0 // a trial's counts gather until it is over
			}
			for _, r := range reports {
				if r.Fix == row.ID {
					out = out.Add(r, s.now(), window)
				}
			}
			data, err := json.Marshal(out)
			if err != nil {
				return err
			}
			if err := q.SetOutcome(ctx, store.SetOutcomeParams{ID: row.ID, Outcome: data}); err != nil {
				return err
			}
		}
		return nil
	})
}
