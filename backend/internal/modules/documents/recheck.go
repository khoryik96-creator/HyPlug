package documents

// hp cv-recheck (1.183.0): the CVs recruiters corrected or flagged are read
// again on the server with the current rules (never the AI): a
// document.recheck_cv job each, whose answer (document.cv_rechecked) is kept
// in document_recheck, grounded as a reading is. Nothing on the CV or the
// candidate changes. The command then counts, per field, how many readings
// now match what the recruiter set and how many changed: values are only
// compared, in memory, never printed or kept.

import (
	"context"
	"encoding/json"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// RecheckLimit is how many CVs of a company one run reads again at most.
const RecheckLimit = 5000

// QueueRecheck queues reading again, with the current rules, every CV of
// tx's company (tenantID) that was corrected or flagged, as batch; it
// returns how many. Earlier runs' readings older than 30 days are forgotten.
func QueueRecheck(ctx context.Context, tx pgx.Tx, tenantID, batch string) (int, error) {
	q := store.New(tx)
	if err := q.ForgetOldRechecks(ctx); err != nil { // earlier runs' readings, kept 30 days
		return 0, err
	}
	rows, err := q.CorrectedCVs(ctx, RecheckLimit)
	if err != nil || len(rows) == 0 {
		return 0, err
	}
	learned, ok, err := learnedForReading(ctx, q) // read as any CV is read now
	if err != nil {
		return 0, err
	}
	for _, r := range rows {
		job := api.DocumentRecheckCvJob{DocumentId: r.ID, Text: r.ExtractedText, BatchId: batch}
		if ok {
			job.Learned = &learned
		}
		if name := []rune(r.FileName); len(name) > 0 {
			short := string(name[:min(len(name), 255)])
			job.FileName = &short
		}
		if _, err := jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindDocumentRecheckCv, job); err != nil {
			return 0, err
		}
	}
	return len(rows), audit.Record(ctx, tx, audit.Entry{Action: "document.recheck_queued", EntityType: "tenant", EntityID: tenantID,
		Changes: map[string]any{"cvs": len(rows), "batch": batch, "by": "hp cv-recheck"}})
}

// saveRecheck keeps what the current rules read from a CV again, grounded
// (and its employer picked) as a reading is; the CV's own reading stays.
func (s *Service) saveRecheck(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var result api.DocumentCvRecheckedJob
	if err := job.Decode(&result); err != nil {
		return err
	}
	q := store.New(tx)
	row, err := q.GetDocument(ctx, result.DocumentId)
	if database.IsNoRows(err) {
		logx.From(ctx).Info("document no longer exists; dropping its re-check", "document_id", result.DocumentId)
		return nil
	}
	if err != nil {
		return err
	}
	params := store.SaveRecheckParams{BatchID: result.BatchId, DocumentID: row.ID}
	if profile, err := result.Profile.Get(); err == nil && hasText(row.ExtractedText) {
		grounded := groundProfile(*row.ExtractedText, row.FileName, profile)
		if s.enrichIndustry != nil {
			if err := s.enrichIndustry(ctx, tx, &grounded); err != nil {
				return err
			}
		}
		if params.Profile, err = json.Marshal(grounded); err != nil {
			return err
		}
		reader := clipReader(grounded.Parser)
		params.Reader = &reader
	}
	return q.SaveRecheck(ctx, params)
}

// Correction is one correction of a CV reading: its field ("" for a flag) and kind.
type Correction struct {
	Field string
	Kind  string
}

// RecheckItem is one CV read again: its reading before and now (Read false:
// the rules could not read it), its corrections and the candidate's values
// now (what the recruiter set: by CV read field). In memory only.
type RecheckItem struct {
	DocumentID  string
	CandidateID string
	Read        bool
	Reader      string
	Before, Now api.ParsedProfile
	Corrections []Correction
	Candidate   map[string]string
}

// RecheckItems are what batch read in tx's company so far.
func RecheckItems(ctx context.Context, tx pgx.Tx, batch string) ([]RecheckItem, error) {
	rows, err := store.New(tx).RecheckRows(ctx, batch)
	if err != nil {
		return nil, err
	}
	out := make([]RecheckItem, 0, len(rows))
	for _, r := range rows {
		item := RecheckItem{DocumentID: r.DocumentID, CandidateID: r.CandidateID}
		_ = json.Unmarshal(r.Before, &item.Before) // no reading before: every field read now is a change
		if len(r.Reread) > 0 && json.Unmarshal(r.Reread, &item.Now) == nil {
			item.Read = true
		}
		if r.Reader != nil {
			item.Reader = *r.Reader
		}
		for _, c := range r.Corrections {
			field, kind, _ := strings.Cut(c, ":")
			item.Corrections = append(item.Corrections, Correction{Field: field, Kind: kind})
		}
		out = append(out, item)
	}
	return out, nil
}

// RecheckField is one field's count: corrections of it, how many readings of
// it now match what the recruiter set, and how many changed.
type RecheckField struct {
	Field     string
	Corrected int
	NowMatch  int
	Changed   int
}

// RecheckReport is what hp cv-recheck prints: counts and document ids, never values.
type RecheckReport struct {
	CVs, Read   int
	Readers     []string // the readers that read them now
	Fields      []RecheckField
	ReadWrong   int // CVs flagged as read wrong
	WrongNowNew int // of them, read differently now
	// StillOff are, by field, the CVs whose reading still differs from what the recruiter set.
	StillOff map[string][]string
}

// CountRecheck counts what a re-check found: per field corrected, how many
// readings now match the candidate's value (what the recruiter set) and how
// many differ from the reading before; and how many CVs flagged as read
// wrong are read differently now.
func CountRecheck(items []RecheckItem) RecheckReport {
	out := RecheckReport{CVs: len(items), StillOff: map[string][]string{}}
	counts := map[string]*RecheckField{}
	for _, it := range items {
		if !it.Read {
			continue
		}
		out.Read++
		if it.Reader != "" && !slices.Contains(out.Readers, it.Reader) {
			out.Readers = append(out.Readers, it.Reader)
		}
		var fields []string
		flagged := false
		for _, c := range it.Corrections {
			switch {
			case c.Kind == readWrongFlag:
				flagged = true
			case slices.Contains(CVReadFields, c.Field) && !slices.Contains(fields, c.Field):
				fields = append(fields, c.Field)
			}
		}
		for _, f := range fields {
			c := counts[f]
			if c == nil {
				c = &RecheckField{Field: f}
				counts[f] = c
			}
			c.Corrected++
			now := readingOf(it.Now, f)
			if SameReading(f, now, it.Candidate[f]) {
				c.NowMatch++
			} else {
				out.StillOff[f] = append(out.StillOff[f], it.DocumentID)
			}
			if !SameReading(f, readingOf(it.Before, f), now) {
				c.Changed++
			}
		}
		if flagged {
			out.ReadWrong++
			if slices.ContainsFunc(CVReadFields, func(f string) bool { return !SameReading(f, readingOf(it.Before, f), readingOf(it.Now, f)) }) {
				out.WrongNowNew++
			}
		}
	}
	for _, f := range CVReadFields {
		if c := counts[f]; c != nil {
			out.Fields = append(out.Fields, *c)
		}
	}
	return out
}

// RecheckCount is how many CVs of tx's company batch has read so far.
func RecheckCount(ctx context.Context, tx pgx.Tx, batch string) (int, error) {
	n, err := store.New(tx).RecheckCount(ctx, batch)
	return int(n), err
}
