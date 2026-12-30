package aiusage

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// An AI job's result records what it spent, but an attempt that fails after
// the AI answered (a reply that could not be read, a worker that stopped)
// spent tokens the provider charged, and its retry spends them again. The
// AI worker reports such an attempt (ai.attempt_spent) and it is recorded
// here under the job's feature, once per attempt (the job and its attempt
// attempt are the ledger key: the attempt's own id, made by the AI worker,
// so a job tried again from attempt 1 in Settings > System still counts each
// attempt once), so the month's use is the provider's bill. Its tokens
// count; the attempt is not a use (the report shows it on its own).

// featureOfJob is the feature each AI job kind spends for.
var featureOfJob = map[api.JobKind]string{
	api.JobKindAssistantAsk: "assistant", api.JobKindAssistantEmail: "assistant_email", api.JobKindMatchScore: "fit_score",
	api.JobKindTalentRank: "talent_search", api.JobKindDocumentParseCv: "cv_reading", api.JobKindCvFormatStudio: "cv_studio",
	api.JobKindJdBlind: "jd_blind", api.JobKindJobReadJd: "jd_reading", api.JobKindCompanyIndustry: "industry_pick",
	api.JobKindInterviewPrepWrite: "interview_prep", api.JobKindAiproviderCheck: "provider_check",
	api.JobKindDictationSort: "call_notes", api.JobKindTalentWriteSearch: "talent_search",
	api.JobKindLeadTitlesSuggest: "lead_finder", api.JobKindCallSummaryWrite: "call_notes",
	api.JobKindJobadderCvRead:      "cv_reading",
	api.JobKindCompanionSuggestFix: "linkedin_fix",
	api.JobKindCompanyReadBenefits: "assistant", // Bola reading a client's benefits (1.249.0)
	api.JobKindCompanyReadTerms:    "assistant", // and its terms of business (1.270.0)
	api.JobKindAssistantLookUp:     "assistant", // what a question needs, on its way to the AI (1.301.0)
}

// FeatureOfJob is the feature an AI job kind spends for ("" for one that
// does not ask the AI).
func FeatureOfJob(kind api.JobKind) string { return featureOfJob[kind] }

// kindsOfFeature are the AI jobs of a feature and their results on the core
// queue (jobqueue.AIResultOf): its work in progress.
func kindsOfFeature(feature string) []api.JobKind {
	var out []api.JobKind
	for kind, f := range featureOfJob {
		if f == feature {
			out = append(out, kind)
			if result, ok := jobqueue.AIResultOf[kind]; ok {
				out = append(out, result)
			}
		}
	}
	return out
}

// JobHandlers returns the module's handlers for the core queue.
func (m *Module) JobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindAiAttemptSpent: m.service.attemptSpent}
}

func (s *Service) attemptSpent(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.AiAttemptSpentJob
	if err := job.Decode(&in); err != nil {
		return err
	}
	feature := FeatureOfJob(api.JobKind(in.JobKind))
	if feature == "" {
		logx.From(ctx).Warn("ai usage: an attempt of a job kind that does not ask the AI", "job_kind", in.JobKind)
		return nil
	}
	_, err := s.record(ctx, tx, job.TenantID, Use{
		Feature: feature, SourceID: in.JobId, RunKey: AttemptRunKey(in), Input: in.InputTokens, Output: in.OutputTokens,
	})
	return err
}

// AttemptRunKey is the ledger's run key of a failed attempt: "attempt-" and
// its own id, or its number when the AI worker sent none (before 1.63.0).
// Every failed attempt's key starts with "attempt-" (the report counts them
// apart from uses).
func AttemptRunKey(in api.AiAttemptSpentJob) string {
	if in.AttemptId != nil && *in.AttemptId != "" {
		return "attempt-" + *in.AttemptId
	}
	return fmt.Sprintf("attempt-%d", in.Attempt)
}
