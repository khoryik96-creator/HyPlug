package matching

import (
	"context"
	"math"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// HTTP adapts the service to the generated API interface.
type HTTP struct{ svc *Service }

// ListMatches handles GET /v1/matches.
func (h *HTTP) ListMatches(ctx context.Context, req api.ListMatchesRequestObject) (api.ListMatchesResponseObject, error) {
	items, err := h.svc.List(ctx, authz.MustFromContext(ctx), deref(req.Params.JobId), deref(req.Params.ApplicationId))
	if err != nil {
		return nil, err
	}
	on, err := h.svc.Enabled(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.ListMatches200JSONResponse{Enabled: on, Items: make([]api.Match, len(items))}
	for i, m := range items {
		out.Items[i] = toAPI(m)
	}
	return out, nil
}

// ScoreApplication handles POST /v1/matches.
func (h *HTTP) ScoreApplication(ctx context.Context, req api.ScoreApplicationRequestObject) (api.ScoreApplicationResponseObject, error) {
	m, err := h.svc.Score(ctx, authz.MustFromContext(ctx), req.Body.ApplicationId)
	if err != nil {
		return nil, err
	}
	return api.ScoreApplication202JSONResponse(toAPI(m)), nil
}

// ScoreJobApplications handles POST /v1/matches/for-job.
func (h *HTTP) ScoreJobApplications(ctx context.Context, req api.ScoreJobApplicationsRequestObject) (api.ScoreJobApplicationsResponseObject, error) {
	rescore := req.Body.Rescore != nil && *req.Body.Rescore
	res, err := h.svc.ScoreJob(ctx, authz.MustFromContext(ctx), req.Body.JobId, rescore)
	if err != nil {
		return nil, err
	}
	return api.ScoreJobApplications202JSONResponse{Queued: res.Queued, AlreadyScored: res.AlreadyScored, WithoutCv: res.WithoutCV, ConsentWithdrawn: res.ConsentWithdrawn}, nil
}

// SuggestCandidates handles GET /v1/matches/suggestions.
func (h *HTTP) SuggestCandidates(ctx context.Context, req api.SuggestCandidatesRequestObject) (api.SuggestCandidatesResponseObject, error) {
	got, err := h.svc.Suggest(ctx, authz.MustFromContext(ctx), req.Params.JobId)
	if err != nil {
		return nil, err
	}
	out := api.SuggestCandidates200JSONResponse{
		Items: make([]api.MatchSuggestion, len(got.Items)), NeedsText: got.NeedsText, Dismissed: make([]api.DismissedCandidate, len(got.Dismissed)),
		ScopeCheck: api.ScopeCheckProgress{Checked: got.Scope.Checked, Waiting: got.Scope.Waiting, Failed: got.Scope.Failed},
		Learning:   learningToAPI(got.Learning),
	}
	if len(got.Key) > 0 {
		out.KeyRequirements = &got.Key
	}
	out.JobBrief = trueOrNone(got.Brief)
	for i, s := range got.Items {
		out.Items[i] = suggestionToAPI(s)
	}
	if len(got.Again) > 0 {
		more := make([]api.MatchSuggestion, len(got.Again))
		for i, s := range got.Again {
			more[i] = suggestionToAPI(s)
		}
		out.CallAgain = &more
	}
	for i, d := range got.Dismissed {
		out.Dismissed[i] = api.DismissedCandidate{
			CandidateId: d.CandidateID, CandidateName: d.Name, CurrentTitle: apiconv.OrNull(d.Title), Reason: apiconv.OrNull(d.Reason), ByName: d.ByName, At: d.At,
		}
	}
	if got.Meaning != nil {
		out.Meaning = apiconv.OrNull(got.Meaning)
	}
	return out, nil
}

func suggestionToAPI(s Suggestion) api.MatchSuggestion {
	item := api.MatchSuggestion{
		CandidateId: s.CandidateID, CandidateName: s.Name, CurrentTitle: apiconv.OrNull(s.Title), Rank: ShownRank(s.Rank), Snippet: s.Snippet,
		Why: apiconv.OrNull(s.Why), Mismatch: apiconv.OrNull(s.Mismatch),
	}
	if !s.UpdatedAt.IsZero() {
		item.CvUpdatedAt = apiconv.OrNull(&s.UpdatedAt)
	}
	if r := s.Scope; r != nil {
		item.Scope = apiconv.OrNull(&api.ScopeResult{
			Fit: r.Fit, Verdict: api.TalentVerdict(r.Verdict), Reasons: orNone(r.Reasons), Gaps: orNone(r.Gaps), CheckedAt: r.CheckedAt,
			Line: apiconv.OrNull(nonBlank(r.Line)), Outdated: trueOrNone(r.Outdated),
		})
	}
	var expected *int
	if s.Expected != nil {
		e := whole(*s.Expected)
		expected = &e
	}
	item.Expected = apiconv.OrNull(expected)
	if len(s.Reasons) > 0 {
		item.ExpectedReasons = &s.Reasons
	}
	if len(s.Gaps) > 0 {
		item.ExpectedGaps = &s.Gaps
	}
	if t := s.TurnedDown; t != nil {
		item.TurnedDown = apiconv.OrNull(&api.ClientTurnedDown{JobTitle: t.JobTitle, At: t.At, Note: apiconv.OrNull(t.Note)})
	}
	if a := s.Again; a != nil {
		item.Again = apiconv.OrNull(&api.CallAgain{
			Company: apiconv.OrNull(nonBlank(a.Company)), Since: apiconv.OrNull(nonBlank(a.Since)), Looking: a.Looking,
			LastContactAt: apiconv.OrNull(a.LastContact), CvFrom: apiconv.OrNull(a.CVFrom),
		})
	}
	return item
}

// trueOrNone leaves out what is not so.
func trueOrNone(b bool) *bool {
	if !b {
		return nil
	}
	return &b
}

// CheckPossibleCandidatesScope handles POST /v1/matches/scope-checks.
func (h *HTTP) CheckPossibleCandidatesScope(ctx context.Context, req api.CheckPossibleCandidatesScopeRequestObject) (api.CheckPossibleCandidatesScopeResponseObject, error) {
	sent, batches, err := h.svc.CheckScope(ctx, authz.MustFromContext(ctx), req.Body.JobId, int(req.Body.Count))
	if err != nil {
		return nil, err
	}
	return api.CheckPossibleCandidatesScope202JSONResponse{Sent: sent, Batches: batches}, nil
}

// DismissPossibleCandidate handles PUT /v1/matches/dismissals.
func (h *HTTP) DismissPossibleCandidate(ctx context.Context, req api.DismissPossibleCandidateRequestObject) (api.DismissPossibleCandidateResponseObject, error) {
	var reason *string
	if r, err := req.Body.Reason.Get(); err == nil {
		reason = &r
	}
	if err := h.svc.Dismiss(ctx, authz.MustFromContext(ctx), req.Body.JobId, req.Body.CandidateId, reason); err != nil {
		return nil, err
	}
	return api.DismissPossibleCandidate204Response{}, nil
}

// UndismissPossibleCandidate handles DELETE /v1/matches/dismissals.
func (h *HTTP) UndismissPossibleCandidate(ctx context.Context, req api.UndismissPossibleCandidateRequestObject) (api.UndismissPossibleCandidateResponseObject, error) {
	if err := h.svc.Undismiss(ctx, authz.MustFromContext(ctx), req.Params.JobId, req.Params.CandidateId); err != nil {
		return nil, err
	}
	return api.UndismissPossibleCandidate204Response{}, nil
}

func toAPI(m Match) api.Match {
	reasons := make([]api.MatchReason, len(m.Reasons))
	for i, r := range m.Reasons {
		reasons[i] = api.MatchReason{
			Requirement: r.Requirement, Verdict: api.MatchVerdict(r.Verdict), Evidence: apiconv.OrNull(r.Evidence), Note: apiconv.OrNull(r.Note),
		}
	}
	dims := make([]api.MatchDimension, len(m.Dimensions))
	for i, d := range m.Dimensions {
		dims[i] = api.MatchDimension{Name: api.MatchDimensionName(d.Name), Score: d.Score, Note: apiconv.OrNull(d.Note)}
	}
	return api.Match{
		Dimensions: dims, Strengths: nonNil(m.Strengths), Gaps: nonNil(m.Gaps),
		Recommendation: apiconv.OrNull(apiconv.Convert[api.MatchRecommendation](Recommendation(m.Score))),
		Id:             m.ID, ApplicationId: m.ApplicationID, JobId: m.JobID, Status: api.MatchStatus(m.Status), Score: apiconv.OrNull(m.Score),
		Summary: apiconv.OrNull(m.Summary), Reasons: reasons, Dropped: m.Dropped, Outdated: m.Outdated, Error: apiconv.OrNull(m.Error),
		Model: apiconv.OrNull(m.Model), CreatedAt: m.CreatedAt, ScoredAt: apiconv.OrNull(m.ScoredAt),
	}
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

// GetMatchAutoCheck handles GET /v1/matches/auto-check.
func (h *HTTP) GetMatchAutoCheck(ctx context.Context, _ api.GetMatchAutoCheckRequestObject) (api.GetMatchAutoCheckResponseObject, error) {
	got, err := h.svc.AutoCheckSettings(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	return api.GetMatchAutoCheck200JSONResponse(autoCheckToAPI(got)), nil
}

// PutMatchAutoCheck handles PUT /v1/matches/auto-check.
func (h *HTTP) PutMatchAutoCheck(ctx context.Context, req api.PutMatchAutoCheckRequestObject) (api.PutMatchAutoCheckResponseObject, error) {
	b := req.Body
	got, err := h.svc.SetAutoCheck(ctx, authz.MustFromContext(ctx), b.Enabled, b.DailyPairs, b.Version)
	if err != nil {
		return nil, err
	}
	return api.PutMatchAutoCheck200JSONResponse(autoCheckToAPI(got)), nil
}

func autoCheckToAPI(a AutoCheck) api.MatchAutoCheck {
	return api.MatchAutoCheck{Enabled: a.Enabled, DailyPairs: a.DailyPairs, CheckedToday: a.CheckedToday, AiOn: a.AIOn,
		Version: a.Version, UpdatedAt: apiconv.OrNull(a.UpdatedAt), Learning: learningToAPI(a.Learning)}
}

func learningToAPI(l Learning) *api.MatchLearning {
	return &api.MatchLearning{InUse: l.Active, Scores: l.Readings, Jobs: l.Jobs, Agreement: whole(100 * l.Agreement), Before: whole(100 * l.Before),
		OffBy: whole(min(l.OffBy, 100)), LearnedAt: apiconv.OrNull(l.LearnedAt)}
}

func whole(v float64) int { return int(math.Round(v)) }
