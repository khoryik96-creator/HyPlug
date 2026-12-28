package dictations

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/dictations/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// saveSortPart handles dictation.sort_part (1.291.0): what the AI has written
// of a sort so far, kept for the page to show in the boxes while the AI writes
// the rest. The sort goes on (status sorting): its whole answer
// (dictation.sorted) takes the place of every part, or says why there is
// none. Not audited and no tokens counted: the whole answer does both.
func (s *Service) saveSortPart(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.DictationSortPartJob
	if err := job.Decode(&in); err != nil {
		return err
	}
	q := store.New(tx)
	row, err := q.LockSort(ctx, in.SortId)
	if database.IsNoRows(err) || (err == nil && row.Status != "sorting") {
		return nil // deleted meanwhile, or the whole answer came first
	}
	if err != nil {
		return err
	}
	var asked []Section
	if err := json.Unmarshal(row.Sections, &asked); err != nil {
		return err
	}
	var was Sorted
	if row.Result != nil {
		if err := json.Unmarshal(row.Result, &was); err != nil {
			return err
		}
	}
	got := make([]SortedText, len(in.Sections))
	for i, t := range in.Sections {
		got[i] = SortedText{Key: t.Key, Text: t.Text}
	}
	other := ""
	if in.Other != nil {
		other = *in.Other
	}
	result, err := json.Marshal(SoFar(asked, was, got, other, row.Amounts))
	if err != nil {
		return err
	}
	return q.SaveSortPart(ctx, store.SaveSortPartParams{ID: in.SortId, Result: result})
}
