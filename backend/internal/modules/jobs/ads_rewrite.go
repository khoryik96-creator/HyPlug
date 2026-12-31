package jobs

// AI rewrites of an ad's blind version, CV Studio's way: the AI worker
// paraphrases the ad without the client's identity and runs CV Studio's JD
// checks (jd.blind); the result comes back on jd.blinded and becomes the
// ad's blind version, as if a person had written it.

import (
	"context"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// AI is the company's AI provider, if it has one and allowance left this
// month, and the company's AI use, where each run's tokens are recorded
// (aiusage).
type AI interface {
	Allowed(ctx context.Context, tx pgx.Tx, tenantID, feature string) (*api.AiAccess, bool, error)
	RecordAI(ctx context.Context, tx pgx.Tx, tenantID, feature, sourceID, runKey string, userID *string, input, output int64) error
}

// RewriteOptions are how a blind ad is rewritten.
type RewriteOptions struct {
	Tone, Strength                 string // CV Studio's: professional / conversational / concise; low / medium / high
	RemoveAlso, WhyJoinUs, Context *string
	Publish                        bool // a draft goes on the careers page once it is written
}

// BlindRewrite is a rewrite run and, once done, how it went.
type BlindRewrite = store.JobAdBlindRewrite

// StartBlindRewrite queues rewriting an ad's blind version with the AI.
func (s *Service) StartBlindRewrite(ctx context.Context, p authz.Principal, adID string, o RewriteOptions) (BlindRewrite, error) {
	var out BlindRewrite
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, err := getAdRow(ctx, store.New(tx), adID)
		if err != nil {
			return err
		}
		out, err = s.startRewrite(ctx, tx, p, adFromRow(row), o, false)
		return err
	})
	return out, err
}

// AutoRewrite is how a new ad's blind version is rewritten on its own.
func AutoRewrite(publish bool) RewriteOptions {
	return RewriteOptions{Tone: "professional", Strength: "medium", Publish: publish}
}

// startRewrite queues the AI rewrite of ad's blind version in tx. With
// auto (a new ad, blinded on its own as CV Studio does on upload), an ad
// too short to rewrite, or a company without the AI, is left to the
// blind version made by the rules: no rewrite, no error.
func (s *Service) startRewrite(ctx context.Context, tx pgx.Tx, p authz.Principal, ad Ad, o RewriteOptions, auto bool) (BlindRewrite, error) {
	q := store.New(tx)
	raw := RewriteSource(ad.Details)
	if utf8.RuneCountInString(raw) < MinRewriteText {
		if auto {
			return BlindRewrite{}, nil
		}
		return BlindRewrite{}, apperr.New(api.ErrorCodeJOBADBLINDTOOSHORT, "Write the ad first: there is too little text to rewrite.")
	}
	var access *api.AiAccess
	on := false
	if s.ai != nil {
		var err error
		if access, on, err = s.ai.Allowed(ctx, tx, p.TenantID, "jd_blind"); err != nil {
			return BlindRewrite{}, err
		}
	}
	if !on {
		if auto {
			return BlindRewrite{}, nil
		}
		return BlindRewrite{}, apperr.New(api.ErrorCodeJOBADBLINDAIOFF,
			"Rewriting needs the AI: set up an AI provider in Settings, or wait for next month's allowance.")
	}
	client, err := s.clientOf(ctx, tx, ad.JobID)
	if err != nil {
		return BlindRewrite{}, err
	}
	blind := Blind(ad.Details, client)
	out, err := q.InsertBlindRewrite(ctx, store.InsertBlindRewriteParams{
		AdID: ad.ID, Tone: o.Tone, Strength: o.Strength, SourceHash: strPtr(SourceHash(ad.Details)), // the ad it is made from
		// Only a draft: one on the careers page now stays off it if it is taken down meanwhile, a closed one stays closed.
		Publish: o.Publish && ad.Details.Status == "draft" && ad.Details.PublishBlind,
	})
	if err != nil {
		return BlindRewrite{}, err
	}
	if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindJdBlind, api.JdBlindJob{
		RewriteId: out.ID, Raw: raw, CompanyName: client.Name, Industry: nullable.NewNullNullable[string](),
		Location: orNull(blind.Location), WorkMode: orNull(strPtr(WorkMode(ad.Details))),
		ClientDescription: orNull(ad.Details.ClientDescription), Context: orNull(o.Context),
		RemoveAlso: orNull(strPtr(RemoveAlso(o.RemoveAlso, client))), WhyJoinUs: orNull(o.WhyJoinUs),
		Tone: api.BlindRewriteTone(o.Tone), Strength: api.BlindRewriteStrength(o.Strength), Ai: access,
	}); err != nil {
		return BlindRewrite{}, err
	}
	return out, audit.Record(ctx, tx, audit.Entry{Action: "job_ad.blind_rewrite_started", EntityType: "job_ad", EntityID: ad.ID, Changes: map[string]any{
		"rewriteId": out.ID, "tone": o.Tone, "strength": o.Strength, "auto": auto, "publish": out.Publish,
	}})
}

