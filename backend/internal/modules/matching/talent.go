package matching

// AI candidate search, CV Studio's AI Crawler on the company's own
// candidates: the boolean and filters choose who may be considered, a job
// description orders them, the first ones are sent to the AI (CVs without
// names, contact details or salary; none who withdrew consent), and the
// AI's ranking comes back on talent.ranked.

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// StartTalentSearch finds the candidates to consider and asks the AI to rank them.
func (s *Service) StartTalentSearch(ctx context.Context, p authz.Principal, in api.TalentSearchInput) (store.TalentSearch, error) {
	jd := ""
	if in.Jd != nil {
		jd = strings.TrimSpace(*in.Jd)
	}
	boolean := ""
	if in.Search.Boolean != nil {
		boolean = strings.TrimSpace(*in.Search.Boolean)
	}
	if jd == "" && boolean == "" {
		return store.TalentSearch{}, apperr.Validation(apperr.FieldErrors{{Field: "jd", Message: "add a job description, or a boolean to search with"}})
	}
	if err := mayReadCVs(p); err != nil {
		return store.TalentSearch{}, err
	}
	rank := TalentRankDefault
	if in.Rank != nil {
		rank = *in.Rank
	}
	strict := in.Strict != nil && *in.Strict
	var out store.TalentSearch
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		ai, err := s.on(ctx, tx)
		if err != nil {
			return err
		}
		if err := s.withinAllowance(ctx, tx, p.TenantID, "talent_search"); err != nil {
			return err
		}
		pool, order, err := s.talentPool(ctx, tx, p, jd, in.Search)
		if err != nil {
			return err
		}
		sent, cands, err := s.pickForAI(ctx, tx, p, order, rank, nil)
		if err != nil {
			return err
		}
		filters, err := json.Marshal(in.Search)
		if err != nil {
			return err
		}
		params := store.InsertTalentSearchParams{
			Status: "queued", Jd: nonBlank(jd), Boolean: nonBlank(boolean), Filters: filters, Strict: strict,
			Considered: int32(len(pool)), Sent: orNone(sent), //nolint:gosec // at most TalentPool
		}
		if len(sent) == 0 {
			none := "No candidates match the boolean and filters (or those who do withdrew consent), so nothing was sent to the AI. Loosen the search and try again."
			params.Status, params.Summary = "done", &none
		}
		if out, err = store.New(tx).InsertTalentSearch(ctx, params); err != nil {
			return err
		}
		if len(sent) > 0 {
			if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindTalentRank, api.TalentRankJob{
				SearchId: out.ID, Requirements: talentAsked(jd, in.Search), Strict: strict, Candidates: cands, Ai: ai,
			}); err != nil {
				return err
			}
		}
		// Counts only: the search may hold a salary cap, never written to the audit log.
		return audit.Record(ctx, tx, audit.Entry{Action: "talent_search.started", EntityType: "talent_search", EntityID: out.ID,
			Changes: map[string]any{"withJd": jd != "", "withBoolean": boolean != "", "considered": len(pool), "sent": len(sent)}})
	})
	return out, err
}

// TalentSearch returns one of the user's searches, and its ranking.
func (s *Service) TalentSearch(ctx context.Context, p authz.Principal, id string) (api.TalentSearch, error) {
	var out api.TalentSearch
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, err := store.New(tx).GetTalentSearch(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("talent search")
		}
		if err != nil {
			return err
		}
		out, err = s.talentToAPI(ctx, tx, row)
		return err
	})
	return out, err
}

// TalentSearches returns the user's latest searches.
func (s *Service) TalentSearches(ctx context.Context, p authz.Principal) ([]api.TalentSearch, error) {
	out := []api.TalentSearch{}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		rows, err := store.New(tx).ListTalentSearches(ctx)
		if err != nil {
			return err
		}
		for _, r := range rows {
			v, err := s.talentToAPI(ctx, tx, r)
			if err != nil {
				return err
			}
			out = append(out, v)
		}
		return nil
	})
	return out, err
}

