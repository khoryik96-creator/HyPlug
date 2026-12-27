package notes

// A full call's summary (1.203.0): short points under fixed headings, written
// by the company's AI (call_summary.write, the Python AI worker) from the
// whole call as recorded (a note of kind transcript), salary, money, amounts
// and contact details taken out first (SummaryText). It is asked for in the
// transaction that saves the call, when an AI provider is set up (never
// failing the save when none is), or later with Summarize (a call saved
// before summaries, or one that failed). It is kept beside the call
// (call_summary), as sensitive as it: the database shows it only with its
// note. The audit log says it was asked for and written, never its words.

import (
	"context"
	"encoding/json"
	"fmt"
	"runtime"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// SummaryFeature is what summarising a call counts as in the AI usage: call
// notes, as sorting them.
const SummaryFeature = "call_notes"

// summaryGaveUp is why there is no summary when the AI worker gave up.
const summaryGaveUp = "The summary could not be written. Try again."

// AI is the company's AI (for summarising full calls): whether a provider is
// set up (and which), and its tokens recorded.
type AI interface {
	Access(ctx context.Context, tx pgx.Tx) (*api.AiAccess, bool, error)
	RecordAI(ctx context.Context, tx pgx.Tx, tenantID, feature, sourceID, runKey string, userID *string, input, output int64) error
}

// aiOn reports whether an AI provider is set up, and which (nil: the server's own).
func (s *Service) aiOn(ctx context.Context, tx pgx.Tx) (*api.AiAccess, bool, error) {
	if s.ai == nil {
		return nil, false, nil
	}
	return s.ai.Access(ctx, tx)
}

// textsAtOnce lets as many calls' texts be made at a time as there are
// processors, first come, first served: of twenty calls saved in the same
// moment the first is answered first, instead of all of them with the last.
var textsAtOnce = make(chan struct{}, runtime.GOMAXPROCS(0))

// callForSummary is a whole call as the AI that summarises it reads it
// (SummaryText); "" when none does here. It is made before the transaction
// that saves the call: a long one takes a tenth of a second of processor,
// and a transaction holds one of the server's few database connections.
func (s *Service) callForSummary(call string) string {
	if s.ai == nil || call == "" {
		return ""
	}
	textsAtOnce <- struct{}{}
	defer func() { <-textsAtOnce }()
	return SummaryText(call)
}

// summarizeNew asks for a full call's summary as it is saved, in its
// transaction, and returns it as it now is: when no AI provider is set up,
// nothing is asked (it says so). text is callForSummary's; "" is made here.
func (s *Service) summarizeNew(ctx context.Context, tx pgx.Tx, n Note, text string) (Summary, error) {
	access, on, err := s.aiOn(ctx, tx)
	if err != nil || !on {
		return SummaryOf("", nil, "", false), err
	}
	if text == "" {
		text = SummaryText(n.Body)
	}
	return s.askSummary(ctx, tx, n, text, access)
}

// askSummary queues the AI's summary of a full call (text: as the AI reads
// it), unless one is being written or written already; it returns the
// summary as it now is.
func (s *Service) askSummary(ctx context.Context, tx pgx.Tx, n Note, text string, access *api.AiAccess) (Summary, error) {
	if text == "" {
		return Summary{Status: SummaryNone}, nil
	}
	q := store.New(tx)
	row, err := q.AskCallSummary(ctx, n.ID)
	if database.IsNoRows(err) { // being written, or written: as it is
		return s.summaryIn(ctx, tx, n.ID, true)
	}
	if err != nil {
		return Summary{}, err
	}
	job := api.CallSummaryWriteJob{NoteId: n.ID, Run: int(row.Run), Text: text, Ai: access}
	if _, err := jobqueue.Enqueue(ctx, tx, row.TenantID, api.JobKindCallSummaryWrite, job); err != nil {
		return Summary{}, err
	}
	// That it was asked for, on the note (never on its record's Activity, which
	// roles that may not read the call see): never the call's words.
	return Summary{Status: SummaryWriting}, audit.Record(ctx, tx, audit.Entry{
		Action: "note.summary_asked", EntityType: "note", EntityID: n.ID, Changes: map[string]any{"run": row.Run, "kind": n.Kind},
	})
}

// Summarize asks again for a full call's summary: one saved before
// summaries, or whose summary failed.
func (s *Service) Summarize(ctx context.Context, p authz.Principal, noteID string) (Summary, error) {
	var out Summary
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		n, err := s.fullCall(ctx, tx, p, noteID)
		if err != nil {
			return err
		}
		access, on, err := s.aiOn(ctx, tx)
		if err != nil {
			return err
		}
		if !on {
			return apperr.New(api.ErrorCodeCALLSUMMARYAIOFF, "Summarising the call needs the AI, and no AI provider is set up (Settings › AI provider).")
		}
		out, err = s.askSummary(ctx, tx, n, SummaryText(n.Body), access)
		return err
	})
	return out, err
}

