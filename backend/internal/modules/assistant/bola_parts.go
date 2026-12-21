package assistant

import (
	"context"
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
// never exports), and one the guard would cut is not shown at all, so only
// the whole answer, guarded, shows what was cut. It is not audited: the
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
	if guarded, cut := NoExport(text, recordsFromAPI(r.Records)); cut || guarded != text {
		return nil
	}
	_, err := store.New(tx).SaveAnswerPart(ctx, store.SaveAnswerPartParams{ID: r.AnswerId, Answer: *clipPtr(text, 20000)})
	return err
}
