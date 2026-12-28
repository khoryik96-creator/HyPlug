package calendars

// Whether an invite is in Outlook as it is here. Outlook's answer to a write
// is checked for what it did not keep, and every refresh looks for a text that
// never got there: before 1.292.2 a text added to a Teams meeting after its
// first save stayed in HyPlug while the invite said it was sent. People are
// never mailed about that by themselves: the invite says so, with Send again.

import (
	"context"
	"encoding/json"
	"strings"
	"unicode"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars/internal/store"
)

// What of an invite is not in Outlook, in the person's words.
const (
	textLost    = "Outlook did not keep the text of this invite. Send it again, or add the text in Outlook."
	textNotSent = "Some of this invite's text is not in Outlook. Send it again so that everyone gets it."
	peopleLost  = "Outlook did not take the people of this invite, so nobody was invited. Send it again."
	teamsLost   = "Outlook dropped the Teams link of this meeting. Send it again to get a new one."
	keptAsDraft = "Outlook has changes to this invite that were not sent to its people. Send it again, or open it in Outlook and press Send there."
)

// outcome is what a write left in Outlook.
type outcome struct {
	event  graphEvent  // as Outlook has it now
	before *graphEvent // as it was before a change (nil for one just made)
	sent   outlookDiff // the parts HyPlug sent
	unseen *graphEvent // the receipt to keep instead, while Outlook has changes HyPlug has not taken in
	lost   string      // the people or the Teams link Outlook did not keep: the invite was not sent
	remark string      // what else is not right with it there: its text is missing, or it was not sent on
}

// checked reads the event once more when Outlook's answer lacks something of
// what was sent (an answer can be older than the write), and says what it
// still lacks.
func (s *Service) checked(ctx context.Context, c store.CalendarConnection, token string, row store.CalendarEvent, o outcome) outcome {
	o.lost, o.remark = missingParts(row, o)
	if o.lost == "" && o.remark == "" {
		return o
	}
	again, err := s.oneRemote(ctx, c, o.event.ID, token)
	if err != nil {
		return o
	}
	o.event = again
	o.lost, o.remark = missingParts(row, o)
	return o
}

func missingParts(row store.CalendarEvent, o outcome) (lost, remark string) {
	invited := hasPeople(row)
	switch {
	case o.sent.Attendees && invited && o.event.Attendees != nil && len(o.event.Attendees) == 0:
		lost = peopleLost
	case o.before != nil && o.before.OnlineMeeting != nil && o.event.OnlineMeeting == nil:
		lost = teamsLost
	}
	switch {
	case o.sent.Body && len(wordsOf(ownWords(row))) > 0 && o.event.Body.ContentType != "" && outlookText(o.event) == "":
		remark = textLost
	case invited && o.event.IsDraft:
		remark = keptAsDraft
	}
	return lost, remark
}

func hasPeople(row store.CalendarEvent) bool {
	var people []api.CalendarAttendee
	return json.Unmarshal(row.Attendees, &people) == nil && len(people) > 0
}

// snapshotOf is the receipt to keep of an event: as Outlook has it, with
// HyPlug's own mark that its text got there.
func snapshotOf(row store.CalendarEvent, e graphEvent) []byte {
	if known := knownEvent(row); known != nil && known.TextSent {
		e.TextSent = true
	}
	raw, _ := json.Marshal(e)
	return raw
}

// checkInvite says on an upcoming invite what of it is not in Outlook, and
// takes that back once it is. A text missing of one nobody else is invited to
// is sent again by itself.
func (s *Service) checkInvite(ctx context.Context, tx pgx.Tx, c store.CalendarConnection, id string, e graphEvent) error {
	q := store.New(tx)
	row, err := q.CalendarEvent(ctx, id)
	if err != nil {
		return err
	}
	if row.Source != "local" && row.Source != invitationSource || row.Status != "active" || row.SyncStatus != "synced" || row.Version != row.SentVersion ||
		!row.EndsAt.After(s.now()) || text(row.RemoteKey) != text(e.key()) {
		return nil
	}
	known, invited, said, why := knownEvent(row), hasPeople(row), text(row.SyncError), ""
	switch {
	case !row.OutlookBody && (known == nil || !known.TextSent) && !hasWords(outlookText(e), ownWords(row)):
		if why = textNotSent; said == textLost {
			why = textLost
		}
	case invited && e.IsDraft:
		why = keptAsDraft
	}
	switch {
	case why == said:
		return nil
	case why == "":
		return q.ClearCalendarRemark(ctx, row.ID)
	case invited || why != textNotSent:
		return q.RemarkCalendarEvent(ctx, store.RemarkCalendarEventParams{ID: row.ID, ExpectedVersion: row.Version, SyncError: &why, SendText: why != keptAsDraft})
	}
	if _, err := q.RetryCalendarEvent(ctx, store.RetryCalendarEventParams{ID: row.ID, ExpectedVersion: row.Version, SendText: true}); err != nil {
		return err
	}
	return s.queuePush(ctx, tx, c.TenantID, row.ID, c.ID)
}

// notInOutlook is whether an event did not reach Outlook as it is here: not at
// all, or not all of it (which its owner sees as not sent, too).
func notInOutlook(row store.CalendarEvent) bool {
	return row.SyncStatus == "failed" || row.SyncStatus == "conflict" || row.SyncStatus == "synced" && row.Status == "active" && row.SyncError != nil
}

// textDiffers is whether HyPlug's text of an event says something else than
// Outlook's did when it was last read.
func textDiffers(row store.CalendarEvent) bool {
	known := knownEvent(row)
	if known == nil {
		return false
	}
	own, there := ownWords(row), outlookText(*known)
	return !hasWords(there, own) || !hasWords(own, there)
}

// ownWords is HyPlug's text of an event as a person reads it.
func ownWords(row store.CalendarEvent) string {
	if !formatted(row) {
		return ownText(row)
	}
	pieces, _, _ := piecesOf(withoutJoinBlock(*row.NotesHtml, text(row.JoinUrl)), "")
	texts := make([]string, len(pieces))
	for i, p := range pieces {
		texts[i] = p.text
	}
	return strings.Join(texts, " ")
}

// wordsOf are the words and numbers of a text, in small letters.
func wordsOf(s string) []string {
	return strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsNumber(r) })
}

// hasWords is whether every word of own is somewhere in there. Outlook puts a
// formatted text into plain words of its own, so the texts are not compared
// letter by letter.
func hasWords(there, own string) bool {
	all := " " + strings.Join(wordsOf(there), " ") + " "
	joined := strings.ReplaceAll(all, " ", "")
	for _, word := range wordsOf(own) {
		if !strings.Contains(joined, word) {
			return false
		}
	}
	return true
}
