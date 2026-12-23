package calendars

import (
	"context"
	"encoding/json"
	"errors"
	"net/mail"
	"net/url"
	"strconv"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars/internal/store"
)

type graphTime struct{ DateTime, TimeZone string }

func (t graphTime) instant() (time.Time, error) {
	if value, err := time.Parse(time.RFC3339Nano, t.DateTime); err == nil {
		return value, nil
	}
	loc := time.UTC
	if t.TimeZone != "" && t.TimeZone != "UTC" {
		var err error
		loc, err = time.LoadLocation(t.TimeZone)
		if err != nil {
			return time.Time{}, errors.New("an event's time zone is unknown")
		}
	}
	value, err := time.ParseInLocation("2006-01-02T15:04:05.999999999", t.DateTime, loc)
	if err != nil {
		return time.Time{}, errors.New("an event's time is not a time")
	}
	return value, nil
}

type graphAttendee struct {
	EmailAddress struct{ Address, Name string }
	Status       *struct{ Response string }
	Type         string
}
type graphEvent struct {
	Body                                                 struct{ ContentType, Content string }
	ID, Subject, BodyPreview, ChangeKey, WebLink, ShowAs string
	TransactionID                                        string `json:"transactionId"`
	ETag                                                 string `json:"@odata.etag"`
	Start, End                                           graphTime
	IsAllDay, IsCancelled, IsOrganizer                   bool
	Location                                             struct{ DisplayName string }
	OnlineMeeting                                        *struct{ JoinURL string }
	Attendees                                            []graphAttendee
}

// moment is how long an appointment of no minutes (a reminder, say) is kept
// for: the database holds none that ends as it starts. It is on the calendar
// at its time and never busy (takesTime); sent back, it has no minutes again.
const moment = time.Millisecond

// times is when the event starts and ends, or an error saying (for the log,
// so without anything of the event) why that cannot be known.
func (e graphEvent) times() (start, end time.Time, err error) {
	if start, err = e.Start.instant(); err != nil {
		return time.Time{}, time.Time{}, err
	}
	if end, err = e.End.instant(); err != nil {
		return time.Time{}, time.Time{}, err
	}
	if end.Before(start) {
		return time.Time{}, time.Time{}, errors.New("an event ends before it starts")
	}
	if end.Sub(start) < moment {
		end = start.Add(moment)
	}
	return start, end, nil
}

// takesTime is whether the event keeps its owner from start to end busy.
func (e graphEvent) takesTime(start, end time.Time) bool {
	return !e.IsCancelled && e.ShowAs != showFree && end.Sub(start) > moment
}
func (e graphEvent) key() *string {
	v := e.ETag
	if v == "" && e.ChangeKey != "" {
		v = `W/"` + e.ChangeKey + `"`
	}
	if v == "" {
		return nil
	}
	return &v
}
func (e graphEvent) attendees() []api.CalendarAttendee {
	out := make([]api.CalendarAttendee, 0, len(e.Attendees))
	for _, a := range e.Attendees {
		address := strings.TrimSpace(a.EmailAddress.Address)
		parsed, err := mail.ParseAddress(address)
		if err != nil || parsed.Address != address || len(address) > 254 || strings.ContainsAny(address, "\r\n") {
			continue
		}
		name := bounded(a.EmailAddress.Name, 150)
		attendee := api.CalendarAttendee{Email: toEmail(a.EmailAddress.Address), Name: &name}
		if strings.EqualFold(a.Type, "optional") {
			attendee.Optional = ptr(true)
		}
		out = append(out, attendee)
	}
	return out
}
func (e graphEvent) join() *string {
	if e.OnlineMeeting == nil {
		return nil
	}
	return safeWebURL(e.OnlineMeeting.JoinURL)
}

func (s *Service) oneRemote(ctx context.Context, c store.CalendarConnection, id, token string) (graphEvent, error) {
	raw, err := s.request(ctx, "GET", s.graph(s.calendarPath(c.CalendarID)+"/events/"+url.PathEscape(id)), token, nil, "")
	if err != nil {
		return graphEvent{}, err
	}
	var e graphEvent
	if json.Unmarshal(raw, &e) != nil || e.ID == "" {
		return e, &outlookProblem{what: unreadableAnswer, check: "an event read on its own has no id or is not JSON"}
	}
	return e, nil
}

// showFree is Outlook's showAs of an event that takes no time (never busy).
const showFree = "free"

