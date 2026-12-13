package documents

// What each CV's details were last read from (document_reading): the text's
// fingerprint (SHA-256), the reader that read it (its parser, e.g.
// rules@16+ai-history) and the AI's answers for that text. Reading the same
// text again (a newer reader, "Read again") gives the AI's answers back to
// the reader: a question asked word for word again is answered from them and
// costs nothing; only a new question goes to the AI.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// TextFingerprint is the SHA-256 of a text, in hex.
func TextFingerprint(text string) string {
	sum := sha256.Sum256([]byte(text))
	return hex.EncodeToString(sum[:])
}

// keptAnswers are the AI's answers kept for this very text of the document
// (none when its text is another now).
func keptAnswers(ctx context.Context, q *store.Queries, documentID, text string) ([]api.AiAnswer, error) {
	r, err := q.GetReading(ctx, documentID)
	if database.IsNoRows(err) {
		return nil, nil
	}
	if err != nil || r.TextSha256 != TextFingerprint(text) {
		return nil, err
	}
	var answers []api.AiAnswer
	if json.Unmarshal(r.AiAnswers, &answers) != nil {
		answers = nil // unreadable: asked again
	}
	return answers, nil
}

// saveReading keeps what a reading was made from: the text's fingerprint and
// the reader, with the AI's answers it used (none given: those kept for the
// same text stay), and how many of the AI's contact double-checks the
// learned scorer made unneeded (saved).
func saveReading(ctx context.Context, q *store.Queries, documentID, text, reader string, answers *[]api.AiAnswer, saved int) error {
	var raw []byte
	if answers != nil && len(*answers) > 0 {
		var err error
		if raw, err = json.Marshal(*answers); err != nil {
			return err
		}
	}
	switch {
	case reader == "":
		reader = "unknown"
	case len(reader) > 100:
		reader = reader[:100]
	}
	return q.SaveReading(ctx, store.SaveReadingParams{DocumentID: documentID, TextSha256: TextFingerprint(text), Reader: reader, AiAnswers: raw,
		AiChecksSaved: int16(min(max(saved, 0), 3))}) //nolint:gosec // 0 to 3
}
