package dictations

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"unicode/utf8"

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

// maxAmounts is the most numbers one sort hides from the AI (and keeps until
// answered): a recorded call cannot be sorted in parts, so it may hide more
// (the placeholders go to ⟨999⟩).
var maxAmounts = map[string]int{"notes": 500, "call": 999, "note": 999}

// The longest text sorted at once, in characters: a person's own notes are
// short; a recorded call is both sides of it (an hour is about 60,000).
const (
	maxNotes = 20000
	maxCall  = 100000
)

// Sort asks the AI to sort a call's notes into its sections, numbers hidden.
// kind is notes (the person's own, kept in their words), call (a recorded
// call, both sides: short notes per section) or note (a note said aloud, or
// a call recorded into a note on any record: short notes, no sections).
// With the AI off or its limit used, a call's notes are sorted roughly
// instead (1.195.0): each sentence, as said, into the section nearest in
// meaning, by the meaning model on the server (no AI provider, no allowance);
// a note, which has no sections, still needs the AI.
func (s *Service) Sort(ctx context.Context, p authz.Principal, text string, sections []Section, kind string) (api.DictationSort, error) {
	text = strings.TrimSpace(text)
	if kind == "" {
		kind = string(api.DictationNotesKindNotes)
	}
	if bad := sortProblems(text, sections, kind); bad.Err() != nil {
		return api.DictationSort{}, bad.Err()
	}
	note := kind == string(api.DictationNotesKindNote)
	if s.ai == nil && note {
		return api.DictationSort{}, aiOff()
	}
	var out api.DictationSort
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var access *api.AiAccess
		on := false
		if s.ai != nil {
			var err error
			if access, on, err = s.ai.Allowed(ctx, tx, p.TenantID, Feature); err != nil {
				return err
			}
		}
		if !on && note {
			return aiOff()
		}
		rough := !on // sorted by meaning on the server, never by a provider
		if rough {
			access = nil
		}
		q := store.New(tx)
		if err := q.DeleteOldSorts(ctx); err != nil {
			return err
		}
		masked, amounts := Mask(text, kind != string(api.DictationNotesKindNotes))
		if len(amounts) > maxAmounts[kind] {
			why := "has too many numbers to sort at once: sort it in parts"
			if kind != string(api.DictationNotesKindNotes) {
				why = "has too many numbers to sort (more than 999): write the note in parts"
				if kind == string(api.DictationNotesKindCall) {
					why = "has too many numbers to sort (more than 999): fill the boxes from the full call"
				}
			}
			return apperr.Validation(apperr.FieldErrors{{Field: "text", Message: why}})
		}
		asked, err := json.Marshal(sections)
		if err != nil {
			return err
		}
		id, err := q.InsertSort(ctx, store.InsertSortParams{Sections: asked, Amounts: append([]string{}, amounts...), Kind: kind})
		if err != nil {
			return err
		}
		jobKind := api.DictationNotesKind(kind)
		// A note has no sections: an empty list, never null.
		job := api.DictationSortJob{SortId: id, Text: masked, Ai: access, Kind: &jobKind, Sections: make([]api.DictationSection, 0, len(sections))}
		if rough {
			job.Rough = &rough
		}
		for _, sec := range sections {
			js := api.DictationSection{Key: sec.Key, Label: sec.Label}
			if sec.Description != "" {
				js.Description = &sec.Description
			}
			job.Sections = append(job.Sections, js)
		}
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindDictationSort, job); err != nil {
			return err
		}
		out = api.DictationSort{Id: id, Status: api.DictationSortStatusSorting, Sections: []api.DictationSortedText{}}
		out.Other.SetNull()
		out.Error.SetNull()
		// Who asked, what and how many sections; never the notes.
		changes := map[string]any{"sections": len(sections), "kind": kind}
		if rough {
			changes["rough"] = true
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "dictation.sort_asked", EntityType: "dictation_sort", EntityID: id, Changes: changes})
	})
	return out, err
}

func aiOff() error {
	return apperr.New(api.ErrorCodeDICTATIONSORTAIOFF,
		"Sorting the notes needs the AI, which is off or has used its limit: your notes stay as spoken.")
}

func sortProblems(text string, sections []Section, kind string) apperr.FieldErrors {
	var bad apperr.FieldErrors
	longest := maxNotes
	if kind != string(api.DictationNotesKindNotes) {
		longest = maxCall
	}
	note := kind == string(api.DictationNotesKindNote)
	switch n := utf8.RuneCountInString(text); {
	case kind != string(api.DictationNotesKindNotes) && kind != string(api.DictationNotesKindCall) && !note:
		bad.Add("kind", "is notes, call or note")
	case note && len(sections) > 0:
		bad.Add("sections", "none for a note: it is written as short notes")
	case !note && len(sections) == 0:
		bad.Add("sections", "at least one to sort into")
	case n == 0:
		bad.Add("text", "is required")
	case n > longest:
		bad.Add("text", fmt.Sprintf("is too long to sort at once (at most %d characters): sort it in parts", longest))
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
		if got.Rough {
			out.Rough = &got.Rough
		}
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
	rough := in.Rough != nil && *in.Rough
	// A rough sort asks no provider: nothing is counted, unless the AI's failed answer before it was paid for.
	if s.ai != nil && (!rough || params.InputTokens+params.OutputTokens > 0) {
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
		// The person's own notes come back whole, as a rough sort does; a call's or a note's short notes may leave numbers out.
		sorted, problem := Restore(asked, got, other, row.Amounts, row.Kind == string(api.DictationNotesKindNotes) || rough)
		sorted.Rough = rough
		if problem == lost && rough {
			problem = roughLost // no AI sorted them
		}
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
