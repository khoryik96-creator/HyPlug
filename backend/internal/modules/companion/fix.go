package companion

// A suggested fix (1.207.0): asked for by an owner or admin from a read's
// newest page sample, written by the agency's AI on the AI worker
// (companion.suggest_fix, which checks each selector against the sample),
// kept for them to apply, dismiss or later undo. The audit log says what was
// asked, suggested, applied or undone with the places and counts only, never
// the sample; nothing of it reaches the logs.

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// AI is the agency's AI, if it has one and allowance left this month, and
// its use, where each run's tokens are recorded (aiusage).
type AI interface {
	Allowed(ctx context.Context, tx pgx.Tx, tenantID, feature string) (*api.AiAccess, bool, error)
	RecordAI(ctx context.Context, tx pgx.Tx, tenantID, feature, sourceID, runKey string, userID *string, input, output int64) error
}

// Fix is a suggested fix as it is now.
type Fix struct {
	ID, Read, CompanionVersion, Status string
	Reason                             *string
	Changes                            []FixChange
	AskedAt                            time.Time
	DecidedAt                          *time.Time
}

func fixOf(id, read, version, status string, reason *string, changes []byte, askedAt time.Time, decidedAt *time.Time) (Fix, error) {
	f := Fix{ID: id, Read: read, CompanionVersion: version, Status: status, Reason: reason, AskedAt: askedAt, DecidedAt: decidedAt}
	if len(changes) == 0 {
		return f, nil
	}
	return f, json.Unmarshal(changes, &f.Changes)
}

// recentFixes are the newest fix of each read and version, and those applied.
func recentFixes(ctx context.Context, q *store.Queries) ([]Fix, error) {
	rows, err := q.RecentFixes(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]Fix, 0, len(rows))
	for _, r := range rows {
		f, err := fixOf(r.ID, r.Read, r.CompanionVersion, r.Status, r.Reason, r.Changes, r.AskedAt, r.DecidedAt)
		if err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, nil
}

// SuggestFix has the AI suggest new selectors for a read, from its newest
// page sample; one being suggested is returned as it is.
func (s *Service) SuggestFix(ctx context.Context, p authz.Principal, read, version string) (Fix, error) {
	var out Fix
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		sample, err := sampleIn(ctx, tx, read, version)
		if err != nil {
			return err
		}
		var access *api.AiAccess
		on := false
		if s.ai != nil {
			if access, on, err = s.ai.Allowed(ctx, tx, p.TenantID, FixFeature); err != nil {
				return err
			}
		}
		if !on {
			return apperr.New(api.ErrorCodeCOMPANIONFIXAIOFF, "Suggesting a fix needs the AI: set up an AI provider (Settings › AI provider), or wait for this month's AI allowance.")
		}
		q := store.New(tx)
		row, err := q.AskFix(ctx, store.AskFixParams{Read: read, CompanionVersion: version})
		if database.IsNoRows(err) { // one being suggested: as it is
			got, err := q.SuggestingFix(ctx, store.SuggestingFixParams{Read: read, CompanionVersion: version})
			if err != nil {
				return err
			}
			out, err = fixOf(got.ID, got.Read, got.CompanionVersion, got.Status, got.Reason, got.Changes, got.AskedAt, got.DecidedAt)
			return err
		}
		if err != nil {
			return err
		}
		if out, err = fixOf(row.ID, row.Read, row.CompanionVersion, row.Status, row.Reason, row.Changes, row.AskedAt, row.DecidedAt); err != nil {
			return err
		}
		served, err := s.served(ctx, tx)
		if err != nil {
			return err
		}
		places := FixPlaces(served, read, sample.Keys)
		if len(places) == 0 { // nothing a fix can change: said at once, the AI not asked
			why := ReasonNoPlaces
			if _, err := q.FinishFix(ctx, store.FinishFixParams{ID: row.ID, Status: FixNone, Reason: &why, Changes: []byte("[]")}); err != nil {
				return err
			}
			out.Status, out.Reason = FixNone, &why
		} else if err := s.queueFix(ctx, tx, p.TenantID, row.ID, read, places, sample.Nodes, access); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "companion_fix.asked", EntityType: "companion_fix", EntityID: row.ID,
			Changes: map[string]any{"read": read, "companionVersion": version, "places": len(places), "elements": len(sample.Nodes)}})
	})
	return out, err
}

