package documents

// CV readings corrected (1.183.0): each time a recruiter corrects a value a
// CV reading gave (on the profile), puts the AI's reading of a field read two
// ways on the profile, unticks a detail Review details ticked for them, or
// flags a CV's reading as wrong ("This was read wrong"). Kept: the field, the
// CV, the candidate, the reader that read it, who and when; never the values
// (the CV is on the server already) and never salary. Owners and admins see
// them in Settings › System; hp cv-recheck reads those CVs again with the
// current rules (recheck.go).

import (
	"context"
	"encoding/json"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// CVReadFields are the details Review details offers from a CV, as the
// corrections name them (api.CvReadField).
var CVReadFields = []string{"name", "email", "phone", "linkedinUrl", "location", "nationality", "residenceCountry",
	"industry", "noticePeriod", "currentTitle", "currentCompany"}

// Kinds of correction.
const (
	correctedOnProfile = "corrected"
	otherReadingUsed   = "other_reading"
	untickedInReview   = "unticked"
	readWrongFlag      = "read_wrong"
)

// correctionsListed is how many corrections Settings › System lists.
const correctionsListed = 200

// UserNames names the people who corrected a reading (identity).
type UserNames interface {
	UserNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
}

// readerOf is the reader that read a CV's details (its parser, e.g. rules@16+ai-history).
func readerOf(row store.Document) string {
	reader := ""
	if row.Parser != nil {
		reader = *row.Parser
	}
	return clipReader(reader)
}

func clipReader(reader string) string {
	switch {
	case reader == "":
		return "unknown"
	case len(reader) > 100:
		return reader[:100]
	}
	return reader
}

func actorOf(p authz.Principal) *string {
	if p.UserID == "" || p.UserID == authz.SystemUserID {
		return nil
	}
	id := p.UserID
	return &id
}

// RecordFeedback keeps what a recruiter told about a CV's reading in Review
// details: the details it ticked for them that they unticked, and the "This
// was read wrong" flag (readWrong: nil leaves it as it is).
func (s *Service) RecordFeedback(ctx context.Context, p authz.Principal, id string, unticked []string, readWrong *bool) (Document, error) {
	for _, f := range unticked {
		if !slices.Contains(CVReadFields, f) {
			return Document{}, apperr.Validation(apperr.FieldErrors{{Field: "unticked", Message: "is not a detail Review details offers"}})
		}
	}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.GetDocument(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("document")
		}
		if err != nil {
			return err
		}
		if !IsCV(row.Source) {
			return notACV()
		}
		if row.ParsedProfile == nil {
			return apperr.New(api.ErrorCodeDOCUMENTHASNOTEXT, "No details were read from this CV.")
		}
		changes := map[string]any{}
		reader, actor := readerOf(row), actorOf(p)
		var fields []string
		for _, f := range unticked {
			if slices.Contains(fields, f) {
				continue
			}
			field := f
			if err := q.RecordCorrection(ctx, store.RecordCorrectionParams{DocumentID: id, CandidateID: row.CandidateID,
				Field: &field, Kind: untickedInReview, Reader: reader, ActorID: actor}); err != nil {
				return err
			}
			fields = append(fields, f)
		}
		if len(fields) > 0 {
			changes["unticked"] = fields
		}
		if readWrong != nil {
			var n int64
			if *readWrong {
				n, err = q.FlagReadWrong(ctx, store.FlagReadWrongParams{DocumentID: id, CandidateID: row.CandidateID, Reader: reader, ActorID: actor})
			} else {
				n, err = q.UnflagReadWrong(ctx, id)
			}
			if err != nil {
				return err
			}
			if n > 0 {
				changes["readWrong"] = *readWrong
			}
		}
		if len(changes) == 0 {
			return nil
		}
		changes["reader"] = reader
		return audit.Record(ctx, tx, audit.Entry{Action: "document.reading_feedback", EntityType: "document", EntityID: id, Changes: changes})
	})
	if err != nil {
		return Document{}, err
	}
	return s.Get(ctx, p, id)
}

