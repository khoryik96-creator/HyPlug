package companion

// A fix (1.207.0; healing 1.264.0): asked for by an owner or admin, or by
// HyPlug itself when a read keeps failing (heal.go), from the read's page
// samples; made on the AI worker (companion.suggest_fix) from what the pages
// it was rescued on and worked on show and, when that is not enough, by the
// agency's AI, each candidate checked on every sample. The answer is checked
// again here and kept: one HyPlug asked for itself and that is sure is tried
// (trial.go), any other waits for an owner or admin. The audit log says what
// was asked, suggested, applied or undone with the places and counts only,
// never a sample; nothing of it reaches the logs.

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion/internal/store"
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

// Fix is a fix as it is now.
type Fix struct {
	ID, Read, CompanionVersion, Status, Origin, AskedBy string
	Reason, Note, Confidence                            *string
	Changes                                             []FixChange
	Evidence                                            Evidence
	Outcome                                             Outcome
	TrialStartedAt, TrialEndsAt                         *time.Time
	AskedAt                                             time.Time
	DecidedAt                                           *time.Time
}

func fixOf(r store.CompanionFix) (Fix, error) {
	f := Fix{ID: r.ID, Read: r.Read, CompanionVersion: r.CompanionVersion, Status: r.Status, Origin: r.Origin, AskedBy: r.AskedBy,
		Reason: r.Reason, Note: r.Note, Confidence: r.Confidence, TrialStartedAt: r.TrialStartedAt, TrialEndsAt: r.TrialEndsAt,
		AskedAt: r.AskedAt, DecidedAt: r.DecidedAt}
	for _, part := range []struct {
		data []byte
		into any
	}{{r.Changes, &f.Changes}, {r.Evidence, &f.Evidence}, {r.Outcome, &f.Outcome}} {
		if len(part.data) == 0 {
			continue
		}
		if err := json.Unmarshal(part.data, part.into); err != nil {
			return Fix{}, err
		}
	}
	return f, nil
}

// recentFixes are the newest fix of each read and version, and those applied or being tried.
func recentFixes(ctx context.Context, q *store.Queries) ([]Fix, error) {
	rows, err := q.RecentFixes(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]Fix, 0, len(rows))
	for _, r := range rows {
		f, err := fixOf(r)
		if err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, nil
}

// SuggestFix has a fix made for a read, from its newest page sample and the
// others kept of it; one being made is returned as it is.
func (s *Service) SuggestFix(ctx context.Context, p authz.Principal, read, version string) (Fix, error) {
	var out Fix
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		sample, err := sampleIn(ctx, tx, read, version)
		if err != nil {
			return err
		}
		hash, _, err := pageHash(sample.Nodes)
		if err != nil {
			return err
		}
		pool, err := poolOf(ctx, tx, read)
		if err != nil {
			return err
		}
		primary := &poolSample{Sample: sample.Sample, ID: "page", Version: version, KeptAt: sample.KeptAt}
		for i := range pool {
			if h, _, err := pageHash(pool[i].Nodes); err == nil && h == hash {
				primary = &pool[i]
			}
		}
		out, err = s.ask(ctx, tx, p.TenantID, fixAsk{read: read, version: version, origin: OriginOwner, sent: Sent(primary, pool, version)})
		return err
	})
	return out, err
}

// fixAsk is a fix to have made: for which read, by whom, from which samples.
type fixAsk struct {
	read, version, origin string
	sent                  []poolSample // the first is the page it is asked for
}