// ListBlindRewrites returns an ad's latest rewrites, newest first.
func (s *Service) ListBlindRewrites(ctx context.Context, p authz.Principal, adID string) ([]BlindRewrite, error) {
	var out []BlindRewrite
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := getAdRow(ctx, q, adID)
		if err != nil {
			return err
		}
		if out, err = q.ListBlindRewrites(ctx, adID); err != nil {
			return err
		}
		for i, r := range out {
			if r.PublishProblem == nil || r.FinishedAt == nil {
				continue
			}
			job, err := getRow(ctx, q, row.JobOrderID)
			if err != nil {
				return err
			}
			out[i].PublishProblem = nonEmpty(KeptOff(r.PublishProblem, *r.FinishedAt, adFromRow(row).Details, row.UpdatedAt, job.Status, s.today()))
		}
		return nil
	})
	return expireStale(out, time.Now()), err
}

// RewriteGivesUpAfter is how long a rewrite may stay queued before it is
// shown as failed: its AI job died (the worker stopped, or every attempt
// failed) and no answer will come. An answer that still arrives is used.
const RewriteGivesUpAfter = 30 * time.Minute

// expireStale shows rewrites queued for too long as failed, so the ad can be
// rewritten again.
func expireStale(runs []BlindRewrite, now time.Time) []BlindRewrite {
	for i, r := range runs {
		if r.Status == "queued" && now.Sub(r.CreatedAt) > RewriteGivesUpAfter {
			reason := "It took too long: the AI did not answer. Try again."
			runs[i].Status, runs[i].Error = "failed", &reason
		}
	}
	return runs
}