// personChanged records the values a person changed on a candidate that a
// CV reading gave (before and after: by CV read field; values are compared,
// never kept): against the newest of their CVs read with a value for the
// field, the AI's reading of a field read two ways put in its place, else the
// value it read changed.
func (s *Service) personChanged(ctx context.Context, tx pgx.Tx, actorID, candidateID string, before, after map[string]string) error {
	var changed []string
	for _, f := range CVReadFields {
		if !SameReading(f, before[f], after[f]) {
			changed = append(changed, f)
		}
	}
	if len(changed) == 0 {
		return nil
	}
	q := store.New(tx)
	rows, err := q.ParsedCVsOf(ctx, candidateID)
	if err != nil || len(rows) == 0 {
		return err
	}
	profiles := make([]api.ParsedProfile, len(rows))
	for i, r := range rows {
		_ = json.Unmarshal(r.ParsedProfile, &profiles[i]) // unreadable: no reading
	}
	var actor *string
	if actorID != "" && actorID != authz.SystemUserID {
		actor = &actorID
	}
	byDoc := map[string][]string{}
	var docs []string
	for _, f := range changed {
		for i, r := range rows {
			read := readingOf(profiles[i], f)
			if read == "" {
				continue
			}
			kind := ""
			if other := otherReadingOf(profiles[i], f); other != "" && after[f] != "" && SameReading(f, after[f], other) {
				kind = otherReadingUsed
			} else if before[f] != "" && SameReading(f, before[f], read) {
				kind = correctedOnProfile
			}
			if kind != "" {
				field := f
				if err := q.RecordCorrection(ctx, store.RecordCorrectionParams{DocumentID: r.ID, CandidateID: candidateID,
					Field: &field, Kind: kind, Reader: clipReader(r.Parser), ActorID: actor}); err != nil {
					return err
				}
				if _, ok := byDoc[r.ID]; !ok {
					docs = append(docs, r.ID)
				}
				byDoc[r.ID] = append(byDoc[r.ID], f)
			}
			break // the newest CV with a reading of f decides
		}
	}
	for _, id := range docs {
		if err := audit.Record(ctx, tx, audit.Entry{Action: "document.reading_corrected", EntityType: "document", EntityID: id,
			Changes: map[string]any{"candidateId": candidateID, "fields": byDoc[id]}}); err != nil {
			return err
		}
	}
	return nil
}

// Corrections is "CV readings corrected" (Settings › System): counts per
// field and per reader, and the newest corrections with their CVs.
func (s *Service) Corrections(ctx context.Context, p authz.Principal) (api.CvReadingCorrections, error) {
	out := api.CvReadingCorrections{ByField: []api.CvReadingFieldCount{}, ByReader: []api.CvReadingReaderCount{}, Items: []api.CvReadingCorrection{}}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		total, err := q.CountCorrections(ctx)
		if err != nil {
			return err
		}
		out.Total = int(total)
		fields, err := q.CorrectionsByField(ctx)
		if err != nil {
			return err
		}
		out.ByField = fieldCounts(fields)
		readers, err := q.CorrectionsByReader(ctx)
		if err != nil {
			return err
		}
		for _, r := range readers {
			out.ByReader = append(out.ByReader, api.CvReadingReaderCount{Reader: r.Reader, Corrected: int(r.Corrected), ReadWrong: int(r.ReadWrong), Cvs: int(r.Cvs)})
		}
		rows, err := q.ListCorrections(ctx, correctionsListed)
		if err != nil {
			return err
		}
		if out.Items, err = s.correctionItems(ctx, tx, rows); err != nil {
			return err
		}
		learned, err := learnStatus(ctx, q) // the CV reader learning from them (learned_model.go)
		out.Learned = &learned
		return err
	})
	return out, err
}

// fieldCounts are the counts per field, in Review details' order (fields
// never corrected left out).
func fieldCounts(rows []store.CorrectionsByFieldRow) []api.CvReadingFieldCount {
	out := []api.CvReadingFieldCount{}
	for _, f := range CVReadFields {
		c := api.CvReadingFieldCount{Field: api.CvReadField(f)}
		for _, r := range rows {
			if r.Field != f {
				continue
			}
			switch r.Kind {
			case correctedOnProfile:
				c.Corrected += int(r.N)
			case untickedInReview:
				c.Unticked += int(r.N)
			case otherReadingUsed:
				c.OtherReading += int(r.N)
			}
		}
		if c.Corrected+c.Unticked+c.OtherReading > 0 {
			out = append(out, c)
		}
	}
	return out
}

func (s *Service) correctionItems(ctx context.Context, tx pgx.Tx, rows []store.ListCorrectionsRow) ([]api.CvReadingCorrection, error) {
	var candidateIDs, userIDs []string
	for _, r := range rows {
		candidateIDs = append(candidateIDs, r.CandidateID)
		if r.ActorID != nil {
			userIDs = append(userIDs, *r.ActorID)
		}
	}
	names, users := map[string]string{}, map[string]string{}
	var err error
	if s.candidates != nil && len(candidateIDs) > 0 {
		if names, err = s.candidates.Names(ctx, tx, candidateIDs); err != nil {
			return nil, err
		}
	}
	if s.users != nil && len(userIDs) > 0 {
		if users, err = s.users.UserNames(ctx, tx, userIDs); err != nil {
			return nil, err
		}
	}
	out := make([]api.CvReadingCorrection, 0, len(rows))
	for _, r := range rows {
		item := api.CvReadingCorrection{Id: r.ID, DocumentId: r.DocumentID, CandidateId: r.CandidateID, FileName: r.FileName,
			Kind: api.CvReadingCorrectionKind(r.Kind), Reader: r.Reader, At: r.CreatedAt}
		item.CandidateName.SetNull()
		if n, ok := names[r.CandidateID]; ok {
			item.CandidateName.Set(n)
		}
		item.Field.SetNull()
		if r.Field != nil {
			item.Field.Set(api.CvReadField(*r.Field))
		}
		item.ByName.SetNull()
		if r.ActorID != nil {
			if n, ok := users[*r.ActorID]; ok {
				item.ByName.Set(n)
			}
		}
		out = append(out, item)
	}
	return out, nil
}