func (s *Service) talentToAPI(ctx context.Context, tx pgx.Tx, r store.TalentSearch) (api.TalentSearch, error) {
	first, next, err := s.talentRounds(ctx, tx, r)
	if err != nil {
		return api.TalentSearch{}, err
	}
	v := MergeTalentRounds(first, next)
	ids := make([]string, len(v.Results))
	for i, x := range v.Results {
		ids[i] = x.CandidateID
	}
	briefs := map[string]CandidateBrief{}
	if len(ids) > 0 {
		if briefs, err = s.deps.Candidates.Briefs(ctx, tx, ids); err != nil { // only those the user may see
			return api.TalentSearch{}, err
		}
	}
	out := api.TalentSearch{
		Id: r.ID, Status: api.TalentSearchStatus(r.Status), Jd: apiconv.OrNull(r.Jd), Boolean: apiconv.OrNull(r.Boolean),
		Strict: r.Strict, Considered: v.Considered, Sent: v.Sent, Error: apiconv.OrNull(r.Error),
		Summary: apiconv.OrNull(r.Summary), MustHaves: orNone(r.MustHaves), NiceToHaves: orNone(r.NiceToHaves),
		SuggestedBoolean: apiconv.OrNull(r.SuggestedBoolean), Results: []api.TalentFit{}, CreatedAt: r.CreatedAt,
		FinishedAt: nullable.NewNullNullable[time.Time](), Rounds: v.Rounds, Ranking: v.Ranking, Left: v.Left,
		RoundError: apiconv.OrNull(v.RoundError),
	}
	if r.FinishedAt != nil {
		out.FinishedAt = nullable.NewNullableWithValue(*r.FinishedAt)
	}
	if first.Stale {
		out.Status = api.TalentSearchStatusFailed
		out.Error = nullable.NewNullableWithValue(TalentStale)
	}
	for _, x := range v.Results {
		b, ok := briefs[x.CandidateID]
		if !ok {
			continue
		}
		out.Results = append(out.Results, api.TalentFit{
			CandidateId: x.CandidateID, Name: b.Name, CurrentTitle: apiconv.OrNull(b.Title), Fit: x.Fit,
			Verdict: api.TalentVerdict(x.Verdict), Reasons: orNone(x.Reasons), Gaps: orNone(x.Gaps), Round: x.Round,
		})
	}
	return out, nil
}

// talentRound is a saved search or next round, as MergeTalentRounds reads it.
func (s *Service) talentRound(r store.TalentSearch) (TalentRound, error) {
	var saved []TalentResult
	if err := json.Unmarshal(r.Results, &saved); err != nil {
		return TalentRound{}, err
	}
	return TalentRound{
		Status: r.Status, Sent: r.Sent, Results: saved, Considered: int(r.Considered), Error: r.Error,
		Stale: r.Status == "queued" && s.now().Sub(r.CreatedAt) > TalentGivesUpAfter,
	}, nil
}

// talentRanked handles talent.ranked: the AI's ranking, checked against who
// it was sent, and its notes.
func (s *Service) talentRanked(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var r api.TalentRankedJob
	if err := job.Decode(&r); err != nil {
		return err
	}
	q := store.New(tx)
	row, err := q.TalentSearchForAnswer(ctx, r.SearchId)
	if database.IsNoRows(err) || (err == nil && row.Status != "queued") {
		return nil // a repeated answer, or the search is gone
	}
	if err != nil {
		return err
	}
	status := "done"
	results := TalentResults(row.Sent, r.Results)
	reason, _ := r.Error.Get()
	var failure *string
	if reason = strings.TrimSpace(reason); reason != "" {
		status = "failed"
		msg := clip("The AI could not rank them: "+reason, 2000)
		failure = &msg
	}
	body, err := json.Marshal(results)
	if err != nil {
		return err
	}
	summary, _ := r.Summary.Get()
	suggested, _ := r.SuggestedBoolean.Get()
	model, _ := r.Model.Get()
	key := []string{}
	if r.KeyRequirements != nil && len(*r.KeyRequirements) > 0 {
		// The first list a job's answers bring stays: everyone is compared with the same.
		listed, err := q.JobKeyRequirements(ctx, store.JobKeyRequirementsParams{JobID: row.JobID, JobHash: row.JobHash})
		if err != nil {
			return err
		}
		if len(listed) == 0 {
			key = KeyRequirements(*r.KeyRequirements)
		}
	}
	n, err := q.FinishTalentSearch(ctx, store.FinishTalentSearchParams{
		ID: row.ID, Status: status, Results: body, Summary: nonBlank(clip(summary, 3000)), KeyRequirements: key,
		MustHaves: cleanList(r.MustHaves), NiceToHaves: cleanList(r.NiceToHaves), SuggestedBoolean: nonBlank(clip(suggested, 1000)),
		Error: failure, Model: nonBlank(clip(model, 200)),
		Tokens: int32(min(max(r.InputTokens, 0)+max(r.OutputTokens, 0), 1<<30)), //nolint:gosec // capped
	})
	if err != nil || n == 0 {
		return err // n == 0: answered meanwhile (a repeated result)
	}
	if status == "failed" {
		// Its pairs were not read: checked again later, and not counted in the day's cap.
		if err := q.ForgetPairChecks(ctx, row.ID); err != nil {
			return err
		}
	}
	if len(key) > 0 && s.deps.Meaning != nil {
		// Read by meaning at once: the next look at the job compares everyone with it.
		if _, _, err := s.deps.Meaning.Each(ctx, tx, authz.System(job.TenantID), key, nil); err != nil {
			return err
		}
	}
	if err := s.deps.Usage.RecordAI(ctx, tx, job.TenantID, "talent_search", row.ID, "", &row.CreatedBy,
		int64(r.InputTokens), int64(r.OutputTokens)); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "talent_search.ranked", EntityType: "talent_search", EntityID: row.ID,
		Changes: map[string]any{"status": status, "ranked": len(results)}})
}

func nonBlank(s string) *string {
	if s = strings.TrimSpace(s); s == "" {
		return nil
	}
	return &s
}

func orNone[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}
