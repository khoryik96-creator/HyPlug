package emails

// Reactions to emails (1.182.0), as Outlook has: like, heart, celebrate,
// laugh, surprised, sad. An email is known by its Message-ID, the same in
// every copy of it, so whoever at the company got the same email sees who
// reacted and how. Outlook's own reactions are not given to other apps: only
// those made in HyPlug show.

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// ReactionKey is an email's Message-ID as reactions are kept by it: without
// its angle brackets and spaces, in lower case ("" when it has none).
func ReactionKey(messageID string) string {
	key := strings.ToLower(strings.Trim(strings.TrimSpace(messageID), "<>"))
	// Counted in characters, as the database counts it (an internationalised Message-ID).
	if n := utf8.RuneCountInString(key); n < 3 || n > 500 || strings.ContainsAny(key, " \t\r\n") {
		return ""
	}
	return key
}

func reactionKeyOf(raw string) (string, error) {
	key := ReactionKey(raw)
	if key == "" {
		return "", apperr.Validation(apperr.FieldErrors{{Field: "key", Message: "is not an email's Message-ID"}})
	}
	return key, nil
}

// GroupReactions puts an email's reactions together, each the first time it was made first, with who made it.
func GroupReactions(rows []store.EmailReactionsRow, me string) []api.EmailReactionGroup {
	out := []api.EmailReactionGroup{}
	at := map[string]int{}
	for _, r := range rows {
		i, ok := at[r.Reaction]
		if !ok {
			i = len(out)
			at[r.Reaction] = i
			out = append(out, api.EmailReactionGroup{Reaction: api.EmailReaction(r.Reaction), People: []string{}})
		}
		out[i].Count++
		if r.UserID == me { // the caller first, whatever they were called then (the page says "You")
			out[i].Mine = true
			out[i].People = append([]string{r.UserName}, out[i].People...)
		} else {
			out[i].People = append(out[i].People, r.UserName)
		}
	}
	return out
}

func reactionsIn(ctx context.Context, tx pgx.Tx, p authz.Principal, key string) (api.EmailReactions, error) {
	rows, err := store.New(tx).EmailReactions(ctx, key)
	return api.EmailReactions{Key: key, Reactions: GroupReactions(rows, p.UserID)}, err
}

// gotEmail refuses one the caller never got (1.182.1): reactions are seen and
// made only by those with a copy of the email in their mailbox (read in HyPlug,
// which keeps its Message-ID), never by someone who only knows its Message-ID.
func gotEmail(ctx context.Context, q *store.Queries, key string) error {
	has, err := q.HasOutlookMessageKey(ctx, &key)
	if err != nil {
		return err
	}
	if !has {
		return apperr.NotFound("email")
	}
	return nil
}

// Reactions returns who at the company reacted to an email, and how.
func (s *Service) Reactions(ctx context.Context, p authz.Principal, raw string) (api.EmailReactions, error) {
	key, err := reactionKeyOf(raw)
	if err != nil {
		return api.EmailReactions{}, err
	}
	var out api.EmailReactions
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if err := gotEmail(ctx, store.New(tx), key); err != nil {
			return err
		}
		out, err = reactionsIn(ctx, tx, p, key)
		return err
	})
	return out, err
}

// React adds the caller's reaction to an email, or takes it back (kept with
// their name as it is now).
func (s *Service) React(ctx context.Context, p authz.Principal, raw string, reaction api.EmailReaction, on bool) (api.EmailReactions, error) {
	key, err := reactionKeyOf(raw)
	if err != nil {
		return api.EmailReactions{}, err
	}
	if !reaction.Valid() {
		return api.EmailReactions{}, apperr.Validation(apperr.FieldErrors{{Field: "reaction", Message: "is not a reaction"}})
	}
	var out api.EmailReactions
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := gotEmail(ctx, q, key); err != nil {
			return err
		}
		var changed int64
		if on {
			name := strings.TrimSpace(p.Name)
			if r := []rune(name); len(r) > 200 {
				name = string(r[:200])
			}
			changed, err = q.AddEmailReaction(ctx, store.AddEmailReactionParams{MessageKey: key, UserName: name, Reaction: string(reaction)})
		} else {
			changed, err = q.RemoveEmailReaction(ctx, store.RemoveEmailReactionParams{MessageKey: key, Reaction: string(reaction)})
		}
		if err != nil {
			return err
		}
		if changed > 0 {
			if err := audit.Record(ctx, tx, audit.Entry{Action: "email.reaction_changed", EntityType: "email", EntityID: key,
				Changes: map[string]any{"reaction": string(reaction), "on": on}}); err != nil {
				return err
			}
		}
		out, err = reactionsIn(ctx, tx, p, key)
		return err
	})
	return out, err
}

// GetEmailReactions handles GET /v1/email-reactions.
func (h *HTTP) GetEmailReactions(ctx context.Context, r api.GetEmailReactionsRequestObject) (api.GetEmailReactionsResponseObject, error) {
	out, err := h.svc.Reactions(ctx, authz.MustFromContext(ctx), r.Params.Key)
	if err != nil {
		return nil, err
	}
	return api.GetEmailReactions200JSONResponse(out), nil
}

// ReactToEmail handles PUT /v1/email-reactions.
func (h *HTTP) ReactToEmail(ctx context.Context, r api.ReactToEmailRequestObject) (api.ReactToEmailResponseObject, error) {
	out, err := h.svc.React(ctx, authz.MustFromContext(ctx), r.Body.Key, r.Body.Reaction, r.Body.On)
	if err != nil {
		return nil, err
	}
	return api.ReactToEmail200JSONResponse(out), nil
}
