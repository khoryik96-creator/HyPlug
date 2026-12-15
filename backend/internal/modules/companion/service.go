package companion

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Service holds the companion use cases.
type Service struct {
	pool *pgxpool.Pool
	file PageLocations
	ai   AI // nil: no suggested fixes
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
	Sample           *Sample // a failed page's private sample (1.207.0)
}

// PageLocations returns the page locations served to the agency (the
// server's, with its applied fixes over them) and the actions turned off.
func (s *Service) PageLocations(ctx context.Context, p authz.Principal) (PageLocations, []string, error) {
	var off []string
	var served PageLocations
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
		served, err = s.served(ctx, tx)
		return err
	})
	return served, off, err
}

// served is the page locations the agency's companions are given.
func (s *Service) served(ctx context.Context, tx pgx.Tx) (PageLocations, error) {
	rows, err := store.New(tx).Overrides(ctx)
	if err != nil {
		return PageLocations{}, err
	}
	over := make(map[string][]string, len(rows))
	for _, r := range rows {
		over[r.Key] = r.Selectors
	}
	return Served(s.file, over), nil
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
	served, err := s.served(ctx, tx)
	if err != nil {
		return Overview{}, err
	}
	out := Overview{Version: served.Version, Actions: make([]ActionState, len(Actions))}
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
			Failed: int(r.Failed), LastFailedAt: r.LastFailedAt, Outline: r.Outline, SampleAt: r.SampleAt}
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
// or private sample of the page a read failed on). The counts are the
// companion's own, not the agency's records: no audit entry (one would be
// written every few minutes per recruiter), and days over 30 are forgotten.
// A sample is kept only when it passes CheckSample (else it is left out, the
// counts kept), audited with its counts only.
func (s *Service) ReportReads(ctx context.Context, p authz.Principal, r Report) error {
	reads := MergeReads(r.Reads)
	sample := s.checkedSample(ctx, r.Sample)
	var outline []byte
	if r.OutlineRead != "" && len(r.Outline) > 0 {
		var err error
		if outline, err = json.Marshal(r.Outline); err != nil {
			return err
		}
	}
	if len(reads) == 0 && outline == nil && sample == nil {
		return nil
	}
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		for _, c := range reads {
			if err := q.CountReads(ctx, store.CountReadsParams{Read: c.Read, CompanionVersion: r.CompanionVersion,
				Worked: int32(min(c.Worked, 1_000_000)), Failed: int32(min(c.Failed, 1_000_000))}); err != nil { //nolint:gosec // capped (and never below 0: MergeReads)
				return err
			}
		}
		if outline != nil {
			if err := q.KeepOutline(ctx, store.KeepOutlineParams{Read: r.OutlineRead, CompanionVersion: r.CompanionVersion, Outline: outline}); err != nil {
				return err
			}
		}
		if sample != nil {
			if err := keepSample(ctx, tx, r.CompanionVersion, *sample); err != nil {
				return err
			}
		}
		if err := q.ForgetOldSamples(ctx); err != nil {
			return err
		}
		return q.ForgetOldReads(ctx)
	})
}