// GetSummary reads a full call's summary as it now is.
func (s *Service) GetSummary(ctx context.Context, p authz.Principal, noteID string) (Summary, error) {
	var out Summary
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if _, err := s.fullCall(ctx, tx, p, noteID); err != nil {
			return err
		}
		_, on, err := s.aiOn(ctx, tx)
		if err != nil {
			return err
		}
		out, err = s.summaryIn(ctx, tx, noteID, on)
		return err
	})
	return out, err
}

// fullCall reads a full call the reader may see (a note they may not see,
// or none, is not found; another kind of note is not summarised).
func (s *Service) fullCall(ctx context.Context, tx pgx.Tx, p authz.Principal, noteID string) (Note, error) {
	row, err := store.New(tx).GetNote(ctx, noteID)
	if database.IsNoRows(err) {
		return Note{}, apperr.NotFound("note")
	}
	if err != nil {
		return Note{}, err
	}
	if row.Kind != KindTranscript {
		return Note{}, apperr.Validation(apperr.FieldErrors{{Field: "noteId", Message: "only a full call (a whole call as recorded) is summarised"}})
	}
	if !MayKeepCall(p) {
		return Note{}, apperr.NotFound("note")
	}
	return fromRow(row), nil
}

// summaryIn reads one full call's summary.
func (s *Service) summaryIn(ctx context.Context, tx pgx.Tx, noteID string, aiOn bool) (Summary, error) {
	got, err := summariesIn(ctx, tx, []string{noteID}, aiOn)
	return got[noteID], err
}

// summariesIn reads these full calls' summaries (the reader's: a note they
// may not see has none), by note.
func summariesIn(ctx context.Context, tx pgx.Tx, noteIDs []string, aiOn bool) (map[string]Summary, error) {
	rows, err := store.New(tx).CallSummaries(ctx, noteIDs)
	if err != nil {
		return nil, err
	}
	out := make(map[string]Summary, len(noteIDs))
	for _, id := range noteIDs {
		out[id] = SummaryOf("", nil, "", aiOn)
	}
	for _, r := range rows {
		var sections []SummarySection
		if r.Sections != nil {
			if err := json.Unmarshal(r.Sections, &sections); err != nil {
				return nil, err
			}
		}
		out[r.NoteID] = SummaryOf(r.Status, sections, deref(r.Error), aiOn)
	}
	return out, nil
}

