package emails

// Meeting invitations in Outlook Mail, as Outlook shows them: the meeting's
// time, place and organiser above the message, with Accept, Tentative and
// Decline. The mailbox's connection reads the invitation and its meeting
// (Mail.ReadWrite may); the answer goes through the user's calendar
// connection (Invitations), which may change the calendar.

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// Invitations answers a meeting invitation in the user's Outlook calendar
// (calendars module): accept, tentative or decline, with a note for the
// organiser (sent only with sendResponse: when the organiser asked for answers), when the calendar is connected with mailbox's account. Its
// errors that say why have an InvitationProblem() string method
// (invitationError).
type Invitations interface {
	AnswerInvitation(ctx context.Context, p authz.Principal, mailbox, eventID, answer, comment string, sendResponse bool) error
}

// AnswerInvitationsWith lets Outlook Mail answer meeting invitations (without
// it, answering says to connect the calendar).
func (m *Module) AnswerInvitationsWith(i Invitations) { m.service.invitations = i }

// outlookMeetingRead asks for the invitation with its meeting as the
// calendar holds it (the meeting is left out when it is no longer there).
const outlookMeetingRead = "?$expand=microsoft.graph.eventMessage/event"

// commentLimit is the longest note sent with an answer.
const commentLimit = 1000

type graphMeetingTime struct{ DateTime, TimeZone string }

// outlookEventMessage is a meeting message (an invitation, its cancellation,
// or an answer to it) with its meeting.
type outlookEventMessage struct {
	ODataType                  string `json:"@odata.type"`
	MeetingMessageType         string
	Subject                    string
	StartDateTime, EndDateTime graphMeetingTime
	IsAllDay                   bool
	Location                   struct{ DisplayName string }
	From, Sender               outlookRecipient
	Event                      *struct {
		ID, Subject, OriginalStartTimeZone string
		Start, End                         graphMeetingTime
		IsAllDay, IsCancelled              bool
		ResponseRequested                  bool
		Location                           struct{ DisplayName string }
		Organizer                          outlookRecipient
		ResponseStatus                     struct{ Response string }
	}
}

// meetingMessage: Microsoft's type for a meeting message other than an answer
// to one (an answer shows as a plain message).
func meetingMessage(odataType string) bool {
	t := strings.ToLower(odataType)
	return strings.HasPrefix(t, "#microsoft.graph.eventmessage") && t != "#microsoft.graph.eventmessageresponse"
}

// meetingKind is what the message does: "request", "cancellation", or ""
// (an answer to an invitation, or no meeting message).
func meetingKind(m outlookEventMessage) string {
	switch strings.ToLower(m.MeetingMessageType) {
	case "meetingrequest":
		return "request"
	case "meetingcancelled":
		return "cancellation"
	case "":
		if strings.EqualFold(m.ODataType, "#microsoft.graph.eventMessageRequest") {
			return "request"
		}
	}
	return ""
}

// meetingInstant is a time as Microsoft gives it (in UTC, as HyPlug asks
// for no other zone).
func meetingInstant(t graphMeetingTime) (time.Time, error) {
	if v, err := time.Parse(time.RFC3339Nano, t.DateTime); err == nil {
		return v.UTC(), nil
	}
	loc := time.UTC
	if t.TimeZone != "" && !strings.EqualFold(t.TimeZone, "UTC") {
		var err error
		if loc, err = time.LoadLocation(t.TimeZone); err != nil {
			return time.Time{}, errors.New("outlook gave a meeting time in an unknown time zone")
		}
	}
	v, err := time.ParseInLocation("2006-01-02T15:04:05.999999999", t.DateTime, loc)
	return v.UTC(), err
}

var meetingResponses = map[string]api.OutlookMeetingResponse{
	"accepted": api.OutlookMeetingResponseAccepted, "tentativelyaccepted": api.OutlookMeetingResponseTentative,
	"declined": api.OutlookMeetingResponseDeclined, "organizer": api.OutlookMeetingResponseOrganizer,
}

