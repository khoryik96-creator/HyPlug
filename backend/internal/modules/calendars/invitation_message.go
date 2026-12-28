package calendars

// An interview's message to the candidate, changed after its invitation went
// out: Outlook sends it on as an update, whatever the invitation began with
// (plain instructions, a formatted message or a template, only a signature, or
// a message rewritten in Outlook).

import (
	"context"
	htmlpkg "html"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// message is what an invitation says: its plain text, and the formatted one
// that is sent instead when there is one.
type message struct {
	notes string
	html  *string
}

// ChangeInterviewInvitation takes what was changed in an interview's text
// (before and after are its instructions) into its invitation, and says
// whether that changed it. The interviews module calls it in the change's own
// transaction, holding the interview's calendar lock, and gives the interview
// a new version: SourceChanged then sends it on. An interview without an
// invitation takes its text along when it gets one.
func (m *Module) ChangeInterviewInvitation(ctx context.Context, tx pgx.Tx, tenant, id, before, after string, in api.InterviewInvitationChange) (changed bool, err error) {
	err = database.AsSystem(ctx, tx, tenant, func() error {
		q := store.New(tx)
		row, err := q.InterviewInvitation(ctx, ptr(id))
		if database.IsNoRows(err) || err == nil && row.Status != "active" {
			return nil
		}
		if err != nil {
			return err
		}
		next, rewritten := changedMessage(row, before, after, in.BodyHtml)
		if len(text(next.html)) > maxNotesHTML { // making it safe can lengthen it
			return apperr.Validation(apperr.FieldErrors{{Field: "invitation.bodyHtml", Message: "is too long: shorten the message"}})
		}
		teams := row.Teams
		if in.Teams != nil && *in.Teams && !teams {
			if err := canMakeTeams(ctx, q, row); err != nil {
				return err
			}
			teams = true
		}
		reworded := next.notes != row.Notes || text(next.html) != text(row.NotesHtml)
		if !reworded && teams == row.Teams {
			return nil
		}
		changed = true
		return q.ChangeInvitationMessage(ctx, store.ChangeInvitationMessageParams{
			ID: row.ID, Notes: next.notes, NotesHtml: next.html, OutlookBody: rewritten, TextChanged: reworded, Teams: teams, SendAgain: sendsAgain(row),
		})
	})
	return changed, err
}

// canMakeTeams refuses a Teams meeting the organizer's Outlook cannot make.
func canMakeTeams(ctx context.Context, q *store.Queries, row store.CalendarEvent) error {
	conn, err := q.CalendarConnection(ctx, row.UserID)
	if err != nil && !database.IsNoRows(err) {
		return err
	}
	if !conn.TeamsAvailable || !inviteCalendar(row, conn) {
		return apperr.Validation(apperr.FieldErrors{{Field: "invitation.teams", Message: "the organizer's Outlook cannot make a Teams meeting: paste its link"}})
	}
	return nil
}

// changedMessage is an invitation's message once html (the whole of it) is
// given, or only the interview's instructions changed: these take the place of
// the old ones in a message that says more, or stand above it. rewritten is
// whether it stays the one written in Outlook, with that change in it.
func changedMessage(row store.CalendarEvent, before, after string, html *string) (next message, rewritten bool) {
	switch {
	case html != nil:
		safe, _ := cleanNotes(*html)
		return message{after, htmlOrNil(&safe)}, false
	case before == after:
		return message{row.Notes, row.NotesHtml}, row.OutlookBody
	case formatted(row):
		return message{after, htmlOrNil(ptr(reworded(*row.NotesHtml, before, after)))}, false
	case row.OutlookBody:
		return message{rewordedText(ownText(row), before, after), nil}, true
	}
	return message{after, nil}, false
}

// reworded is a formatted message with after in place of before.
func reworded(html, before, after string) string {
	pieces, from, to := piecesOf(html, "")
	first, last, ok := piecesSaying(pieces, before)
	if !ok {
		return textHTML(after) + html
	}
	start, end, atStart, atEnd := spanOf(pieces, first, last, from, to)
	return html[:start] + endTags(atStart) + textHTML(after) + startTags(atEnd) + html[end:]
}

// piecesSaying is the first run of whole pieces that says just this text,
// however it is broken into lines and words are set apart.
func piecesSaying(pieces []htmlPiece, said string) (first, last int, ok bool) {
	said = strings.Join(strings.Fields(said), "")
	if said == "" {
		return 0, 0, false
	}
	for first := range pieces {
		so := ""
		for last := first; last < len(pieces); last++ {
			if so += strings.Join(strings.Fields(pieces[last].text), ""); so == said {
				return first, last, true
			}
			if !strings.HasPrefix(said, so) {
				break
			}
		}
	}
	return 0, 0, false
}

func rewordedText(message, before, after string) string {
	message = strings.ReplaceAll(message, "\r\n", "\n")
	if at := strings.Index(message, before); before != "" && at >= 0 {
		return strings.TrimSpace(message[:at] + after + message[at+len(before):])
	}
	return strings.TrimSpace(after + "\n\n" + message)
}

var emptyLinesRe = regexp.MustCompile(`\n\s*\n`)

// textHTML is a plain text as the composer's paragraphs ("" for none).
func textHTML(text string) string {
	text = strings.TrimSpace(strings.ReplaceAll(text, "\r\n", "\n"))
	if text == "" {
		return ""
	}
	out := ""
	for _, part := range emptyLinesRe.Split(text, -1) {
		out += "<p>" + strings.ReplaceAll(htmlpkg.EscapeString(part), "\n", "<br>") + "</p>"
	}
	return out
}

// messageHTML is an invitation's message as the form opens with it: as it was
// sent, or as it was rewritten in Outlook.
func messageHTML(row store.CalendarEvent) *string {
	if formatted(row) {
		return ptr(withoutJoinBlock(*row.NotesHtml, text(row.JoinUrl)))
	}
	return htmlOrNil(ptr(textHTML(ownText(row))))
}

// InvitationStates are where the Outlook invitations of these interviews
// stand, by interview. One without an invitation is "none" for a person who
// could send it from their calendar, and left out for others.
func (m *Module) InvitationStates(ctx context.Context, tx pgx.Tx, p authz.Principal, ids []string) (map[string]api.InterviewInvitationState, error) {
	out := make(map[string]api.InterviewInvitationState, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	q := store.New(tx)
	if p.Can(api.PermissionInterviewsSchedule) && p.Can(api.PermissionCalendarsUse) {
		conn, err := q.CalendarConnection(ctx, p.UserID)
		if err != nil && !database.IsNoRows(err) {
			return nil, err
		}
		if err == nil && conn.Status != "reconnect" {
			for _, id := range ids {
				out[id] = stateOf(store.CalendarEvent{})
			}
		}
	}
	err := database.AsSystem(ctx, tx, p.TenantID, func() error {
		rows, err := q.InterviewInvitations(ctx, ids)
		for _, row := range rows {
			out[text(row.SourceID)] = stateOf(row)
		}
		return err
	})
	return out, err
}

func stateOf(row store.CalendarEvent) api.InterviewInvitationState {
	full := invitationAPI(row)
	return api.InterviewInvitationState{Status: full.Status, Issue: full.Issue}
}
