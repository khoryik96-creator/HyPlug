package assistant

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// chatExpired handles assistant.chat_expire: an Owl chat message, 30 days
// after it was asked, is deleted, question and answer (1.163.0). One deleted
// already (its asker removed) is nothing to do. The audit says which, never what.
// Lessons older than 180 days (Bola learns, 1.244.0) are deleted then too.
func (s *Service) chatExpired(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var payload api.AssistantChatExpireJob
	if err := job.Decode(&payload); err != nil {
		return err
	}
	q := store.New(tx)
	// What Bola learned is used for 180 days (1.244.0): those older go as chats expire.
	if _, err := q.DeleteExpiredLessons(ctx); err != nil {
		return err
	}
	n, err := q.DeleteChatAnswer(ctx, payload.AnswerId)
	if err != nil || n == 0 {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "assistant.chat_expired", EntityType: "assistant_answer", EntityID: payload.AnswerId})
}