// saveBlindRewrite handles jd.blinded: the AI's blind job description
// becomes the ad's blind version, unless it still names the client.
func (s *Service) saveBlindRewrite(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var r api.JdBlindedJob
	if err := job.Decode(&r); err != nil {
		return err
	}
	q := store.New(tx)
	run, err := q.GetBlindRewrite(ctx, r.RewriteId)
	if database.IsNoRows(err) && s.ai != nil {
		// The ad is gone: what the AI used is still counted (once).
		return s.ai.RecordAI(ctx, tx, job.TenantID, "jd_blind", r.RewriteId, "", nil, int64(r.InputTokens), int64(r.OutputTokens))
	}
	if database.IsNoRows(err) || (err == nil && run.Status != "queued") {
		return nil // a repeated result, or the ad is gone
	}
	if err != nil {
		return err
	}
	warnings := r.Warnings
	if warnings == nil {
		warnings = []string{}
	}
	published, problem := false, "" // it put the ad on the careers page, or why it could not
	finish := func(status string, reason *string) error {
		model, _ := r.Model.Get()
		if _, err := q.FinishBlindRewrite(ctx, store.FinishBlindRewriteParams{
			ID: run.ID, Status: status, Error: reason, Warnings: warnings, Retried: r.Retried,
			Publish: published, PublishProblem: nonEmpty(problem), Model: nonEmpty(model), Tokens: int32(min(max(r.InputTokens, 0)+max(r.OutputTokens, 0), 1<<30)), //nolint:gosec // bounded above
		}); err != nil || s.ai == nil {
			return err
		}
		// A rewrite run is one AI run: counted once, kept when the ad is deleted.
		return s.ai.RecordAI(ctx, tx, job.TenantID, "jd_blind", run.ID, "", &run.CreatedBy, int64(r.InputTokens), int64(r.OutputTokens))
	}
	jd, err := r.Jd.Get()
	if err != nil { // no rewrite: why
		reason := "It could not be rewritten."
		if e, err := r.Error.Get(); err == nil && e != "" {
			reason = clipText("It could not be rewritten: "+e, 2000)
		}
		return finish("failed", &reason)
	}
	row, err := getAdRow(ctx, q, run.AdID)
	if err != nil {
		return err
	}
	ad := adFromRow(row)
	client, err := s.clientOf(ctx, tx, ad.JobID)
	if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeNOTFOUND { // hidden by the Bin
		reason := "Its job was in the Bin when the AI had written it. Once the job is back, write it again."
		return finish("failed", &reason)
	}
	if err != nil {
		return err
	}
	title, text := RewriteText(jd, Blind(ad.Details, client).Title)
	if strings.TrimSpace(text) == "" { // a title alone is no ad: the rules' blind version stays
		reason := "The AI wrote no text for the ad, so the blind version made by the rules stays. Try again, or edit the blind ad yourself."
		return finish("failed", &reason)
	}
	if NamesClient(title, client) || NamesClient(text, client) { // never shown to candidates
		reason := "The AI's version still names the client, so it was not used. Try again, or edit the blind ad yourself."
		return finish("failed", &reason)
	}
	hash := SourceHash(ad.Details)
	if run.SourceHash != nil { // the ad as it was sent: later changes still mark the blind version out of date
		hash = *run.SourceHash
	}
	if _, err := q.SetAdBlindText(ctx, store.SetAdBlindTextParams{
		ID: ad.ID, BlindTitleEdit: &title, BlindDescriptionEdit: nonEmpty(text), BlindSourceHash: &hash,
	}); err != nil {
		return err
	}
	if run.Publish {
		if published, problem, err = s.publishBlind(ctx, tx, q, ad, run); err != nil {
			return err
		}
	}
	if err := finish("done", nil); err != nil {
		return err
	}
	logx.From(ctx).Info("blind ad rewritten", "rewrite_id", run.ID, "ad_id", ad.ID, "warnings", len(warnings), "published", published)
	return audit.Record(ctx, tx, audit.Entry{Action: "job_ad.blind_rewritten", EntityType: "job_ad", EntityID: ad.ID, Changes: map[string]any{
		"rewriteId": run.ID, "warnings": len(warnings), "retried": r.Retried, "published": published,
	}})
}

// publishBlind puts a draft whose blind version was just written on the
// careers page, as whoever asked for it: whether it did, and what kept it off
// that they can change (nothing when they chose otherwise themselves meanwhile).
func (s *Service) publishBlind(ctx context.Context, tx pgx.Tx, q *store.Queries, ad Ad, run BlindRewrite) (bool, string, error) {
	if ad.Details.Status != "draft" || !ad.Details.PublishBlind {
		return false, "", nil
	}
	job, err := getRow(ctx, q, ad.JobID)
	if err != nil {
		return false, "", err
	}
	if problem := PublishProblem(ad.Details, job.Status, s.today(), true); problem != "" {
		return false, problem, nil
	}
	if run.SourceHash == nil || *run.SourceHash != SourceHash(ad.Details) {
		return false, changedMeanwhile, nil
	}
	if time.Since(run.CreatedAt) > RewriteGivesUpAfter { // they were told it failed
		return false, tookTooLong, nil
	}
	n, err := q.PublishBlindAd(ctx, store.PublishBlindAdParams{ID: ad.ID, PublishedBy: run.CreatedBy, AskedAt: run.CreatedAt})
	if err != nil || n == 0 {
		return false, "", err
	}
	return true, "", audit.Record(ctx, tx, audit.Entry{Action: "job_ad.updated", EntityType: "job_ad", EntityID: ad.ID,
		Changes: audit.Diff(map[string]any{"status": "draft"}, map[string]any{"status": "published"})})
}

func orNull(s *string) nullable.Nullable[string] {
	if s == nil || strings.TrimSpace(*s) == "" {
		return nullable.NewNullNullable[string]()
	}
	return nullable.NewNullableWithValue(strings.TrimSpace(*s))
}

func strPtr(s string) *string { return &s }

func clipText(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}
