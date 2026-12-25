package jobqueue

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// EstimatedAITokens is the provisional hold per outstanding AI operation.
// A final request can use the remaining allowance even when it is less than
// the estimate. Actual usage replaces the hold when the result is applied.
const EstimatedAITokens = 1000

// PendingAI locks admissions for this tenant until the caller's transaction
// ends. Read pending work before reading settled usage, so a result that
// lands between the reads can only overestimate usage temporarily.
func PendingAI(ctx context.Context, tx pgx.Tx, tenantID string) (int64, error) {
	if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended('ai-allowance:' || $1, 0))", tenantID); err != nil {
		return 0, err
	}
	var pending int64
	err := tx.QueryRow(ctx, "SELECT job_ai_inflight()").Scan(&pending)
	return pending * EstimatedAITokens, err
}

// AIResultOf is the core-queue result of each AI job that asks a paid AI:
// while either waits, the work holds part of the allowance.
var AIResultOf = map[api.JobKind]api.JobKind{
	api.JobKindAssistantAsk: api.JobKindAssistantAnswered, api.JobKindAssistantEmail: api.JobKindAssistantEmailed,
	api.JobKindMatchScore: api.JobKindMatchScored, api.JobKindTalentRank: api.JobKindTalentRanked,
	api.JobKindJdBlind: api.JobKindJdBlinded, api.JobKindCvFormatStudio: api.JobKindCvStudioFormatted,
	api.JobKindInterviewPrepWrite: api.JobKindInterviewPrepWritten, api.JobKindCompanyIndustry: api.JobKindCompanyIndustried,
	api.JobKindJobReadJd: api.JobKindJobJdRead, api.JobKindDocumentParseCv: api.JobKindDocumentCvParsed,
	api.JobKindDictationSort: api.JobKindDictationSorted, api.JobKindTalentWriteSearch: api.JobKindTalentSearchWritten,
	api.JobKindLeadTitlesSuggest: api.JobKindLeadTitlesSuggested, api.JobKindCallSummaryWrite: api.JobKindCallSummaryWritten,
	api.JobKindJobadderCvRead:      api.JobKindJobadderCvReadDone,
	api.JobKindCompanionSuggestFix: api.JobKindCompanionFixSuggested,
	api.JobKindCompanyReadBenefits: api.JobKindCompanyBenefitsRead,
	api.JobKindCompanyReadTerms:    api.JobKindCompanyTermsRead,
}

// PendingAIOf is PendingAI for some kinds only (one feature's AI jobs and
// their results): its own limit is held back by its own work in progress,
// not other features'. Call it after PendingAI, which takes the lock.
func PendingAIOf(ctx context.Context, tx pgx.Tx, kinds []api.JobKind) (int64, error) {
	var pending int64
	err := tx.QueryRow(ctx, "SELECT job_ai_inflight($1::text[])", names(kinds)).Scan(&pending)
	return pending * EstimatedAITokens, err
}
