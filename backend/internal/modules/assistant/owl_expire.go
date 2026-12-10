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
func (s *Service) chatExpired(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var payload api.AssistantChatExpireJob
	if err := job.Decode(&payload); err != nil {
		return err
	}
	n, err := store.New(tx).DeleteChatAnswer(ctx, payload.AnswerId)
	if err != nil || n == 0 {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "assistant.chat_expired", EntityType: "assistant_answer", EntityID: payload.AnswerId})
}
