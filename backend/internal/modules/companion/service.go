package companion

import (
	"context"
	"encoding/json"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// Service holds the companion use cases.
type Service struct {
	pool *pgxpool.Pool
	file PageLocations
	ai   AI // nil: fixes are made from the pages alone
	now  func() time.Time
}

// ActionState is one action, on or off for the agency.
type ActionState struct {
	Action string
	OffAt  *time.Time // nil: on
}

// ReadSummary is how a read went lately, by companion version.
type ReadSummary struct {
	Read, CompanionVersion string
	Worked, Failed         int
	Rescued, Doubted       int // of worked: by the companion's own fallback only; with a value that did not look right
	RecentWorked           int // of these, today and yesterday
	RecentFailed           int
	LastFailedAt           *time.Time
	Outline                json.RawMessage // nil: none kept
	SampleAt               *time.Time      // nil: no page sample kept
}

// Overview is the actions, how the reads went and the suggested fixes (Settings).
type Overview struct {
	Actions []ActionState
	Reads   []ReadSummary
	Version int
	Fixes   []Fix
}

// OutlineNode is one element of a failed page's outline: no text.
type OutlineNode struct {
	Tag     string   `json:"tag"`
	ID      string   `json:"id,omitempty"`
	Classes []string `json:"classes,omitempty"`
	Depth   int      `json:"depth"`
}

// Report is what the companion tells HyPlug about its reads.
type Report struct {
	CompanionVersion string
	Reads            []ReadCount
	OutlineRead      string
	Outline          []OutlineNode
	Samples          []Sample    // private page samples (1.207.0; those it was rescued on or worked on, 1.264.0)
	Fixes            []FixReport // how the served fixes did (1.264.0)
}

// Heal is what a companion from 1.26.0 heals with: the applied fixes, the one
// being tried, and the reads HyPlug would like a working page of.
type Heal struct {
	FileVersion int
	Find        map[string][]string // the file's own places, while those served beside it have the fixes over them (nil: they are the same)
	Fixed       []ServedFix
	TrialID     string // "": none
	TrialUntil  time.Time
	Trial       []ServedFix
	Baseline    []string
}

// maxBaseline is how many reads a companion is asked a working page of at once.
const maxBaseline = 10

// PageLocations returns the page locations served to the agency (the
// server's, with its applied fixes over them), what a newer companion heals
// with, and the actions turned off.
func (s *Service) PageLocations(ctx context.Context, p authz.Principal) (PageLocations, Heal, []string, error) {
	var off []string
	var served PageLocations
	var heal Heal
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		rows, err := store.New(tx).OffActions(ctx)
		if err != nil {
			return err
		}
		for _, r := range rows {
			if IsAction(r.Action) {
				off = append(off, r.Action)
			}
		}
		overrides, err := s.overrides(ctx, tx)
		if err != nil {
			return err
		}
		served = Served(s.file, overrides)
		if heal, err = s.healing(ctx, tx, overrides); served.Version != s.file.Version {
			heal.Find = s.file.Find
		}
		return err
	})
	return served, heal, off, err
}

// overrides are the places the agency's applied fixes changed.
func (s *Service) overrides(ctx context.Context, tx pgx.Tx) ([]Override, error) {
	rows, err := store.New(tx).Overrides(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]Override, len(rows))
	for i, r := range rows {
		out[i] = Override{Key: r.Key, FixID: r.FixID, Value: PlaceValue{Selectors: r.Selectors}}
		if len(r.Recipes) > 0 {
			if err := json.Unmarshal(r.Recipes, &out[i].Value.Recipes); err != nil {
				return nil, err
			}
		}
		if len(r.Base) > 0 {
			out[i].Base = &PlaceValue{}
			if err := json.Unmarshal(r.Base, out[i].Base); err != nil {
				return nil, err
			}
		}
	}
	return out, nil
}

// healing is what a companion from 1.26.0 is given beside the page locations.
func (s *Service) healing(ctx context.Context, tx pgx.Tx, overrides []Override) (Heal, error) {
	q := store.New(tx)
	out := Heal{FileVersion: s.file.Version, Fixed: ServedFixes(s.file, overrides), Baseline: []string{}}
	row, err := q.TrialFix(ctx)
	if err != nil && !database.IsNoRows(err) {
		return Heal{}, err
	}
	if err == nil && row.TrialEndsAt != nil && s.now().Before(*row.TrialEndsAt) {
		fix, err := fixOf(row)
		if err != nil {
			return Heal{}, err
		}
		if out.Trial = TrialFixes(s.file, fix.ID, fix.Changes); len(out.Trial) > 0 {
			out.TrialID, out.TrialUntil = fix.ID, *row.TrialEndsAt
		}
	}
	set, err := healSetting(ctx, q)
	if err != nil || set.Mode == HealOff {
		return out, err
	}
	wanted, err := q.WantedBaselines(ctx)
	if err != nil {
		return Heal{}, err
	}
	for _, read := range FixableReads(s.file) {
		if slices.Contains(wanted, read) && len(out.Baseline) < maxBaseline {
			out.Baseline = append(out.Baseline, read)
		}
	}
	return out, nil
}

// Overview returns every action (on or off) and the last 7 days of reads.
func (s *Service) Overview(ctx context.Context, p authz.Principal) (Overview, error) {
	var out Overview
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = s.overview(ctx, tx)
		return err
	})
	return out, err
}

