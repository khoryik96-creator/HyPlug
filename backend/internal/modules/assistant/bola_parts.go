package assistant

import (
	"context"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// answerPart handles assistant.answer_part (1.243.0): the first sentences of
// a Bola chat answer while the AI is still writing the rest, so the chat
// shows them (and reads them aloud) seconds sooner. A part is the same
// answer as it will be, only shorter: guarded as every chat answer is (Bola
// never exports), and one the guard would cut, or might once more of it is
// written (partTooMuch), is not shown at all, so only the whole answer,
// guarded, shows what was cut. It is not audited: the
// answer is, once, when it is done (assistant.answered).
func (s *Service) answerPart(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var r api.AssistantAnswerPartJob
	if err := job.Decode(&r); err != nil {
		return err
	}
	text := strings.TrimSpace(r.Answer)
	if text == "" {
		return nil
	}
	if guarded, cut := NoExport(text, recordsFromAPI(r.Records)); cut || guarded != text || partTooMuch(text) {
		return nil
	}
	_, err := store.New(tx).SaveAnswerPart(ctx, store.SaveAnswerPartParams{ID: r.AnswerId, Answer: *clipPtr(text, 20000)})
	return err
}

// jsonStart is a line opening JSON: an object, or a list of objects,
// strings, numbers or lists (never a link like "[Dana Lim](…)").
var jsonStart = regexp.MustCompile(`^\s*(\{|\[\s*([{\["\d-]|$))`)

// partTooMuch is whether part of an answer may hold what the guard cuts
// only once the answer goes on: a run of more than keptRows lines delimited
// alike (the guard cuts a run past maxRows to its first keptRows, so a part
// shows at most those), or JSON begun (the guard reads it whole).
func partTooMuch(text string) bool {
	lines := strings.Split(text, "\n")
	for _, l := range lines {
		if jsonStart.MatchString(l) {
			return true
		}
	}
	for _, d := range []string{"\t", "|", ";", ","} {
		for i := 0; i < len(lines); {
			n := strings.Count(lines[i], d)
			j := i + 1
			for n > 0 && j < len(lines) && strings.Count(lines[j], d) == n {
				j++
			}
			if n > 0 && j-i > keptRows {
				return true
			}
			i = j
		}
	}
	return false
}
