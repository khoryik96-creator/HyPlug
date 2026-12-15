package documents

// HyPlug's CV reader for a résumé kept outside the documents (the JobAdder
// archive's, read before anyone is brought in, 1.206.0): the same reading a
// CV gets, in the caller's transaction. The caller keeps the text and what
// was read, and queues the reading as its own job; this module decides the
// reading as it does for a CV (the rules, the AI only when the company has
// it on and allowance left, salary taken out of what the AI reads, the
// learned scorer when in use), grounds what comes back in the text, counts
// the AI's tokens once, and keeps a person's correction of a name it read
// once that résumé is a candidate's CV.

import (
	"context"
	"crypto/rand"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// ReadingOf is how a CV's text would be read now, as document.parse_cv's
// payload (no document id: the caller's job names what it reads), with the
// AI's answers kept for this same text given back (kept).
func (m *Module) ReadingOf(ctx context.Context, tx pgx.Tx, tenantID, text, fileName string, kept []api.AiAnswer) (api.DocumentParseCvJob, error) {
	s := m.service
	useAI, on := false, false
	var ai *api.AiAccess
	if s.ai != nil {
		var err error
		if ai, useAI, err = s.ai.Allowed(ctx, tx, tenantID, "cv_reading"); err != nil {
			return api.DocumentParseCvJob{}, err
		}
		if on = useAI; !useAI { // on, with the allowance used up: what it answered before still serves
			if ai, on, err = s.ai.Access(ctx, tx); err != nil {
				return api.DocumentParseCvJob{}, err
			}
		}
	}
	if !on {
		kept = nil
	}
	runKey := rand.Text()
	job := api.DocumentParseCvJob{Text: text, UseAi: &useAI, RunKey: &runKey}
	if fileName != "" {
		name := []rune(fileName)
		short := string(name[:min(len(name), 255)])
		job.FileName = &short
	}
	if len(kept) > 0 {
		job.AiAnswers = &kept
	}
	learned, ok, err := learnedForReading(ctx, store.New(tx))
	if err != nil {
		return api.DocumentParseCvJob{}, err
	}
	if ok {
		job.Learned = &learned
	}
	if useAI || len(kept) > 0 {
		job.Ai = ai
		forAI := redact.WithoutSalary(text) // salary never goes to the AI
		job.AiText = &forAI
		if s.industryLabels != nil {
			labels, err := s.industryLabels(ctx, tx)
			if err != nil {
				return api.DocumentParseCvJob{}, err
			}
			job.Industries = &labels
		}
	}
	return job, nil
}

// Grounded is what a reading of text gave, as a CV's is kept: only values
// whose quote is in the text (or the file's name), the employer's industry
// recognised by the shared rules.
func (m *Module) Grounded(ctx context.Context, tx pgx.Tx, text, fileName string, profile api.ParsedProfile) (api.ParsedProfile, error) {
	grounded := groundProfile(text, fileName, profile)
	if m.service.enrichIndustry != nil {
		if err := m.service.enrichIndustry(ctx, tx, &grounded); err != nil {
			return api.ParsedProfile{}, err
		}
	}
	return grounded, nil
}

// ReadingAI counts a reading's AI tokens in the company's AI use, once per
// reading (runKey), for who asked for it (nil: the system).
func (m *Module) ReadingAI(ctx context.Context, tx pgx.Tx, tenantID, sourceID, runKey string, who *string, tokens int64) error {
	if m.service.ai == nil || tokens <= 0 {
		return nil
	}
	return m.service.ai.RecordAI(ctx, tx, tenantID, "cv_reading", sourceID, runKey, who, min(tokens, 1<<30), 0)
}

// NameCorrected keeps, in the caller's transaction, that a person (actorID)
// said the name a reading (by reader) gave of a résumé was wrong, now that
// it is one of a candidate's CVs (documentID): a correction the CV reader
// learns from (CV readings corrected), field name only, never the values.
func (m *Module) NameCorrected(ctx context.Context, tx pgx.Tx, documentID, candidateID, reader, actorID string) error {
	field := "name"
	var actor *string
	if actorID != "" {
		actor = &actorID
	}
	if err := store.New(tx).RecordCorrection(ctx, store.RecordCorrectionParams{DocumentID: documentID, CandidateID: candidateID,
		Field: &field, Kind: correctedOnProfile, Reader: clipReader(reader), ActorID: actor}); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "document.reading_corrected", EntityType: "document", EntityID: documentID,
		Changes: map[string]any{"candidateId": candidateID, "fields": []string{field}, "via": "jobadder"}})
}