// ask keeps the ask and queues its job, or says at once why there can be no
// fix (no place of the read a fix may change; nothing to make one from).
func (s *Service) ask(ctx context.Context, tx pgx.Tx, tenantID string, in fixAsk) (Fix, error) {
	q := store.New(tx)
	ev := EvidenceOf(sentPages(in.sent))
	evidence, err := json.Marshal(ev)
	if err != nil {
		return Fix{}, err
	}
	row, err := q.AskFix(ctx, store.AskFixParams{Read: in.read, CompanionVersion: in.version, Origin: in.origin, Evidence: evidence})
	if database.IsNoRows(err) { // one being made: as it is
		if row, err = q.SuggestingFix(ctx, store.SuggestingFixParams{Read: in.read, CompanionVersion: in.version}); err != nil {
			return Fix{}, err
		}
		return fixOf(row)
	}
	if err != nil {
		return Fix{}, err
	}
	out, err := fixOf(row)
	if err != nil {
		return Fix{}, err
	}
	overrides, err := s.overrides(ctx, tx)
	if err != nil {
		return Fix{}, err
	}
	var access *api.AiAccess
	on := false
	if s.ai != nil {
		if access, on, err = s.ai.Allowed(ctx, tx, tenantID, FixFeature); err != nil {
			return Fix{}, err
		}
	}
	places := FixPlaces(s.file, in.read, lookedFor(in.sent))
	update, err := s.needsUpdate(ctx, q, in)
	if err != nil {
		return Fix{}, err
	}
	why := ""
	switch {
	case update:
		why = ReasonCompanion
	case len(places) == 0 && in.origin == OriginAuto:
		why = ReasonDeveloper
	case len(places) == 0:
		why = ReasonNoPlaces
	case !on && !slices.ContainsFunc(in.sent, func(p poolSample) bool { return p.Kind != SampleFailed && len(p.Found) > 0 }):
		why = ReasonNoAI
	}
	if why != "" { // said at once: no job, the AI not asked
		if _, err := q.FinishFix(ctx, store.FinishFixParams{ID: row.ID, Status: FixNone, Reason: &why, Changes: []byte("[]")}); err != nil {
			return Fix{}, err
		}
		out.Status, out.Reason = FixNone, &why
	} else {
		job, err := s.fixJob(row.ID, in, places, overrides)
		if err != nil {
			return Fix{}, err
		}
		job.Ai, job.UseAi = access, &on
		if _, err := jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindCompanionSuggestFix, job); err != nil {
			return Fix{}, err
		}
	}
	return out, audit.Record(ctx, tx, audit.Entry{Action: "companion_fix.asked", EntityType: "companion_fix", EntityID: row.ID,
		Changes: map[string]any{"read": in.read, "companionVersion": in.version, "origin": in.origin, "places": len(places),
			"samples": len(in.sent), "elements": len(in.sent[0].Nodes)}})
}

// lookedFor are the places the failed and rescued samples say the read looked for.
func lookedFor(sent []poolSample) []string {
	var out []string
	for _, p := range sent {
		if p.Kind != SampleWorked {
			out = append(out, p.Keys...)
		}
	}
	return out
}

// needsUpdate reports whether the pages an older companion sent show that its
// own code reads them: no fix would change that, only updating it.
func (s *Service) needsUpdate(ctx context.Context, q *store.Queries, in fixAsk) (bool, error) {
	var its []poolSample
	for _, p := range in.sent {
		if p.Version == in.version {
			its = append(its, p)
		}
	}
	if !OnlyItsOwnWay(s.file, in.read, lookedFor(its)) {
		return false, nil
	}
	return outdatedCompanion(ctx, q, in.version)
}

