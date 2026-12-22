package assistant

// A Bola offer pressed and done (1.232.0): marked on the answer, so the card
// shows it done on every device and cannot be pressed twice.

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

const maxDoneSaid = 120

// MarkDone marks offer index of one's own chat answer done, with what was
// done as the card says it. Not one's own answer, or no such offer: not
// found; done already: a stale-version conflict.
// A search or folder offer keeps the folder it saved to (1.250.0): "that
// folder" in a later question. A reminder keeps that its placeholder on the
// calendar is still to come (onCalendar false, 1.253.11: PutOnCalendar makes
// it) and, about a candidate, the note it goes with.
func (s *Service) MarkDone(ctx context.Context, p authz.Principal, id string, index int, done api.AssistantActionDone) (out store.AssistantAnswer, names map[string]string, err error) {
	said := clipRunes(strings.TrimSpace(done.Said), maxDoneSaid)
	if said == "" {
		return out, nil, apperr.Validation(apperr.FieldErrors{{Field: "said", Message: "Say what was done."}})
	}
	if index < 0 || index >= maxActions {
		return out, nil, apperr.NotFound("offer")
	}
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		var folder *string
		if done.FolderId != nil {
			own, err := q.OwnChatAnswer(ctx, id)
			if err != nil && !database.IsNoRows(err) {
				return err
			}
			if acts := actionsToAPI(own.Actions); err == nil && index < len(acts) && savesToFolder(acts[index].Kind) {
				folder = done.FolderId
			}
		}
		out, err = q.MarkActionDone(ctx, store.MarkActionDoneParams{Idx: int32(index), Said: said, FolderID: folder, OnCalendar: done.OnCalendar, NoteID: done.NoteId, ID: id}) //nolint:gosec // 0..4, checked above
		if database.IsNoRows(err) {
			return whyNotDone(ctx, q, id, index)
		}
		if err != nil {
			return err
		}
		names, err = s.offerDone(ctx, tx, p, out, index)
		return err
	})
	return out, names, err
}

// offerDone records what an offer's mark says, and names the people of its
// answer. Which offer, its kind and whether it is on the calendar only: never
// the note's words.
func (s *Service) offerDone(ctx context.Context, tx pgx.Tx, p authz.Principal, a store.AssistantAnswer, index int) (names map[string]string, err error) {
	changes := map[string]any{"offer": index, "kind": ""}
	if acts := actionsToAPI(a.Actions); index < len(acts) {
		changes["kind"] = string(acts[index].Kind)
		if on := acts[index].OnCalendar; on != nil {
			changes["onCalendar"] = *on
		}
	}
	if err := audit.Record(ctx, tx, audit.Entry{
		Action: "assistant.offer_done", EntityType: "assistant_answer", EntityID: a.ID, Changes: changes,
	}); err != nil {
		return nil, err
	}
	return s.peopleNamed(ctx, tx, p, a)
}

// peopleNamed are the names of a chat answer's people, for a role that sees candidates.
func (s *Service) peopleNamed(ctx context.Context, tx pgx.Tx, p authz.Principal, a store.AssistantAnswer) (map[string]string, error) {
	if !p.Can(api.PermissionCandidatesRead) {
		return map[string]string{}, nil
	}
	return s.chatNames(ctx, tx, []store.AssistantAnswer{a})
}

// whyNotDone tells an offer done already from an answer or offer that is not there.
func whyNotDone(ctx context.Context, q *store.Queries, id string, index int) error {
	own, err := q.OwnChatAnswer(ctx, id)
	if database.IsNoRows(err) {
		return apperr.NotFound("answer")
	}
	if err != nil {
		return err
	}
	var acts []json.RawMessage
	if json.Unmarshal(own.Actions, &acts) != nil || index >= len(acts) {
		return apperr.NotFound("offer")
	}
	return apperr.New(api.ErrorCodeCONFLICTSTALEVERSION, "This was done already.")
}

// MarkAssistantActionDone handles POST /v1/assistant/answers/{answerId}/actions/{index}/done.
func (h *HTTP) MarkAssistantActionDone(ctx context.Context, req api.MarkAssistantActionDoneRequestObject) (api.MarkAssistantActionDoneResponseObject, error) {
	a, names, err := h.svc.MarkDone(ctx, authz.MustFromContext(ctx), req.AnswerId, req.Index, *req.Body)
	if err != nil {
		return nil, err
	}
	return api.MarkAssistantActionDone200JSONResponse(answerToAPI(a, names)), nil
}
