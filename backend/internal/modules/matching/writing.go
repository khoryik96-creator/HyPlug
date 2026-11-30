package matching

// Say who you want (1.70.0): from what a recruiter said or typed, the AI
// writes a candidate search (a boolean and the advanced search's filters)
// for them to check, then search with. Amounts of money never reach the AI.

import (
	"context"
	"encoding/json"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// StartSearchWriting asks the AI to write a candidate search from what was said.
func (s *Service) StartSearchWriting(ctx context.Context, p authz.Principal, in api.SearchWritingInput) (api.SearchWriting, error) {
	said := strings.TrimSpace(in.Said)
	if n := utf8.RuneCountInString(said); n < 2 || n > writingSaidMax {
		return api.SearchWriting{}, apperr.Validation(apperr.FieldErrors{{Field: "said", Message: "say or type who you want (2 to 2,000 letters)"}})
	}
	opts := CleanWritingOptions(in.Options)
	var salaryCap *api.SalaryCap // read here, never by the AI; only for roles that may see salaries
	if p.Can(api.PermissionCandidatesCompensationRead) {
		salaryCap = SalaryCapFrom(said)
	}
	var out api.SearchWriting
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		ai, err := s.on(ctx, tx)
		if err != nil {
			return err
		}
		if err := s.withinAllowance(ctx, tx, p.TenantID, "talent_search"); err != nil {
			return err
		}
		q := store.New(tx)
		if err := q.DeleteOldSearchWritings(ctx); err != nil {
			return err
		}
		options, err := json.Marshal(opts)
		if err != nil {
			return err
		}
		var capJSON []byte
		if salaryCap != nil {
			if capJSON, err = json.Marshal(salaryCap); err != nil {
				return err
			}
		}
		row, err := q.InsertSearchWriting(ctx, store.InsertSearchWritingParams{Options: options, SalaryCap: capJSON})
		if err != nil {
			return err
		}
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindTalentWriteSearch, api.TalentWriteSearchJob{
			WritingId: row.ID, Said: firstRunes(ForTheAI(said), writingSaidMax), Options: opts, Ai: ai,
		}); err != nil {
			return err
		}
		if out, err = writingAPI(row); err != nil {
			return err
		}
		// Never what was said, nor the cap's figure: only that there was one.
		return audit.Record(ctx, tx, audit.Entry{Action: "talent_search.writing_started", EntityType: "talent_search_writing", EntityID: row.ID,
			Changes: map[string]any{"words": len(strings.Fields(said)), "salaryCap": salaryCap != nil}})
	})
	return out, err
}

// SearchWriting returns one of the user's searches being written, and once done the search.
func (s *Service) SearchWriting(ctx context.Context, p authz.Principal, id string) (api.SearchWriting, error) {
	var out api.SearchWriting
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, err := store.New(tx).GetSearchWriting(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("search writing")
		}
		if err != nil {
			return err
		}
		out, err = writingAPI(row)
		return err
	})
	return out, err
}

func writingAPI(r store.TalentSearchWriting) (api.SearchWriting, error) {
	out := api.SearchWriting{Id: r.ID, Status: api.SearchWritingStatus(r.Status),
		Error: nullable.NewNullNullable[string](), Search: nullable.NewNullNullable[api.CandidateSearch]()}
	if r.Error != nil {
		out.Error = nullable.NewNullableWithValue(*r.Error)
	}
	if len(r.Search) > 0 {
		var search api.CandidateSearch
		if err := json.Unmarshal(r.Search, &search); err != nil {
			return out, err
		}
		out.Search = nullable.NewNullableWithValue(search)
	}
	return out, nil
}

// searchWritten handles talent.search_written: the AI's search kept to what
// the search takes and the company's lists, with the salary cap read here.
func (s *Service) searchWritten(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var r api.TalentSearchWrittenJob
	if err := job.Decode(&r); err != nil {
		return err
	}
	q := store.New(tx)
	row, err := q.SearchWritingForAnswer(ctx, r.WritingId)
	if database.IsNoRows(err) || (err == nil && row.Status != "writing") {
		return nil // a repeated answer, or gone
	}
	if err != nil {
		return err
	}
	status := "done"
	var search []byte
	var failure *string
	if reason, _ := r.Error.Get(); strings.TrimSpace(reason) != "" {
		status, failure = "failed", ptr(firstRunes("The AI could not write the search: "+strings.TrimSpace(reason), 2000))
	} else {
		var opts api.SearchWritingOptions
		if err := json.Unmarshal(row.Options, &opts); err != nil {
			return err
		}
		var salaryCap *api.SalaryCap
		if len(row.SalaryCap) > 0 {
			salaryCap = &api.SalaryCap{}
			if err := json.Unmarshal(row.SalaryCap, salaryCap); err != nil {
				return err
			}
		}
		boolean, _ := r.Boolean.Get()
		written := WrittenSearch(boolean, r.Filters, opts, salaryCap)
		if !searchesBy(written) {
			status, failure = "failed", ptr("The AI found nothing to search by: say a job title, skills, an industry or where they are.")
		} else if search, err = json.Marshal(written); err != nil {
			return err
		}
	}
	model, _ := r.Model.Get()
	n, err := q.FinishSearchWriting(ctx, store.FinishSearchWritingParams{
		ID: row.ID, Status: status, Search: search, Error: failure, Model: nonBlank(firstRunes(model, 200)),
		Tokens: int32(min(max(r.InputTokens, 0)+max(r.OutputTokens, 0), 1<<30)), //nolint:gosec // capped
	})
	if err != nil || n == 0 {
		return err // n == 0: answered meanwhile (a repeated result)
	}
	if err := s.deps.Usage.RecordAI(ctx, tx, job.TenantID, "talent_search", row.ID, "", &row.CreatedBy,
		int64(r.InputTokens), int64(r.OutputTokens)); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "talent_search.written", EntityType: "talent_search_writing", EntityID: row.ID,
		Changes: map[string]any{"status": status}})
}

// writingGaveUp is what a written search says when its AI job, or its
// answer, was given up.
const writingGaveUp = "The AI could not write the search: try again, or fill in the search yourself."

// writingDead marks a written search failed when its job was given up. The
// writing is read from the payload loosely: an answer that could not be read
// (the reason it died) still names it.
func (s *Service) writingDead(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in struct {
		WritingID string `json:"writingId"`
	}
	if json.Unmarshal(job.Payload, &in) != nil || in.WritingID == "" {
		return nil //nolint:nilerr // names no writing to mark
	}
	why := writingGaveUp
	_, err := store.New(tx).FinishSearchWriting(ctx, store.FinishSearchWritingParams{ID: in.WritingID, Status: "failed", Error: &why})
	return err
}