// meetingOf is the meeting a message invites to or cancels, and its id in the
// calendar ("" when no longer there); nil for any other message.
func meetingOf(m outlookEventMessage) (*api.OutlookMeeting, string, error) {
	kind := meetingKind(m)
	if !meetingMessage(m.ODataType) || kind == "" {
		return nil, "", nil
	}
	out := api.OutlookMeeting{Kind: api.OutlookMeetingKind(kind), Title: m.Subject, AllDay: m.IsAllDay, TimeZone: m.StartDateTime.TimeZone,
		Location: m.Location.DisplayName, Response: api.OutlookMeetingResponseNone, Cancelled: kind == "cancellation"}
	start, end, organizer, eventID := m.StartDateTime, m.EndDateTime, m.From, ""
	if organizer.EmailAddress.Address == "" {
		organizer = m.Sender
	}
	if e := m.Event; e != nil {
		eventID, start, end, out.AllDay, out.InCalendar = e.ID, e.Start, e.End, e.IsAllDay, e.ID != ""
		out.Cancelled = out.Cancelled || e.IsCancelled
		out.ResponseRequested = e.ResponseRequested
		if e.Subject != "" {
			out.Title = e.Subject
		}
		if e.Location.DisplayName != "" {
			out.Location = e.Location.DisplayName
		}
		if e.OriginalStartTimeZone != "" {
			out.TimeZone = e.OriginalStartTimeZone
		}
		if e.Organizer.EmailAddress.Address != "" {
			organizer = e.Organizer
		}
		if r, ok := meetingResponses[strings.ToLower(e.ResponseStatus.Response)]; ok {
			out.Response = r
		}
	}
	var err error
	if out.Start, err = meetingInstant(start); err != nil {
		return nil, "", err
	}
	if out.End, err = meetingInstant(end); err != nil {
		return nil, "", err
	}
	out.Title, out.Location, out.TimeZone = truncate(strings.TrimSpace(out.Title), 500), truncate(strings.TrimSpace(out.Location), 500), truncate(out.TimeZone, 100)
	out.Organizer = apiconv.OrNull[api.OutlookPerson](nil)
	if organizer.EmailAddress.Address != "" {
		who := person(organizer)
		out.Organizer = apiconv.OrNull(&who)
	}
	return &out, eventID, nil
}

// outlookMeeting reads the message's meeting from Outlook (nil: it is no
// meeting invitation or cancellation).
func (s *Service) outlookMeeting(ctx context.Context, token, path string) (*api.OutlookMeeting, string, error) {
	var m outlookEventMessage
	if err := s.outlookRequest(ctx, token, http.MethodGet, path+outlookMeetingRead, nil, &m); err != nil {
		return nil, "", err
	}
	return meetingOf(m)
}

// readingMeeting is the meeting shown above a message Microsoft typed as
// odataType. It never stops the message opening: a meeting that cannot be
// read is left out, and unread says so (the message is read again next
// time, never kept as one with no meeting).
func (s *Service) readingMeeting(ctx context.Context, token, path, odataType string) (meeting nullable.Nullable[api.OutlookMeeting], unread bool) {
	if !meetingMessage(odataType) {
		return apiconv.OrNull[api.OutlookMeeting](nil), false
	}
	m, _, err := s.outlookMeeting(ctx, token, path)
	if err != nil {
		logx.From(ctx).Warn("outlook mail: meeting not read", "error", err)
		return apiconv.OrNull[api.OutlookMeeting](nil), true
	}
	return apiconv.OrNull(m), false
}

var invitationAnswers = map[api.OutlookInvitationAnswerAnswer]api.OutlookMeetingResponse{
	api.OutlookInvitationAnswerAnswerAccept: api.OutlookMeetingResponseAccepted, api.OutlookInvitationAnswerAnswerTentative: api.OutlookMeetingResponseTentative,
	api.OutlookInvitationAnswerAnswerDecline: api.OutlookMeetingResponseDeclined,
}