func (s *Service) overview(ctx context.Context, tx pgx.Tx) (Overview, error) {
	q := store.New(tx)
	offRows, err := q.OffActions(ctx)
	if err != nil {
		return Overview{}, err
	}
	offAt := map[string]time.Time{}
	for _, r := range offRows {
		offAt[r.Action] = r.OffAt
	}
	overrides, err := s.overrides(ctx, tx)
	if err != nil {
		return Overview{}, err
	}
	out := Overview{Version: Served(s.file, overrides).Version, Actions: make([]ActionState, len(Actions))}
	for i, a := range Actions {
		out.Actions[i] = ActionState{Action: a}
		if at, ok := offAt[a]; ok {
			out.Actions[i].OffAt = &at
		}
	}
	reads, err := q.RecentReads(ctx)
	if err != nil {
		return Overview{}, err
	}
	out.Reads = make([]ReadSummary, len(reads))
	for i, r := range reads {
		out.Reads[i] = ReadSummary{Read: r.Read, CompanionVersion: r.CompanionVersion, Worked: int(r.Worked),
			Failed: int(r.Failed), Rescued: int(r.Rescued), Doubted: int(r.Doubted), RecentWorked: int(r.RecentWorked), RecentFailed: int(r.RecentFailed),
			LastFailedAt: r.LastFailedAt, Outline: r.Outline, SampleAt: r.SampleAt}
	}
	out.Fixes, err = recentFixes(ctx, q)
	return out, err
}

// SetAction turns an action off (or on again) for everyone in the agency.
func (s *Service) SetAction(ctx context.Context, p authz.Principal, action string, off bool) (Overview, error) {
	var out Overview
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		changed, verb := int64(0), "enabled"
		var err error
		if off {
			changed, err = q.TurnOff(ctx, action)
			verb = "disabled"
		} else {
			changed, err = q.TurnOn(ctx, action)
		}
		if err != nil {
			return err
		}
		if changed > 0 {
			if err := audit.Record(ctx, tx, audit.Entry{Action: "companion_action." + verb, EntityType: "companion_action",
				EntityID: action, Changes: map[string]any{"off": map[string]any{"from": !off, "to": off}}}); err != nil {
				return err
			}
		}
		out, err = s.overview(ctx, tx)
		return err
	})
	return out, err
}

// ReportReads counts how the companion's reads went (and keeps the outline
// or private samples of their pages), then looks at whether something is to
// be healed (Heal). The counts are the companion's own, not the agency's
// records: no audit entry (one would be written every few minutes per
// recruiter), and days over 30 are forgotten. A sample is kept only when it
// passes CheckSample (else it is left out, the rest kept), audited with its
// counts only.
func (s *Service) ReportReads(ctx context.Context, p authz.Principal, r Report) error {
	reads := MergeReads(r.Reads)
	var samples []Sample
	for _, in := range r.Samples {
		if ok := s.checkedSample(ctx, in); ok != nil {
			samples = append(samples, *ok)
		}
	}
	var outline []byte
	if r.OutlineRead != "" && len(r.Outline) > 0 {
		var err error
		if outline, err = json.Marshal(r.Outline); err != nil {
			return err
		}
	}
	if len(reads) == 0 && outline == nil && len(samples) == 0 && len(r.Fixes) == 0 {
		return nil
	}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if len(samples) > 0 || len(r.Fixes) > 0 {
			// Before any page or fix is locked, as everything that decides on them does: never each waiting for the other.
			if err := q.LockHealing(ctx); err != nil {
				return err
			}
		}
		for _, c := range reads {
			if err := q.CountReads(ctx, store.CountReadsParams{Read: c.Read, CompanionVersion: r.CompanionVersion,
				Worked: counted(c.Worked), Failed: counted(c.Failed), Rescued: counted(c.Rescued), Doubted: counted(c.Doubted)}); err != nil {
				return err
			}
		}
		if outline != nil {
			if err := q.KeepOutline(ctx, store.KeepOutlineParams{Read: r.OutlineRead, CompanionVersion: r.CompanionVersion, Outline: outline}); err != nil {
				return err
			}
		}
		for _, sample := range samples {
			if sample.Kind == SampleFailed {
				if err := keepSample(ctx, tx, r.CompanionVersion, sample); err != nil {
					return err
				}
			}
			if NothingFilledIn(s.file, sample) {
				continue // an ordinary page: no fix can be made from it, nor checked on it
			}
			if err := keepPool(ctx, tx, r.CompanionVersion, sample); err != nil {
				return err
			}
		}
		if err := s.addOutcomes(ctx, tx, p.TenantID, r.Fixes); err != nil {
			return err
		}
		if err := q.ForgetOldSamples(ctx); err != nil {
			return err
		}
		if err := q.ForgetOldPool(ctx); err != nil {
			return err
		}
		return q.ForgetOldReads(ctx)
	})
	if err != nil {
		return err
	}
	if len(r.Fixes) > 0 || slices.ContainsFunc(reads, func(c ReadCount) bool { return c.Failed > 0 || c.Rescued > 0 || c.Doubted > 0 }) {
		if err := s.Heal(ctx, p.TenantID); err != nil { // the report is kept either way; the hourly round looks again
			logx.From(ctx).Warn("companion healing failed", "error", err)
		}
	}
	return nil
}

// counted is a count of one report, capped (never below 0: MergeReads).
func counted(n int) int32 { return int32(min(n, 1_000_000)) } //nolint:gosec // capped
