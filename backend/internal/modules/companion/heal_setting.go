package companion

// The agency's choice of what HyPlug does by itself when a read keeps failing
// (Settings > LinkedIn companion): try a sure fix, only suggest one, or
// nothing until an owner or admin asks. Until someone chooses, it tries.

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

// HealSetting is the choice, whether the agency's AI may be asked, and
// whether a companion that can try fixes is in use.
type HealSetting struct {
	Mode         string
	Version      int // 0: nobody chose yet
	AIReady      bool
	TrialCapable bool
}

func healSetting(ctx context.Context, q *store.Queries) (HealSetting, error) {
	row, err := q.GetHealSetting(ctx)
	if database.IsNoRows(err) {
		return HealSetting{Mode: HealTrial}, nil
	}
	return HealSetting{Mode: row.Mode, Version: int(row.Version)}, err
}

func (s *Service) fullHealSetting(ctx context.Context, tx pgx.Tx, tenantID string) (HealSetting, error) {
	q := store.New(tx)
	out, err := healSetting(ctx, q)
	if err != nil {
		return HealSetting{}, err
	}
	if s.ai != nil {
		if _, out.AIReady, err = s.ai.Allowed(ctx, tx, tenantID, FixFeature); err != nil {
			return HealSetting{}, err
		}
	}
	out.TrialCapable, err = q.TrialCapable(ctx)
	return out, err
}

// HealSetting reads the agency's choice.
func (s *Service) HealSetting(ctx context.Context, p authz.Principal) (HealSetting, error) {
	var out HealSetting
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = s.fullHealSetting(ctx, tx, p.TenantID)
		return err
	})
	return out, err
}

// SetHealSetting changes the choice over the version read; a fix being tried
// stops being tried when HyPlug may no longer try, and waits.
func (s *Service) SetHealSetting(ctx context.Context, p authz.Principal, mode string, version int) (HealSetting, error) {
	if mode != HealOff && mode != HealSuggest && mode != HealTrial {
		return HealSetting{}, apperr.Validation(apperr.FieldErrors{{Field: "mode", Message: "is off, suggest or trial"}})
	}
	var out HealSetting
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := q.LockHealing(ctx); err != nil {
			return err
		}
		before, err := healSetting(ctx, q)
		if err != nil {
			return err
		}
		if before.Version != version {
			return apperr.New(api.ErrorCodeCOMPANIONSELFHEALCHANGED, "Someone else changed this setting. Look at it again, then choose.")
		}
		if _, err := q.SetHealSetting(ctx, store.SetHealSettingParams{Mode: mode, Version: int32(version)}); err != nil { //nolint:gosec // the version just read
			return err
		}
		if before.Mode != mode {
			if err := audit.Record(ctx, tx, audit.Entry{Action: "companion_self_heal.changed", EntityType: "companion_self_heal", EntityID: p.TenantID,
				Changes: map[string]any{"mode": map[string]any{"from": before.Mode, "to": mode}}}); err != nil {
				return err
			}
		}
		if mode != HealTrial {
			row, err := q.TrialFix(ctx)
			if err != nil && !database.IsNoRows(err) {
				return err
			}
			if err == nil {
				fix, err := fixOf(row)
				if err != nil {
					return err
				}
				if err := s.endTrial(ctx, tx, fix, NoteSuggest); err != nil {
					return err
				}
			}
		}
		out, err = s.fullHealSetting(ctx, tx, p.TenantID)
		return err
	})
	return out, err
}