// answerOutlookInvitation accepts, tentatively accepts or declines the
// meeting a message invites to; the organiser gets the answer, with the note.
// The meeting is read again from the message, so only its own can be answered.
func (s *Service) answerOutlookInvitation(ctx context.Context, p authz.Principal, id string, in api.OutlookInvitationAnswer) (api.OutlookMeeting, error) {
	response, ok := invitationAnswers[in.Answer]
	if !ok {
		return api.OutlookMeeting{}, apperr.Validation(apperr.FieldErrors{{Field: "answer", Message: "choose accept, tentative or decline"}})
	}
	comment := ""
	if in.Comment != nil {
		comment = strings.TrimSpace(*in.Comment)
	}
	if len([]rune(comment)) > commentLimit {
		return api.OutlookMeeting{}, apperr.Validation(apperr.FieldErrors{{Field: "comment", Message: "keep the note to 1000 characters"}})
	}
	var token, path, mailbox string
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		box, row, err := loadOutlookMessage(ctx, store.New(tx), p.UserID, id)
		if err != nil {
			return err
		}
		if token, err = s.mailboxAccess(ctx, box); err != nil {
			return outlookFailure(err, false)
		}
		path, mailbox = s.outlookMessagePath(row), box.Address
		return nil
	})
	if err != nil {
		return api.OutlookMeeting{}, err
	}
	meeting, eventID, err := s.outlookMeeting(ctx, token, path)
	switch {
	case err != nil:
		return api.OutlookMeeting{}, outlookFailure(err, false)
	case meeting == nil || meeting.Kind != api.OutlookMeetingKindRequest:
		return api.OutlookMeeting{}, apperr.Validation(apperr.FieldErrors{{Field: "message", Message: "this message is not a meeting invitation"}})
	case meeting.Cancelled:
		return api.OutlookMeeting{}, apperr.New(api.ErrorCodeOUTLOOKMEETINGCANCELLED, "The organiser cancelled this meeting.")
	case !meeting.InCalendar:
		return api.OutlookMeeting{}, meetingGone()
	case meeting.Response == api.OutlookMeetingResponseOrganizer:
		return api.OutlookMeeting{}, apperr.New(api.ErrorCodeOUTLOOKMEETINGREFUSED, "You organise this meeting, so there is no invitation to answer.")
	case s.invitations == nil:
		return api.OutlookMeeting{}, invitationError(errNoCalendar)
	}
	// The organiser hears of the answer only when they asked for answers:
	// Microsoft refuses one sent to a meeting that asked for none (a town hall).
	if err := s.invitations.AnswerInvitation(ctx, p, mailbox, eventID, string(in.Answer), comment, meeting.ResponseRequested); err != nil {
		return api.OutlookMeeting{}, invitationError(err)
	}
	// The answer kind alone: never the note, the meeting or who is in it.
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		return audit.Record(ctx, tx, audit.Entry{Action: "outlook.invitation_answered", EntityType: "outlook_message", EntityID: id,
			Changes: map[string]any{"response": map[string]any{"to": string(response)}}})
	})
	if err != nil {
		return api.OutlookMeeting{}, outlookFailure(err, true)
	}
	meeting.Response = response
	// Outlook takes a declined meeting out of the calendar: there is nothing
	// left to answer again.
	meeting.InCalendar = response != api.OutlookMeetingResponseDeclined
	return *meeting, nil
}

func meetingGone() error {
	return apperr.New(api.ErrorCodeOUTLOOKMEETINGGONE, "This meeting is no longer in your Outlook calendar.")
}

// errNoCalendar: answering is not wired (no calendar module).
var errNoCalendar = &noCalendar{}

type noCalendar struct{}

func (*noCalendar) Error() string             { return "no calendar to answer invitations" }
func (*noCalendar) InvitationProblem() string { return "not_connected" }

// invitationError is why the calendar could not answer, in words.
func invitationError(err error) error {
	var problem interface{ InvitationProblem() string }
	if !errors.As(err, &problem) {
		return err
	}
	switch problem.InvitationProblem() {
	case "not_connected":
		return apperr.New(api.ErrorCodeOUTLOOKNOCALENDAR,
			"Answering an invitation uses your Outlook calendar. Connect Outlook in Calendar, with this mailbox's Microsoft account, then try again.")
	case "other_account":
		account := "another Microsoft account"
		var other interface{ CalendarAccount() string }
		if errors.As(err, &other) && other.CalendarAccount() != "" {
			account = other.CalendarAccount()
		}
		return apperr.New(api.ErrorCodeOUTLOOKNOCALENDAR,
			"Your Outlook calendar is connected as "+account+", not this mailbox. Answer in Outlook, or connect the calendar with this mailbox's account.")
	case "gone":
		return meetingGone()
	case "refused":
		return apperr.New(api.ErrorCodeOUTLOOKMEETINGREFUSED, "Outlook refused the answer. Open the invitation in Outlook to answer it there.")
	case "busy":
		return apperr.New(api.ErrorCodeOUTLOOKUNAVAILABLE, outlookBusyChange)
	case "unreachable":
		return apperr.New(api.ErrorCodeOUTLOOKUNAVAILABLE, "Could not reach your Outlook calendar, so the answer was not sent. Try again in a minute.")
	}
	return apperr.New(api.ErrorCodeOUTLOOKUNAVAILABLE, "Outlook did not confirm the answer. Check your calendar in Outlook before trying again.")
}
