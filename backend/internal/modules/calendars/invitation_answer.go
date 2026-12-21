package calendars

// Answering a meeting invitation someone sent the user (Outlook Mail's
// Accept, Tentative and Decline): the mailbox's own connection may only read
// and send mail, so the answer goes through the user's calendar connection,
// which may change the calendar (Calendars.ReadWrite). The calendar then
// refreshes, so the meeting shows (or leaves) the calendar here as in
// Outlook, once: the sync keeps one row per Outlook event.

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// InvitationProblem is why an invitation could not be answered. Its
// InvitationProblem method names it, for the mail module to put in words
// without importing this one: "not_connected" (no working calendar
// connection), "other_account" (the calendar is another Microsoft account's
// than the mailbox), "gone" (the meeting is no longer in the calendar),
// "refused" (Microsoft refused the answer), "busy" (Microsoft asked to wait;
// nothing was sent), "unreachable" (Microsoft could not be reached before the
// answer was sent) or "uncertain" (no answer: it may have been sent).
type InvitationProblem struct {
	Kind    string
	Account string // the calendar's account, for "other_account"
}

func (e *InvitationProblem) Error() string {
	return "outlook invitation not answered: " + e.Kind
}

// InvitationProblem names the problem (see the type).
func (e *InvitationProblem) InvitationProblem() string { return e.Kind }

// CalendarAccount is the calendar's account, for "other_account".
func (e *InvitationProblem) CalendarAccount() string { return e.Account }

// invitationOperations are Microsoft's names for the answers.
var invitationOperations = map[string]string{"accept": "accept", "tentative": "tentativelyAccept", "decline": "decline"}

// AnswerInvitation answers the meeting eventID in the user's Outlook
// calendar (accept, tentative or decline), when the calendar is connected
// with mailbox's account. With sendResponse the organiser gets the answer
// with comment; without (a meeting that asked for no answers, which
// Microsoft refuses one for) it only changes the calendar. The calendar is
// then refreshed. Errors that say why are *InvitationProblem.
func (m *Module) AnswerInvitation(ctx context.Context, p authz.Principal, mailbox, eventID, answer, comment string, sendResponse bool) error {
	return m.service.answerInvitation(ctx, p, mailbox, eventID, answer, comment, sendResponse)
}

func (s *Service) answerInvitation(ctx context.Context, p authz.Principal, mailbox, eventID, answer, comment string, sendResponse bool) error {
	operation, ok := invitationOperations[answer]
	if !ok || eventID == "" {
		return errors.New("calendars: unknown invitation answer")
	}
	if s.deps.Apps == nil || s.deps.Users == nil {
		return &InvitationProblem{Kind: "not_connected"}
	}
	answerBody := map[string]any{"sendResponse": sendResponse}
	if sendResponse {
		answerBody["comment"] = comment // a note goes only with an answer sent
	}
	body, err := json.Marshal(answerBody)
	if err != nil {
		return err
	}
	err = s.network(ctx, p.TenantID, p.UserID, false, func(ctx context.Context, conn *pgx.Conn) error {
		c, err := s.liveConnection(ctx, conn, p)
		if database.IsNoRows(err) || (err == nil && (c.Status == "reconnect" || c.Status == "disconnected")) {
			return &InvitationProblem{Kind: "not_connected"}
		}
		if err != nil {
			return err
		}
		if !strings.EqualFold(strings.TrimSpace(c.Address), strings.TrimSpace(mailbox)) {
			return &InvitationProblem{Kind: "other_account", Account: c.Address}
		}
		token, err := s.access(ctx, conn, c)
		var provider *providerError
		switch {
		case needsReconnect(err):
			return &InvitationProblem{Kind: "not_connected"}
		case errors.As(err, &provider):
			return &InvitationProblem{Kind: "unreachable"} // signing in again failed: nothing was sent
		case err != nil:
			return err
		}
		_, err = s.request(ctx, http.MethodPost, s.graph("/me/events/"+url.PathEscape(eventID)+"/"+operation), token, body, "")
		return invitationFailure(err)
	})
	if errors.Is(err, context.DeadlineExceeded) {
		return &InvitationProblem{Kind: "unreachable"} // waited too long for this user's other Outlook work
	}
	if err != nil {
		return err
	}
	// Answered: the calendar shows it at its next refresh, asked for now.
	// The answer stands whatever happens to the refresh.
	if err := s.askRefresh(ctx, p); err != nil {
		logx.From(ctx).Warn("calendar: refresh after answering an invitation not queued", "error", err)
	}
	return nil
}

// invitationFailure is Microsoft's refusal of an answer as an
// *InvitationProblem (nil: it was sent).
func invitationFailure(err error) error {
	var provider *providerError
	if err == nil || !errors.As(err, &provider) {
		return err
	}
	switch {
	case provider.Status == http.StatusNotFound:
		return &InvitationProblem{Kind: "gone"}
	case provider.Status == http.StatusUnauthorized:
		return &InvitationProblem{Kind: "not_connected"}
	case provider.Status == http.StatusTooManyRequests:
		return &InvitationProblem{Kind: "busy"}
	case provider.Status == 0 || provider.Status >= 500:
		return &InvitationProblem{Kind: "uncertain"}
	default: // 400, 403, 409...: Microsoft would not take it
		return &InvitationProblem{Kind: "refused"}
	}
}
