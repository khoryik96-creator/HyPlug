package documents

// CVs that came with an import (1.254.5): JobAdder's archive brought in, or
// very many files dropped at once and given to the free rules. A migration of
// 80,000 people must not use the company's AI up, so the free rules alone
// read them and nothing paid starts by itself from them (no fit score, no
// check of a new profile), after everyone's own work in the queue. What the
// AI answered about the very same text before is given back, never paid
// twice; a person reading one again has it read as any CV (Parse).

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// Imported is what is known of a CV that came with an import: what the AI
// answered about its text before (AiAnswer rows as JSON; none: "").
type Imported struct {
	TextSHA256 string
	Answers    []byte
}

// keep saves what the AI answered before with the document, for its first
// reading (keptAnswers gives it back when its text is the same).
func (i *Imported) keep(ctx context.Context, q *store.Queries, documentID string) error {
	if i == nil || len(i.Answers) == 0 || i.TextSHA256 == "" {
		return nil
	}
	return q.SaveReading(ctx, store.SaveReadingParams{DocumentID: documentID, TextSha256: i.TextSHA256, Reader: "archive", AiAnswers: i.Answers})
}

// AddImported is AddFileAs for a CV that came with an import.
func (m *Module) AddImported(ctx context.Context, tx pgx.Tx, tenantID, candidateID, source, fileName string, data []byte, known Imported) (documentID string, undo func(), err error) {
	return m.addFileAs(ctx, tx, tenantID, candidateID, source, fileName, data, &known)
}

// readWithAI says whether the paid AI had a part in what a reading found
// (its parser, e.g. rules@17+ai-history): an import's too, when what it
// answered in the archive was given back.
func readWithAI(parser *string) bool { return parser != nil && strings.Contains(*parser, "+ai") }

// rankOf is where a CV's jobs go in the queue: an import's after everyone's
// own work.
func rankOf(imported bool) int {
	if imported {
		return jobqueue.RankLow
	}
	return jobqueue.RankNormal
}

// mayAsk says whether a reading may ask the paid AI now (use: wanted, the AI
// on and allowance left), whether the AI is on at all (what it answered
// before still serves then), and which AI it is.
func (s *Service) mayAsk(ctx context.Context, tx pgx.Tx, tenantID string, wanted bool) (ai *api.AiAccess, use, on bool, err error) {
	if s.ai == nil {
		return nil, false, false, nil
	}
	if wanted {
		if ai, use, err = s.ai.Allowed(ctx, tx, tenantID, "cv_reading"); err != nil || use {
			return ai, use, use, err
		}
	}
	ai, on, err = s.ai.Access(ctx, tx)
	return ai, false, on, err
}
