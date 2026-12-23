package jobadder

// The CV check, step 2 (1.206.0): the AI worker's results. A résumé's text
// is kept beside its archive person and read by the rules (and the paid AI
// where an owner or admin chose it, cvai.go); what comes back is grounded in
// the text, kept, and each field sorted against JobAdder's (SortFields). A
// person's earlier decision on the same values stays theirs. Audited with
// ids, counts and field names only.

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

const (
	noText      = "No text could be read from this résumé."
	noDetails   = "The details could not be read from this résumé."
	readStopped = "The résumé could not be read: the reader gave up on it."
)

// saveCVText handles jobadder.cv_extracted.
func (s *Service) saveCVText(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var r api.JobadderCvExtractedJob
	if err := job.Decode(&r); err != nil {
		return err
	}
	text, err := r.Text.Get()
	if r.Status != api.ExtractionStatusExtracted || err != nil || strings.TrimSpace(text) == "" {
		why := noText
		if m, err := r.ErrorMessage.Get(); err == nil && strings.TrimSpace(m) != "" {
			why = m
		}
		return s.cvTextRead(ctx, tx, job.TenantID, r.PersonId, r.RunKey, nil, why)
	}
	return s.cvTextRead(ctx, tx, job.TenantID, r.PersonId, r.RunKey, &text, "")
}

// cvTextRead keeps a résumé's text and queues reading it (text nil: it
// could not be read, why), for the reading run (an earlier run's is dropped).
func (s *Service) cvTextRead(ctx context.Context, tx pgx.Tx, tenantID, personID, run string, text *string, why string) error {
	q := store.New(tx)
	row, err := q.GetJobadderCvReading(ctx, personID)
	if database.IsNoRows(err) {
		logx.From(ctx).Info("archive résumé no longer kept; dropping its text", "person_id", personID)
		return nil
	}
	if err != nil {
		return err
	}
	if row.RunKey != run || row.Status != "extracting" {
		logx.From(ctx).Info("archive résumé read again since; dropping an earlier run's text", "person_id", personID)
		return nil
	}
	if text != nil {
		if clean := s.deps.Reader.CleanText(*text); strings.TrimSpace(clean) != "" {
			return s.queueCVRead(ctx, tx, q, tenantID, row, clean)
		}
		why = noText
	}
	return s.cvFailed(ctx, tx, q, personID, why)
}

// queueCVRead keeps the text and queues reading it as a CV's is read, with
// the AI's answers kept for this same text.
func (s *Service) queueCVRead(ctx context.Context, tx pgx.Tx, q *store.Queries, tenantID string, row store.GetJobadderCvReadingRow, text string) error {
	sha := textSHA(text)
	var kept []api.AiAnswer
	if row.TextSha256 != nil && *row.TextSha256 == sha && json.Unmarshal(row.AiAnswers, &kept) != nil {
		kept = nil // unreadable: asked again
	}
	if err := q.SaveJobadderCvText(ctx, store.SaveJobadderCvTextParams{PersonID: row.PersonID, Text: &text, TextSha256: &sha}); err != nil {
		return err
	}
	how, err := s.deps.Reader.ReadingOf(ctx, tx, tenantID, text, row.FileName, kept, row.AiBudgetID != nil)
	if err != nil {
		return err
	}
	how.RunKey = &row.RunKey // the reading's run: its result is matched by it, its AI use counted once by it
	_, err = jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindJobadderCvRead, api.JobadderCvReadJob{
		PersonId: row.PersonID, Text: how.Text, FileName: how.FileName, UseAi: how.UseAi, Industries: how.Industries,
		AiText: how.AiText, Ai: how.Ai, RunKey: how.RunKey, AiAnswers: how.AiAnswers, Learned: how.Learned,
	})
	return err
}

