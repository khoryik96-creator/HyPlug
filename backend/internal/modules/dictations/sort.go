package dictations

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/dictations/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// Feature is what sorting call notes counts as in the AI usage.
const Feature = "call_notes"

const sortGaveUp = "The notes could not be sorted: they stay as spoken."

// maxAmounts is the most numbers one sort hides from the AI (and keeps until answered).
const maxAmounts = 500

// Sort asks the AI to sort a call's notes into its sections, numbers hidden.
func (s *Service) Sort(ctx context.Context, p authz.Principal, text string, sections []Section) (api.DictationSort, error) {
	text = strings.TrimSpace(text)
	if bad := sortProblems(text, sections); bad.Err() != nil {
		return api.DictationSort{}, bad.Err()
	}
	if s.ai == nil {
		return api.DictationSort{}, aiOff()
	}
	var out api.DictationSort
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		access, on, err := s.ai.Allowed(ctx, tx, p.TenantID, Feature)
		if err != nil {
			return err
		}
		if !on {
			return aiOff()
		}
		q := store.New(tx)
		if err := q.DeleteOldSorts(ctx); err != nil {
			return err
		}
		masked, amounts := Mask(text)
		if len(amounts) > maxAmounts {
			return apperr.Validation(apperr.FieldErrors{{Field: "text", Message: "has too many numbers to sort at once: sort it in parts"}})
		}
		asked, err := json.Marshal(sections)
		if err != nil {
			return err
		}
		id, err := q.InsertSort(ctx, store.InsertSortParams{Sections: asked, Amounts: append([]string{}, amounts...)})
		if err != nil {
			return err
		}
		job := api.DictationSortJob{SortId: id, Text: masked, Ai: access}
		for _, sec := range sections {
			job.Sections = append(job.Sections, api.DictationSection{Key: sec.Key, Label: sec.Label})
		}
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindDictationSort, job); err != nil {
			return err
		}
		out = api.DictationSort{Id: id, Status: api.DictationSortStatusSorting, Sections: []api.DictationSortedText{}}
		out.Other.SetNull()
		out.Error.SetNull()
		// Who asked and how many sections; never the notes.
		return audit.Record(ctx, tx, audit.Entry{Action: "dictation.sort_asked", EntityType: "dictation_sort", EntityID: id,
			Changes: map[string]any{"sections": len(sections)}})
	})
	return out, err
}

func aiOff() error {
	return apperr.New(api.ErrorCodeDICTATIONSORTAIOFF,
		"Sorting the notes needs the AI, which is off or has used its limit: your notes stay as spoken.")
}

func sortProblems(text string, sections []Section) apperr.FieldErrors {
	var bad apperr.FieldErrors
	if text == "" {
		bad.Add("text", "is required")
	}
	seen := map[string]bool{}
	for _, s := range sections {
		if seen[s.Key] {
			bad.Add("sections", "each key once")
			break
		}
		seen[s.Key] = true
	}
	return bad
}

// GetSort returns one of the person's own sorts.
func (s *Service) GetSort(ctx context.Context, p authz.Principal, id string) (api.DictationSort, error) {
	var out api.DictationSort
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, err := store.New(tx).MySort(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("sort")
		}
		if err != nil {
			return err
		}
		out, err = sortToAPI(row)
		return err
	})
	return out, err
}

func sortToAPI(r store.DictationSort) (api.DictationSort, error) {
	out := api.DictationSort{Id: r.ID, Status: api.DictationSortStatus(r.Status), Sections: []api.DictationSortedText{}}
	out.Other.SetNull()
	out.Error.SetNull()
	if r.Error != nil {
		out.Error.Set(*r.Error)
	}
	if r.Result != nil {
		var got Sorted
		if err := json.Unmarshal(r.Result, &got); err != nil {
			return out, err
		}
		for _, t := range got.Sections {
			out.Sections = append(out.Sections, api.DictationSortedText{Key: t.Key, Text: t.Text})
		}
		out.Other.Set(got.Other)
	}
	return out, nil
}

// saveSorted handles dictation.sorted: the numbers put back, the sorting
// kept for the person who asked, the AI's tokens counted either way.
func (s *Service) saveSorted(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.DictationSortedJob
	if err := job.Decode(&in); err != nil {
		return err
	}
	q := store.New(tx)
	row, err := q.LockSort(ctx, in.SortId)
	if database.IsNoRows(err) {
		return nil // over an hour old: deleted meanwhile
	}
	if err != nil {
		return err
	}
	if row.Status != "sorting" {
		return nil // answered already
	}
	params := store.FinishSortParams{
		ID: in.SortId, Status: "failed",
		InputTokens: int32(min(max(in.InputTokens, 0), 1<<30)), OutputTokens: int32(min(max(in.OutputTokens, 0), 1<<30)), //nolint:gosec // capped
	}
	if s.ai != nil {
		if err := s.ai.RecordAI(ctx, tx, job.TenantID, Feature, in.SortId, "", &row.CreatedBy,
			int64(params.InputTokens), int64(params.OutputTokens)); err != nil {
			return err
		}
	}
	why := gotString(in.Error)
	if why == nil {
		var asked []Section
		if err := json.Unmarshal(row.Sections, &asked); err != nil {
			return err
		}
		got := make([]SortedText, len(in.Sections))
		for i, t := range in.Sections {
			got[i] = SortedText{Key: t.Key, Text: t.Text}
		}
		other := ""
		if v := gotString(in.Other); v != nil {
			other = *v
		}
		sorted, problem := Restore(asked, got, other, row.Amounts)
		if problem != "" {
			why = &problem
		} else {
			if params.Result, err = json.Marshal(sorted); err != nil {
				return err
			}
			params.Status = "done"
		}
	}
	params.Error = why
	return q.FinishSort(ctx, params)
}

// sortDead handles a dictation.sort job given up.
func (s *Service) sortDead(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.DictationSortJob
	if err := job.Decode(&in); err != nil {
		return nil //nolint:nilerr // an invalid job names no sort to mark
	}
	q := store.New(tx)
	row, err := q.LockSort(ctx, in.SortId)
	if database.IsNoRows(err) || (err == nil && row.Status != "sorting") {
		return nil
	}
	if err != nil {
		return err
	}
	why := sortGaveUp
	return q.FinishSort(ctx, store.FinishSortParams{ID: in.SortId, Status: "failed", Error: &why})
}

func gotString(n interface{ Get() (string, error) }) *string {
	v, err := n.Get()
	if err != nil || strings.TrimSpace(v) == "" {
		return nil
	}
	return &v
}