// fixJob is the job that makes a fix: the places it may change with the
// values in use, and the samples (the page asked for first).
func (s *Service) fixJob(id string, in fixAsk, places []string, overrides []Override) (api.CompanionSuggestFixJob, error) {
	origin := api.CompanionFixOrigin(in.origin)
	job := api.CompanionSuggestFixJob{FixId: id, Read: in.read, Origin: &origin, Places: []api.CompanionFixPlace{}, Nodes: toAPINodes(in.sent[0].Nodes)}
	recipes := []api.CompanionFixRecipePlace{}
	for _, key := range places {
		now, base := s.file.InUse(overrides, key), s.file.Base(key)
		if len(now.Recipes) > 0 {
			list, err := toAPIRecipes(now.Recipes)
			if err != nil {
				return job, err
			}
			recipes = append(recipes, api.CompanionFixRecipePlace{Key: key, Recipes: list})
			now.Selectors = base.Selectors // the companion tries its own selectors after them
		}
		if len(now.Selectors) > 0 {
			job.Places = append(job.Places, api.CompanionFixPlace{Key: key, Selectors: now.Selectors})
		}
	}
	samples := make([]api.CompanionFixSample, len(in.sent))
	for i, p := range in.sent {
		samples[i] = api.CompanionFixSample{Id: p.ID, Kind: api.CompanionSampleKind(p.Kind), Primary: i == 0, Nodes: toAPINodes(p.Nodes),
			Keys: append([]string{}, p.Keys...), Cut: p.Cut, Found: api.CompanionSampleFound{}}
		if p.Found != nil {
			samples[i].Found = p.Found
		}
	}
	job.RecipePlaces, job.Samples = &recipes, &samples
	return job, nil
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

// fixSuggested handles companion.fix_suggested: the checked fix kept (checked
// again here) when it is still being made, or why there is none; one HyPlug
// asked for itself is tried when it is sure. The AI's tokens are counted
// either way.
func (s *Service) fixSuggested(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.CompanionFixSuggestedJob
	if err := job.Decode(&in); err != nil {
		return err
	}
	q := store.New(tx)
	if err := q.LockHealing(ctx); err != nil {
		return err
	}
	row, err := q.LockFix(ctx, in.FixId)
	found := err == nil
	if err != nil && !database.IsNoRows(err) {
		return err
	}
	if s.ai != nil && (in.InputTokens > 0 || in.OutputTokens > 0) {
		var asker *string // nobody: HyPlug asked by itself
		if found && row.AskedBy != authz.SystemUserID {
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
	fix, err := fixOf(row)
	if err != nil {
		return err
	}
	if fix.Changes, err = s.keptChanges(ctx, tx, fix, in.Proposals); err != nil {
		return err
	}
	params := store.FinishFixParams{ID: in.FixId, Status: FixReady}
	if v, err := in.Model.Get(); err == nil && strings.TrimSpace(v) != "" {
		v = clip(v, maxFixModel)
		params.Model = &v
	}
	why := whyNoFix(in, len(fix.Changes))
	if why == ReasonNothingMissing { // the values HyPlug has find every place: an older companion has others
		outdated, err := outdatedCompanion(ctx, q, row.CompanionVersion)
		if err != nil {
			return err
		}
		if outdated {
			why = ReasonCompanion
		}
	}
	if in.Outcome == api.CompanionFixOutcomeFailed {
		params.Status = FixFailed
	} else if why != "" {
		params.Status = FixNone
	}
	note := ""
	if why != "" {
		why = clip(why, maxFixReason)
		params.Reason, fix.Changes = &why, nil
	} else {
		sure, unsure := fix.Evidence.Settle(fix.Changes)
		params.Confidence, note = &sure, unsure
		if fix.Origin == OriginAuto {
			if note, err = s.waitsFor(ctx, tx, fix, unsure); err != nil {
				return err
			}
		}
		if note != "" {
			params.Note = &note
		}
	}
	if params.Changes, err = json.Marshal(append([]FixChange{}, fix.Changes...)); err != nil {
		return err
	}
	if _, err := q.FinishFix(ctx, params); err != nil {
		return err
	}
	logx.From(ctx).Info("companion fix suggested", "fix_id", in.FixId, "status", params.Status, "places", len(fix.Changes))
	if err := audit.Record(ctx, tx, audit.Entry{Action: "companion_fix.suggested", EntityType: "companion_fix", EntityID: in.FixId,
		Changes: map[string]any{"read": row.Read, "status": params.Status, "places": len(fix.Changes)}}); err != nil {
		return err
	}
	if params.Status == FixReady && fix.Origin == OriginAuto && note == "" {
		return s.startTrial(ctx, tx, fix)
	}
	return nil
}

// keptChanges are the worker's proposals that pass the companion's rules, for
// places of the read a fix may change.
func (s *Service) keptChanges(ctx context.Context, tx pgx.Tx, fix Fix, in []api.CompanionFixProposal) ([]FixChange, error) {
	overrides, err := s.overrides(ctx, tx)
	if err != nil {
		return nil, err
	}
	proposals := make([]Proposal, len(in))
	for i, p := range in {
		proposals[i] = Proposal{Key: p.Key, Value: PlaceValue{Selectors: p.Selectors}, FoundBefore: p.FoundBefore, FoundAfter: p.FoundAfter}
		if p.Recipes != nil {
			if proposals[i].Value.Recipes, err = fromAPIRecipes(*p.Recipes); err != nil {
				return nil, err
			}
		}
		if p.Confidence != nil {
			proposals[i].Confidence = string(*p.Confidence)
		}
		if p.Source != nil {
			proposals[i].Source = string(*p.Source)
		}
		if p.Results != nil {
			for _, r := range *p.Results {
				got := FixResult{Sample: r.Sample, Kind: string(r.Kind), Passed: r.Passed, Found: r.Found}
				if r.Check != nil {
					got.Check = *r.Check
				}
				proposals[i].Results = append(proposals[i].Results, got)
			}
		}
	}
	return FixChanges(s.file, FixPlaces(s.file, fix.Read, nil), func(key string) PlaceValue { return s.file.InUse(overrides, key) },
		fix.Evidence.sent(), proposals), nil
}

// whyNoFix says why an answer holds no fix to keep ("": it does).
func whyNoFix(in api.CompanionFixSuggestedJob, changes int) string {
	switch {
	case in.Outcome == api.CompanionFixOutcomeFailed:
		return "The AI could not be asked: " + clip(textOf(in.Error, "no answer"), maxFixReason-40)
	case in.Outcome == api.CompanionFixOutcomeNothingMissing:
		return ReasonNothingMissing
	case changes == 0:
		if check := textOf(in.Check, ""); check != "" {
			return ReasonNoSafeFix + " Most often: " + clip(check, maxFixCheck) + "."
		}
		return ReasonNoSafeFix
	}
	return ""
}

func textOf(v interface{ Get() (string, error) }, none string) string {
	if s, err := v.Get(); err == nil && strings.TrimSpace(s) != "" {
		return s
	}
	return none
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