// summariesOf fills in the summaries of the full calls among notes.
func (s *Service) summariesOf(ctx context.Context, tx pgx.Tx, notes []Note) error {
	var ids []string
	for _, n := range notes {
		if n.Kind == KindTranscript {
			ids = append(ids, n.ID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	_, on, err := s.aiOn(ctx, tx)
	if err != nil {
		return err
	}
	got, err := summariesIn(ctx, tx, ids, on)
	if err != nil {
		return err
	}
	for i := range notes {
		if sum, ok := got[notes[i].ID]; ok {
			notes[i].Summary = &sum
		}
	}
	return nil
}

// saveSummary handles call_summary.written: the summary kept (or why there
// is none) when it answers the run being written, the AI's tokens counted
// either way (the provider charged them).
func (s *Service) saveSummary(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.CallSummaryWrittenJob
	if err := job.Decode(&in); err != nil {
		return err
	}
	q := store.New(tx)
	row, err := q.LockCallSummary(ctx, in.NoteId)
	found := err == nil
	if err != nil && !database.IsNoRows(err) {
		return err
	}
	if s.ai != nil {
		var asker *string
		if found {
			asker = &row.AskedBy
		}
		if err := s.ai.RecordAI(ctx, tx, job.TenantID, SummaryFeature, in.NoteId, fmt.Sprintf("summary-%d", in.Run), asker,
			int64(max(in.InputTokens, 0)), int64(max(in.OutputTokens, 0))); err != nil {
			return err
		}
	}
	if !found || int(row.Run) != in.Run || row.Status != SummaryWriting {
		return nil // its call deleted meanwhile, or an older run's answer
	}
	got := make([]SummarySection, len(in.Sections))
	for i, sec := range in.Sections {
		got[i] = SummarySection{Heading: string(sec.Heading), Points: sec.Points}
	}
	params := store.FinishCallSummaryParams{NoteID: in.NoteId, Run: row.Run, Status: SummaryDone}
	if v, err := in.Model.Get(); err == nil && strings.TrimSpace(v) != "" {
		v = clipRunes(strings.TrimSpace(v), maxSummaryModel)
		params.Model = &v
	}
	why, _ := in.Error.Get()
	sections := CleanSummary(got)
	// Within what the table keeps, whatever the worker sent: a longer one would
	// fail the job every time, and the summary would be "being written" for ever.
	if why = clipRunes(strings.TrimSpace(why), maxSummaryError); why != "" {
		params.Status, params.Error = SummaryFailed, &why
	} else if params.Sections, err = json.Marshal(sections); err != nil {
		return err
	}
	return s.finishSummary(ctx, tx, params, len(sections))
}

// The longest error and model name kept (call_summary's checks).
const (
	maxSummaryError = 500
	maxSummaryModel = 200
)

// clipRunes is s cut to at most n characters.
func clipRunes(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return strings.TrimSpace(string(r[:n]))
	}
	return s
}

// summaryDead handles a call_summary.write job given up, or a
// call_summary.written one whose answer could not be kept: it failed (never
// "being written" for ever).
func (s *Service) summaryDead(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in struct {
		NoteID string `json:"noteId"`
		Run    int    `json:"run"`
	}
	if err := job.Decode(&in); err != nil || in.NoteID == "" {
		return nil //nolint:nilerr // an invalid job names no summary to mark
	}
	why := summaryGaveUp
	return s.finishSummary(ctx, tx, store.FinishCallSummaryParams{NoteID: in.NoteID, Run: int32(min(max(in.Run, 0), 1<<30)), //nolint:gosec // capped
		Status: SummaryFailed, Error: &why}, 0)
}

// finishSummary keeps a run's summary (or why it failed) when it is still
// being written, saying so in the audit log on the note: how many points,
// never their words.
func (s *Service) finishSummary(ctx context.Context, tx pgx.Tx, params store.FinishCallSummaryParams, headings int) error {
	q := store.New(tx)
	row, err := q.LockCallSummary(ctx, params.NoteID)
	if database.IsNoRows(err) || (err == nil && (row.Run != params.Run || row.Status != SummaryWriting)) {
		return nil
	}
	if err != nil {
		return err
	}
	if err := q.FinishCallSummary(ctx, params); err != nil {
		return err
	}
	ok := params.Status == SummaryDone
	logx.From(ctx).Info("call summary written", "note_id", params.NoteID, "run", params.Run, "ok", ok, "headings", headings)
	return audit.Record(ctx, tx, audit.Entry{
		Action: "note.summarized", EntityType: "note", EntityID: params.NoteID,
		Changes: map[string]any{"run": params.Run, "ok": ok, "headings": headings},
	})
}
