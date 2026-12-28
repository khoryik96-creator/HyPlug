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
	LastModifiedDateTime                                 string
	IsDraft                                              bool // has changes made in Outlook that were not sent to its people
	IsReminderOn                                         *bool
	ReminderMinutesBeforeStart                           int32
	// TextSent is HyPlug's own mark on a receipt it keeps: its text of the
	// event has reached Outlook (see invite_check.go).
	TextSent bool `json:"hyplugTextSent,omitempty"`
	// TextChanged is its mark on the receipt of an invitation whose message
	// was changed in HyPlug since: it is to go, not only its fields filled again.
	TextChanged bool `json:"hyplugTextChanged,omitempty"`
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

// timesIn is when the event starts and ends for a row of HyPlug's: an all-day
// one is of days, which begin at midnight in the row's time zone (Outlook
// answers with midnight UTC).
func (e graphEvent) timesIn(zone string) (start, end time.Time, err error) {
	if start, end, err = e.times(); err != nil || !e.IsAllDay {
		return start, end, err
	}
	loc, err := time.LoadLocation(zone)
	if err != nil {
		return time.Time{}, time.Time{}, err
	}
	if start, err = e.Start.day(loc); err == nil {
		end, err = e.End.day(loc)
	}
	return start, end, err
}

func (t graphTime) day(loc *time.Location) (time.Time, error) {
	return time.ParseInLocation(time.DateOnly, t.DateTime[:min(len(t.DateTime), len(time.DateOnly))], loc)
}

// allDayDates are the midnights an all-day row starts and ends at, in its time
// zone. One taken from Outlook before HyPlug knew better is at midnight UTC.
func allDayDates(row store.CalendarEvent) (start, end time.Time, err error) {
	loc, err := time.LoadLocation(row.TimeZone)
	if err != nil {
		return start, end, err
	}
	day := func(at time.Time) time.Time {
		local, utc := at.In(loc), at.UTC()
		if h, m, _ := local.Clock(); h+m != 0 && utc.Equal(utc.Truncate(24*time.Hour)) {
			local = utc
		}
		return time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, loc)
	}
	return day(row.StartsAt), day(row.EndsAt), nil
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

// oneRemote reads one event as Outlook has it now, its message as text.
func (s *Service) oneRemote(ctx context.Context, c store.CalendarConnection, id, token string) (graphEvent, error) {
	return s.oneRemoteAs(ctx, "text", c, id, token)
}

func (s *Service) oneRemoteAs(ctx context.Context, messages string, c store.CalendarConnection, id, token string) (graphEvent, error) {
	raw, err := s.requestAs(ctx, messages, "GET", s.graph(s.calendarPath(c.CalendarID)+"/events/"+url.PathEscape(id)), token, nil, "")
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
		var err error
		if start, end, err = allDayDates(row); err != nil {
			return nil, err
		}
		zone = row.TimeZone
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

func toEmail(s string) openapi_types.Email { return openapi_types.Email(strings.TrimSpace(s)) }