func eventBody(row store.CalendarEvent) ([]byte, error) {
	var attendees []api.CalendarAttendee
	if err := json.Unmarshal(row.Attendees, &attendees); err != nil {
		return nil, err
	}
	start, end := row.StartsAt.UTC(), row.EndsAt.UTC()
	zone := "UTC"
	if row.AllDay {
		loc, err := time.LoadLocation(row.TimeZone)
		if err != nil {
			return nil, err
		}
		start, end, zone = row.StartsAt.In(loc), row.EndsAt.In(loc), row.TimeZone
	}
	people := make([]map[string]any, 0, len(attendees))
	for _, a := range attendees {
		name := ""
		if a.Name != nil {
			name = *a.Name
		}
		kind := "required"
		if a.Optional != nil && *a.Optional {
			kind = "optional"
		}
		people = append(people, map[string]any{"emailAddress": map[string]string{"address": string(a.Email), "name": name}, "type": kind})
	}
	content := map[string]string{"contentType": "text", "content": row.Notes}
	if row.NotesHtml != nil && *row.NotesHtml != "" {
		content = map[string]string{"contentType": "html", "content": *row.NotesHtml}
	}
	body := map[string]any{"subject": row.Title, "body": content, "start": map[string]string{"dateTime": start.Format("2006-01-02T15:04:05"), "timeZone": zone}, "end": map[string]string{"dateTime": end.Format("2006-01-02T15:04:05"), "timeZone": zone}, "isAllDay": row.AllDay, "location": map[string]string{"displayName": row.Location}, "attendees": people, "transactionId": transactionID(row, row.RemoteGeneration)}
	if row.Free {
		body["showAs"] = showFree // left out, Outlook shows even an all-day event as Busy
	}
	if row.Teams {
		body["isOnlineMeeting"] = true
		body["onlineMeetingProvider"] = "teamsForBusiness"
	}
	if row.Source == invitationSource {
		body["isReminderOn"] = row.ReminderMinutes > 0
		if row.ReminderMinutes > 0 {
			body["reminderMinutesBeforeStart"] = row.ReminderMinutes
		}
	}
	return json.Marshal(body)
}

// transactionID is the stable ID a create of row carries, so Outlook keeps one
// event however often the create is retried (and a lost answer can be matched).
func transactionID(row store.CalendarEvent, generation int32) string {
	return stableTransactionID(row.ID + ":" + strconv.FormatInt(int64(generation), 10))
}

// patchBody is what a change sends to an event already in Outlook: never its
// transaction ID, and the notes only when they changed (or are formatted) and the event is no
// Teams meeting (its body carries the join details; replacing it can turn the
// online meeting off).
func patchBody(row store.CalendarEvent, body []byte) ([]byte, error) {
	var patch map[string]any
	if err := json.Unmarshal(body, &patch); err != nil {
		return nil, err
	}
	delete(patch, "transactionId")
	var sent graphEvent
	_ = json.Unmarshal(row.RemoteSnapshot, &sent)
	// Free is said once, as the event is made: after that Outlook's own Show as
	// stays, as a person may have changed it there. A free all-day event given a
	// time in HyPlug is an appointment: Busy.
	delete(patch, "showAs")
	if !row.Free && !row.AllDay && sent.IsAllDay && sent.ShowAs == showFree {
		patch["showAs"] = "busy"
	}
	// Formatted notes are sent only when HyPlug changed them (Outlook rewrites
	// HTML, so they cannot be compared with what it holds).
	formatted := row.NotesHtml != nil && *row.NotesHtml != ""
	// A message rewritten in Outlook stays as Outlook has it.
	if row.Teams || sent.OnlineMeeting != nil || (formatted && !row.BodyDirty) || (row.OutlookBody && !row.BodyDirty) ||
		(!formatted && sent.Body.ContentType == "text" && strings.TrimSpace(sent.Body.Content) == strings.TrimSpace(row.Notes)) {
		delete(patch, "body")
	}
	// The people are sent only when they are not those Outlook last had:
	// people added in Outlook stay, even those HyPlug cannot read, and so do
	// those of an invitation with more than HyPlug keeps.
	if sent.ID != "" && (sameAttendees(sent.attendees(), row.Attendees) || row.Source == invitationSource && len(sent.Attendees) > maxEventAttendees) ||
		row.Source == "interview" || row.Source == "booking" { // a hold has no people of HyPlug's: those added in Outlook stay
		delete(patch, "attendees")
	}
	return json.Marshal(patch)
}
func toEmail(s string) openapi_types.Email { return openapi_types.Email(strings.TrimSpace(s)) }