func (s *Service) queueFix(ctx context.Context, tx pgx.Tx, tenantID, id, read string, places []Place, nodes []SampleNode, access *api.AiAccess) error {
	job := api.CompanionSuggestFixJob{FixId: id, Read: read, Ai: access, Places: make([]api.CompanionFixPlace, len(places)),
		Nodes: toAPINodes(nodes)}
	for i, p := range places {
		job.Places[i] = api.CompanionFixPlace{Key: p.Key, Selectors: p.Selectors}
	}
	_, err := jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindCompanionSuggestFix, job)
	return err
}

// The longest reason and model name kept (companion_fix's checks).
const (
	maxFixReason = 500
	maxFixModel  = 200
)

func clip(s string, n int) string {
	if r := []rune(strings.TrimSpace(s)); len(r) > n {
		return strings.TrimSpace(string(r[:n]))
	}
	return strings.TrimSpace(s)
}

// fixSuggested handles companion.fix_suggested: the checked selectors kept
// (checked again here) when the fix is still being suggested, or why there
// are none; the AI's tokens are counted either way.
func (s *Service) fixSuggested(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.CompanionFixSuggestedJob
	if err := job.Decode(&in); err != nil {
		return err
	}
	q := store.New(tx)
	row, err := q.LockFix(ctx, in.FixId)
	found := err == nil
	if err != nil && !database.IsNoRows(err) {
		return err
	}
	if s.ai != nil && (in.InputTokens > 0 || in.OutputTokens > 0) {
		var asker *string
		if found {
			asker = &row.AskedBy
		}
		if err := s.ai.RecordAI(ctx, tx, job.TenantID, FixFeature, in.FixId, "", asker,
			int64(max(in.InputTokens, 0)), int64(max(in.OutputTokens, 0))); err != nil {
			return err
		}
	}
	if !found || row.Status != FixSuggesting {
		return nil // forgotten meanwhile, or answered already
	}
	served, err := s.served(ctx, tx)
	if err != nil {
		return err
	}
	var looked []string // the places the sample says the read looked for (none: gone meanwhile)
	if got, err := q.GetSample(ctx, store.GetSampleParams{Read: row.Read, CompanionVersion: row.CompanionVersion}); err == nil {
		looked = got.Keys
	} else if !database.IsNoRows(err) {
		return err
	}
	proposals := make([]Proposal, len(in.Proposals))
	for i, p := range in.Proposals {
		proposals[i] = Proposal{Key: p.Key, Selectors: p.Selectors, FoundBefore: p.FoundBefore, FoundAfter: p.FoundAfter}
	}
	changes := FixChanges(FixPlaces(served, row.Read, looked), proposals)
	params := store.FinishFixParams{ID: in.FixId, Status: FixReady}
	if v, err := in.Model.Get(); err == nil && strings.TrimSpace(v) != "" {
		v = clip(v, maxFixModel)
		params.Model = &v
	}
	var why string
	switch {
	case in.Outcome == api.CompanionFixOutcomeFailed:
		why = "The AI could not be asked: " + clip(errorText(in.Error), maxFixReason-40)
		params.Status = FixFailed
	case in.Outcome == api.CompanionFixOutcomeNothingMissing:
		why, params.Status = ReasonNothingMissing, FixNone
	case len(changes) == 0:
		why, params.Status = ReasonNoSafeFix, FixNone
	}
	if why != "" {
		why = clip(why, maxFixReason)
		params.Reason = &why
		changes = nil
	}
	if params.Changes, err = json.Marshal(append([]FixChange{}, changes...)); err != nil {
		return err
	}
	if _, err := q.FinishFix(ctx, params); err != nil {
		return err
	}
	logx.From(ctx).Info("companion fix suggested", "fix_id", in.FixId, "status", params.Status, "places", len(changes))
	return audit.Record(ctx, tx, audit.Entry{Action: "companion_fix.suggested", EntityType: "companion_fix", EntityID: in.FixId,
		Changes: map[string]any{"read": row.Read, "status": params.Status, "places": len(changes)}})
}

func errorText(v interface{ Get() (string, error) }) string {
	if s, err := v.Get(); err == nil && strings.TrimSpace(s) != "" {
		return s
	}
	return "no answer"
}

// fixDead handles a companion.suggest_fix job given up, or a
// companion.fix_suggested one whose answer could not be kept: it failed
// (never "being suggested" for ever).
func (s *Service) fixDead(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in struct {
		FixID string `json:"fixId"`
	}
	if err := job.Decode(&in); err != nil || in.FixID == "" {
		return nil //nolint:nilerr // an invalid job names no fix to mark
	}
	why := ReasonGaveUp
	_, err := store.New(tx).FinishFix(ctx, store.FinishFixParams{ID: in.FixID, Status: FixFailed, Reason: &why, Changes: []byte("[]")})
	return err
}
