package calendars

// Sending a change to an event Outlook already has. Outlook gives an event a
// new version by itself (its Teams details filled in, a reply, a reminder
// dismissed) and its owner may have changed it there too. So the event is read
// first and only what HyPlug changed since the last receipt is put on top of
// it; changed once more in that moment, it is read again. A saved change is
// held back only when both sides changed the same thing and Outlook's is the
// later one, or the meeting is gone there.

import (
	"context"
	"encoding/json"
	"errors"
	htmlpkg "html"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// changeTries is how often an event that changed while HyPlug's change was on
// its way is read again; after that the change is sent whatever its version.
const changeTries = 3

// Why a change waits for the person, in their words.
const (
	goneInOutlook      = "This was deleted in Outlook, so your change was not sent. Send it again to put it back, or cancel it here."
	cancelledInOutlook = "This meeting was cancelled in Outlook, so your change was not sent. Send it again to keep it, or cancel it here."
	movedInBoth        = "Its time was changed in both Outlook and HyPlug. Send it again to use the time in HyPlug."
	movedInOutlook     = "This was moved in Outlook, but not in HyPlug. Send it again to put it back, or change its time in HyPlug."
	textInBoth         = "Its text was changed in both Outlook and HyPlug. Send it again to use the text in HyPlug."
	candidateTakenOff  = "The candidate was taken off this invitation in Outlook. Send it again to invite them again."
	tooManyPeople      = "This invitation has more than 100 people in Outlook, more than HyPlug can hold. Manage it in Outlook."
	changedInOutlook   = "Outlook kept changing this meeting, so your change was not sent. Send it again."
)

func answeredWith(err error, status int) bool {
	var provider *providerError
	return errors.As(err, &provider) && provider.Status == status
}

func (s *Service) eventURL(c store.CalendarConnection, id string) string {
	return s.graph(s.calendarPath(c.CalendarID) + "/events/" + url.PathEscape(id))
}

// sendChange brings an event Outlook has up to date with row.
func (s *Service) sendChange(ctx context.Context, conn *pgx.Conn, p authz.Principal, row store.CalendarEvent, c store.CalendarConnection, token string) error {
	known := knownEvent(row)
	failed := func(err error) error {
		if answeredWith(err, http.StatusNotFound) {
			return s.holdBack(ctx, conn, p, row, nil, goneInOutlook)
		}
		return s.pushFailure(ctx, conn, p, row, c, err)
	}
	for try := 1; ; try++ {
		latest, err := s.oneRemote(ctx, c, *row.RemoteID, token)
		if err != nil {
			return failed(err)
		}
		if why := clash(row, known, latest); why != "" {
			return s.holdBack(ctx, conn, p, row, &latest, why)
		}
		patch, sent, err := changeFor(row, known, latest)
		if err != nil {
			return err
		}
		if sent.Body && latest.OnlineMeeting != nil {
			page, err := s.oneRemoteAs(ctx, "html", c, *row.RemoteID, token)
			if err != nil {
				return failed(err)
			}
			if text(page.key()) != text(latest.key()) && try <= changeTries {
				continue
			}
			patch["body"] = map[string]string{"contentType": "html", "content": aboveJoinDetails(page.Body.Content, latest.OnlineMeeting.JoinURL, ownHTML(row, latest.OnlineMeeting.JoinURL))}
		}
		answer := latest
		if len(patch) > 0 {
			key := text(latest.key())
			if try > changeTries {
				key = ""
			}
			answer, err = s.writeEvent(ctx, http.MethodPatch, c, row, token, patch, key)
			if answeredWith(err, http.StatusPreconditionFailed) {
				if try <= changeTries {
					continue
				}
				return s.holdBack(ctx, conn, p, row, &latest, changedInOutlook)
			}
			if err != nil {
				return failed(err)
			}
		}
		result := s.checked(ctx, c, token, row, outcome{event: answer, before: &latest, sent: sent})
		if known != nil && text(latest.key()) != text(row.RemoteKey) {
			result.unseen = ptr(unseenReceipt(row, *known, result.event, sent))
		}
		return s.receipt(ctx, conn, p, row, c, result)
	}
}

// writeEvent makes (POST) or changes (PATCH) row's event and gives it as
// Outlook has it then.
func (s *Service) writeEvent(ctx context.Context, method string, c store.CalendarConnection, row store.CalendarEvent, token string, body any, key string) (graphEvent, error) {
	target := s.graph(s.calendarPath(c.CalendarID) + "/events")
	if method == http.MethodPatch {
		target = s.eventURL(c, *row.RemoteID)
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return graphEvent{}, err
	}
	if raw, err = s.request(ctx, method, target, token, raw, key); err != nil {
		return graphEvent{}, err
	}
	if len(raw) == 0 && method == http.MethodPatch {
		return s.oneRemote(ctx, c, *row.RemoteID, token)
	}
	var e graphEvent
	if json.Unmarshal(raw, &e) != nil || e.ID == "" {
		return e, &outlookProblem{what: "Outlook did not confirm the change", check: "the answer to a write has no event id"}
	}
	return e, nil
}

// cancelRemote deletes row's event, which tells the people invited. Whatever
// was changed in Outlook since: a meeting cancelled in HyPlug is off.
func (s *Service) cancelRemote(ctx context.Context, c store.CalendarConnection, row store.CalendarEvent, token string) error {
	key := text(row.RemoteKey)
	if row.Forgotten {
		key = ""
	}
	for try := 1; ; try++ {
		_, err := s.request(ctx, http.MethodDelete, s.eventURL(c, *row.RemoteID), token, nil, key)
		if answeredWith(err, http.StatusNotFound) {
			return nil // gone already
		}
		if !answeredWith(err, http.StatusPreconditionFailed) || key == "" {
			return err
		}
		if key = ""; try < changeTries {
			latest, err := s.oneRemote(ctx, c, *row.RemoteID, token)
			if answeredWith(err, http.StatusNotFound) {
				return nil
			}
			if err != nil {
				return err
			}
			key = text(latest.key())
		}
	}
}

// goneSnapshot is the receipt of an event no longer in Outlook, or off there:
// sent again, it is made anew.
var goneSnapshot = []byte(`{"deleted":true}`)

// holdBack keeps a change waiting for the person, saying why; latest is the
// event as Outlook has it (nil when it is gone there).
func (s *Service) holdBack(ctx context.Context, conn *pgx.Conn, p authz.Principal, row store.CalendarEvent, latest *graphEvent, why string) error {
	args := store.MarkCalendarConflictParams{ID: row.ID, RemoteSnapshot: goneSnapshot, SyncError: &why}
	if latest != nil && !latest.IsCancelled {
		args.RemoteKey, args.RemoteSnapshot = latest.key(), snapshotOf(row, *latest)
	}
	return database.InTx(ctx, conn, p, func(tx pgx.Tx) error { return store.New(tx).MarkCalendarConflict(ctx, args) })
}

// changeFor is the change to send so that Outlook's event (latest) has what
// was changed in HyPlug since the last receipt (known): nothing else, so that
// everything changed in Outlook meanwhile stays, and nothing Outlook has
// already. sent names its parts.
func changeFor(row store.CalendarEvent, known *graphEvent, latest graphEvent) (patch map[string]any, sent outlookDiff, err error) {
	raw, err := eventBody(row)
	if err != nil {
		return nil, sent, err
	}
	var all map[string]any
	if err := json.Unmarshal(raw, &all); err != nil {
		return nil, sent, err
	}
	// ours is whether HyPlug changed a part since the last receipt.
	ours := func(same func(e graphEvent) bool) bool { return !same(latest) && (known == nil || !same(*known)) }
	patch = map[string]any{}
	send := func(part *bool, keys ...string) {
		*part = true
		for _, key := range keys {
			if value, ok := all[key]; ok {
				patch[key] = value
			}
		}
	}
	if ours(func(e graphEvent) bool { return sameTitle(row, e) }) {
		send(&sent.Title, "subject")
	}
	if ours(func(e graphEvent) bool { return samePlace(row, e) }) {
		send(&sent.Location, "location")
	}
	if ours(func(e graphEvent) bool { return sameTimes(row, e) }) {
		send(&sent.Time, "start", "end", "isAllDay")
	}
	if textGoes(row, known, latest) {
		send(&sent.Body, "body")
	}
	people, changed, err := mergedPeople(row, known, latest)
	if err != nil {
		return nil, sent, err
	}
	if changed {
		sent.Attendees, patch["attendees"] = true, people
	}
	var asked bool
	if row.Teams && latest.OnlineMeeting == nil && (known == nil || known.OnlineMeeting == nil) { // turned off in Outlook, it stays off
		send(&asked, "isOnlineMeeting", "onlineMeetingProvider")
	}
	if row.Source == invitationSource && ours(func(e graphEvent) bool {
		return e.IsReminderOn != nil && *e.IsReminderOn == (row.ReminderMinutes > 0) && (row.ReminderMinutes == 0 || e.ReminderMinutesBeforeStart == row.ReminderMinutes)
	}) {
		send(&asked, "isReminderOn", "reminderMinutesBeforeStart")
	}
	// Free is said once, as the event is made: after that Outlook's own Show as
	// stays, as a person may have changed it there. A free all-day event given a
	// time in HyPlug is an appointment: Busy.
	if !row.Free && !row.AllDay && latest.IsAllDay && latest.ShowAs == showFree {
		patch["showAs"] = "busy"
	}
	if len(patch) == 0 && latest.IsDraft && hasPeople(row) {
		patch["subject"] = latest.Subject // any change makes Outlook send its people what they have not got yet
	}
	return patch, sent, nil
}

// sameTitle, samePlace and sameTimes are whether a part of row is what an
// event of Outlook's says.
func sameTitle(row store.CalendarEvent, e graphEvent) bool {
	there := strings.TrimSpace(e.Subject)
	if there == "" {
		there = "Busy" // as HyPlug names an appointment without a title
	}
	return keptOf(row, strings.TrimSpace(row.Title), there, 200, 100)
}

func samePlace(row store.CalendarEvent, e graphEvent) bool {
	return keptOf(row, withoutTeamsPlace(row.Location), withoutTeamsPlace(e.Location.DisplayName), 500, 500)
}

// keptOf is whether own is what HyPlug keeps of a text of Outlook's: all of
// it, or the start of a long one (of an interview less than of an own appointment).
func keptOf(row store.CalendarEvent, own, there string, local, managed int) bool {
	if row.Source != "local" {
		local = managed
	}
	return own == there || own == strings.TrimSpace(bounded(there, local))
}

func sameTimes(row store.CalendarEvent, e graphEvent) bool {
	start, end, err := e.timesIn(row.TimeZone)
	if err != nil || row.AllDay != e.IsAllDay {
		return false
	}
	if row.AllDay {
		first, last, err := allDayDates(row)
		return err == nil && first.Equal(start) && last.Equal(end)
	}
	return start.Truncate(time.Second).Equal(row.StartsAt.Truncate(time.Second)) && end.Truncate(time.Second).Equal(row.EndsAt.Truncate(time.Second))
}

// withoutTeamsPlace is a place without the one Outlook gives a Teams meeting
// (instead of the place, or after it).
func withoutTeamsPlace(place string) string {
	kept := []string{}
	for _, part := range strings.Split(place, ";") {
		if part = strings.TrimSpace(part); part != "" && !strings.EqualFold(part, teamsPlace) {
			kept = append(kept, part)
		}
	}
	return strings.Join(kept, "; ")
}

// outlookText is the text of an event, without the Teams join details.
func outlookText(e graphEvent) string {
	join := ""
	if e.OnlineMeeting != nil {
		join = e.OnlineMeeting.JoinURL
	}
	return withoutJoinDetails(e.Body.Content, join)
}

func ownText(row store.CalendarEvent) string { return withoutJoinDetails(row.Notes, text(row.JoinUrl)) }

func formatted(row store.CalendarEvent) bool { return row.NotesHtml != nil && *row.NotesHtml != "" }

func sameText(a, b string) bool {
	return strings.Join(strings.Fields(a), " ") == strings.Join(strings.Fields(b), " ")
}

// ownHTML is HyPlug's text of an event as it goes above the join details.
func ownHTML(row store.CalendarEvent, join string) string {
	if formatted(row) {
		return withoutJoinBlock(*row.NotesHtml, join)
	}
	return strings.ReplaceAll(htmlpkg.EscapeString(withoutJoinDetails(row.Notes, join)), "\n", "<br>")
}

// textGoes is whether HyPlug's text goes to Outlook: when it was changed here
// since it was last sent, or Outlook has none of it (one added to a Teams
// meeting before HyPlug could send it). A message rewritten in Outlook stays
// as Outlook has it. Formatted text cannot be compared with what Outlook
// holds: Outlook rewrites HTML.
func textGoes(row store.CalendarEvent, known *graphEvent, latest graphEvent) bool {
	there := outlookText(latest)
	if !row.BodyDirty {
		return !row.OutlookBody && there == "" && ownText(row) != "" && (known == nil || outlookText(*known) == "")
	}
	if row.Source == invitationSource && known != nil && !known.TextChanged && !sameText(outlookText(*known), there) {
		return false // only its fields were filled again, and it was rewritten in Outlook since: taken in with the receipt
	}
	return formatted(row) || !sameText(there, ownText(row))
}

// mergedPeople is who the event is for once HyPlug's changes to its people are
// made to those Outlook has: a person added or taken off on either side stays
// so, and those HyPlug cannot read, or keeps no more of, are left alone.
func mergedPeople(row store.CalendarEvent, known *graphEvent, latest graphEvent) (people []map[string]any, changed bool, err error) {
	if row.Source == "interview" || row.Source == "booking" { // a hold has no people of HyPlug's
		return nil, false, nil
	}
	if known == nil {
		known = &latest
	}
	if row.Source == invitationSource && max(len(known.Attendees), len(latest.Attendees)) > maxEventAttendees {
		return nil, false, nil
	}
	var list []api.CalendarAttendee
	if err := json.Unmarshal(row.Attendees, &list); err != nil {
		return nil, false, err
	}
	own, before, there := attendeeSet(list), attendeeSet(known.attendees()), graphAttendeeSet(latest.Attendees)
	people = []map[string]any{}
	add := func(address, name, kind string) {
		people = append(people, map[string]any{"emailAddress": map[string]string{"address": address, "name": name}, "type": kind})
	}
	for _, person := range latest.Attendees {
		address := strings.ToLower(strings.TrimSpace(person.EmailAddress.Address))
		optional, ours := own[address]
		was, seen := before[address]
		if seen && !ours {
			changed = true // taken off in HyPlug
			continue
		}
		kind := person.Type
		if ours && (!seen || optional != was) && optional != strings.EqualFold(kind, "optional") {
			changed, kind = true, attendeeKind(optional)
		}
		add(person.EmailAddress.Address, person.EmailAddress.Name, kind)
	}
	for _, person := range list {
		address := strings.ToLower(strings.TrimSpace(string(person.Email)))
		_, seen := before[address]
		if _, ok := there[address]; ok || seen { // there already, or taken off in Outlook
			continue
		}
		changed = true
		add(string(person.Email), text(person.Name), attendeeKind(own[address]))
	}
	return people, changed, nil
}

func attendeeKind(optional bool) string {
	if optional {
		return "optional"
	}
	return "required"
}

// clash is why row's change must wait for the person: the meeting is gone in
// Outlook, or both sides changed its time or text and Outlook's change is the
// later one ("" when it can go).
func clash(row store.CalendarEvent, known *graphEvent, latest graphEvent) string {
	if latest.IsCancelled {
		return cancelledInOutlook
	}
	if known == nil {
		return ""
	}
	moved := !sameTimes(row, *known) && !sameTimes(row, latest) && !sameEventTimes(*known, latest)
	if moved && row.Source != "local" { // an interview's or a booking's: others follow its time
		return movedInBoth
	}
	if later, err := time.Parse(time.RFC3339Nano, latest.LastModifiedDateTime); err != nil || !later.After(row.UpdatedAt) {
		return "" // what was saved in HyPlug last goes
	}
	if moved {
		return movedInBoth
	}
	reworded := row.BodyDirty && (row.Source == "local" || known.TextChanged)
	if there := outlookText(latest); reworded && !sameText(outlookText(*known), there) && !sameText(ownText(row), there) {
		return textInBoth
	}
	return ""
}

func sameEventTimes(a, b graphEvent) bool {
	start, end, err := a.times()
	from, to, wrong := b.times()
	return err == nil && wrong == nil && a.IsAllDay == b.IsAllDay && start.Equal(from) && end.Equal(to)
}

// unseenReceipt is the receipt to keep of an event Outlook changed since the
// last one (known): what this push sent as Outlook has it now, the rest as
// HyPlug last saw it. mergeRemote then finds what is new, as at a refresh.
func unseenReceipt(row store.CalendarEvent, known, now graphEvent, sent outlookDiff) graphEvent {
	out := known
	out.TextChanged = false
	if sent.Title {
		out.Subject = now.Subject
	}
	if sent.Location {
		out.Location = now.Location
	}
	if sent.Time {
		out.Start, out.End, out.IsAllDay = now.Start, now.End, now.IsAllDay
	}
	if sent.Body {
		out.Body = now.Body
	}
	if sent.Attendees {
		out.Attendees = nil // those HyPlug shows; Outlook's own are new to it
		var list []api.CalendarAttendee
		_ = json.Unmarshal(row.Attendees, &list)
		for _, p := range list {
			person := graphAttendee{Type: attendeeKind(p.Optional != nil && *p.Optional)}
			person.EmailAddress.Address, person.EmailAddress.Name = string(p.Email), text(p.Name)
			out.Attendees = append(out.Attendees, person)
		}
	}
	return out
}
