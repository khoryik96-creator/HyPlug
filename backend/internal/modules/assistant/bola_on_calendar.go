package assistant

// A reminder Bola set, put on the recruiter's calendar (1.253.13): its
// placeholder and the answer's mark in one transaction, so the card never says
// other than what is there, and an offer never has two.

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// reminderSet is what the card says of a reminder whose own mark was lost.
const reminderSet = "Reminder set"

// PutOnCalendar makes the calendar placeholder of reminder offer index of
// one's own chat answer, and marks it there. Asked again while the
// placeholder is there, it changes nothing and answers the same. A reminder
// about a candidate is put there only with the note that reminds of it: the
// one it was marked with, else the one given.
func (s *Service) PutOnCalendar(ctx context.Context, p authz.Principal, id string, index int, in api.AssistantReminderPlaceholder) (out store.AssistantAnswer, names map[string]string, err error) {
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if out, err = q.LockOwnChatAnswer(ctx, id); database.IsNoRows(err) {
			return apperr.NotFound("answer")
		} else if err != nil {
			return err
		}
		acts := actionsToAPI(out.Actions)
		if index < 0 || index >= len(acts) || !isReminder(acts[index].Kind) {
			return apperr.NotFound("reminder")
		}
		note := ""
		if acts[index].Kind == api.AssistantActionKindRemind {
			if note = noteOf(out.Actions, index); note == "" {
				note = deref(in.NoteId)
			}
			if note == "" {
				return apperr.Validation(apperr.FieldErrors{{Field: "noteId", Message: "say which note reminds of it"}})
			}
		}
		made, err := s.deps.Reminders.PutOnCalendar(ctx, tx, p, fmt.Sprintf("%s:%d", id, index), note, in.Event)
		if err != nil {
			return err
		}
		if !made && acts[index].OnCalendar != nil && *acts[index].OnCalendar {
			names, err = s.peopleNamed(ctx, tx, p, &out)
			return err
		}
		if out, err = q.MarkActionOnCalendar(ctx, store.MarkActionOnCalendarParams{Idx: int32(index), Said: reminderSet, ID: id}); err != nil { //nolint:gosec // an index of the answer's own offers
			return err
		}
		names, err = s.offerDone(ctx, tx, p, &out, index)
		return err
	})
	return out, names, err
}

func isReminder(k api.AssistantActionKind) bool {
	return k == api.AssistantActionKindRemind || k == api.AssistantActionKindRemindMe
}

// noteOf is the note offer index was marked with ("": none), kept in the saved offer only.
func noteOf(actions []byte, index int) string {
	var kept []struct {
		NoteID string `json:"noteId"`
	}
	if json.Unmarshal(actions, &kept) != nil || index >= len(kept) {
		return ""
	}
	return kept[index].NoteID
}

// PutAssistantReminderOnCalendar handles POST /v1/assistant/answers/{answerId}/actions/{index}/calendar.
func (h *HTTP) PutAssistantReminderOnCalendar(ctx context.Context, req api.PutAssistantReminderOnCalendarRequestObject) (api.PutAssistantReminderOnCalendarResponseObject, error) {
	a, names, err := h.svc.PutOnCalendar(ctx, authz.MustFromContext(ctx), req.AnswerId, req.Index, *req.Body)
	if err != nil {
		return nil, err
	}
	return api.PutAssistantReminderOnCalendar200JSONResponse(answerToAPI(a, names)), nil
}