// saveCVReading handles jobadder.cv_read_done.
func (s *Service) saveCVReading(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var r api.JobadderCvReadDoneJob
	if err := job.Decode(&r); err != nil {
		return err
	}
	q := store.New(tx)
	if err := q.HoldJobadderPerson(ctx, r.PersonId); err != nil { // being brought in now: that ends first
		return err
	}
	row, err := q.GetJobadderCvReading(ctx, r.PersonId)
	found := err == nil
	if err != nil && !database.IsNoRows(err) {
		return err
	}
	if r.AiTokens != nil && *r.AiTokens > 0 { // what the AI used counts, once per reading, even when the person is gone
		key := job.ID
		if r.RunKey != nil && *r.RunKey != "" {
			key = *r.RunKey
		}
		if err := s.deps.Reader.ReadingAI(ctx, tx, job.TenantID, r.PersonId, key, row.RequestedBy, int64(*r.AiTokens)); err != nil {
			return err
		}
	}
	if found && row.AiBudgetID != nil && r.RunKey != nil && *r.RunKey == row.RunKey { // what it held of its budget becomes what it spent
		spent := int64(0)
		if r.AiTokens != nil {
			spent = max(int64(*r.AiTokens), 0)
		}
		if err := q.SettleJobadderCvAI(ctx, store.SettleJobadderCvAIParams{PersonID: r.PersonId, Spent: spent}); err != nil {
			return err
		}
	}
	if !found || r.RunKey == nil || *r.RunKey != row.RunKey || row.Status != "reading" {
		return nil // gone, or read again since: an earlier run's result is not saved
	}
	profile, err := r.Profile.Get()
	if err != nil || row.Text == nil {
		why := noDetails
		if m, err := r.ErrorMessage.Get(); err == nil && strings.TrimSpace(m) != "" {
			why = m
		}
		return s.cvFailed(ctx, tx, q, r.PersonId, why)
	}
	grounded, err := s.deps.Reader.Grounded(ctx, tx, *row.Text, row.FileName, profile)
	if err != nil {
		return err
	}
	data, err := json.Marshal(grounded)
	if err != nil {
		return err
	}
	var answers []byte
	if r.AiAnswers != nil && len(*r.AiAnswers) > 0 {
		if answers, err = json.Marshal(*r.AiAnswers); err != nil {
			return err
		}
	}
	reader := clipped(grounded.Parser, 100)
	if err := q.SaveJobadderCvProfile(ctx, store.SaveJobadderCvProfileParams{PersonID: r.PersonId, Profile: data, Reader: &reader, AiAnswers: answers}); err != nil {
		return err
	}
	if row.DocumentID != nil && answers != nil { // brought in while it was read: what was paid for reaches their CV
		if err := s.deps.Documents.GiveAnswers(ctx, tx, job.TenantID, *row.DocumentID, Answered{TextSHA256: ptr(row.TextSha256), Answers: answers}); err != nil {
			return err
		}
	}
	var meta json.RawMessage
	if row.Meta != nil {
		meta = json.RawMessage(*row.Meta)
	}
	checks, err := s.sortPerson(ctx, q, r.PersonId, s.deps.Reader.Values(grounded), FileDate(meta))
	if err != nil {
		return err
	}
	fixes, conflicts := []string{}, []string{}
	for _, c := range checks {
		if c.Kind == KindConflict {
			conflicts = append(conflicts, c.Field)
		} else {
			fixes = append(fixes, c.Field)
		}
	}
	changes := map[string]any{"reader": reader, "fixes": fixes, "conflicts": conflicts}
	if r.AiTokens != nil {
		changes["aiTokens"] = *r.AiTokens
	}
	return s.audit(ctx, tx, "jobadder.cv_read", "jobadder_person", r.PersonId, changes)
}

// sortPerson sorts a person's fields against what their résumé says, in
// place of the last sort: a decision a person made on the very same values
// stays. Someone brought in meanwhile is left as they are.
func (s *Service) sortPerson(ctx context.Context, q *store.Queries, personID string, cv CVValues, cvDate *time.Time) ([]Check, error) {
	row, err := q.JobadderPersonForCheck(ctx, personID)
	if database.IsNoRows(err) {
		return nil, nil
	}
	if err != nil || row.CandidateID != nil {
		return nil, err
	}
	person := ReadPerson([]byte(row.Record))
	checks := SortFields(person, cv, cvDate)
	before, err := q.JobadderCvFixesOf(ctx, personID)
	if err != nil {
		return nil, err
	}
	if err := q.DeleteJobadderCvFixesOf(ctx, personID); err != nil {
		return nil, err
	}
	for _, c := range checks {
		in := store.InsertJobadderCvFixParams{PersonID: personID, Field: c.Field, Kind: c.Kind, Reason: c.Reason,
			JobadderValue: c.JobAdder, CvValue: c.CV, State: StateAccepted}
		if c.Kind == KindConflict {
			in.State = StatePending
		}
		for _, b := range before {
			if b.Field == c.Field && b.Kind == c.Kind && b.CvValue == c.CV && ptr(b.JobadderValue) == ptr(c.JobAdder) && b.DecidedBy != nil {
				in.State, in.DecidedBy, in.DecidedAt = b.State, b.DecidedBy, b.DecidedAt
			}
		}
		if err := q.InsertJobadderCvFix(ctx, in); err != nil {
			return nil, err
		}
	}
	return checks, nil
}

// cvFailed ends a reading that could not be read: what an earlier reading
// fixed goes with it (it was not this résumé's).
func (s *Service) cvFailed(ctx context.Context, tx pgx.Tx, q *store.Queries, personID, why string) error {
	if err := q.FailJobadderCvReading(ctx, store.FailJobadderCvReadingParams{PersonID: personID, Error: clipPtr(why, 300)}); err != nil {
		return err
	}
	if err := q.DeleteJobadderCvFixesOf(ctx, personID); err != nil {
		return err
	}
	return s.audit(ctx, tx, "jobadder.cv_read_failed", "jobadder_person", personID, map[string]any{})
}

// cvJobDied handles a reading's job given up (jobadder.cv_extract, jobadder.cv_read).
func (s *Service) cvJobDied(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var p struct {
		PersonID string `json:"personId"`
		RunKey   string `json:"runKey"`
	}
	if err := job.Decode(&p); err != nil || p.PersonID == "" {
		return err
	}
	q := store.New(tx)
	row, err := q.GetJobadderCvReading(ctx, p.PersonID)
	if database.IsNoRows(err) {
		return nil
	} else if err != nil {
		return err
	}
	if row.RunKey != p.RunKey || (row.Status != "extracting" && row.Status != "reading") {
		return nil // an earlier run's job: the reading now is another
	}
	return s.cvFailed(ctx, tx, q, p.PersonID, readStopped)
}

func clipped(s string, n int) string {
	if s == "" {
		return "unknown"
	}
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}

func clipPtr(s string, n int) *string {
	if r := []rune(s); len(r) > n {
		s = string(r[:n])
	}
	return &s
}
