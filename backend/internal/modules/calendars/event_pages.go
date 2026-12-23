package calendars

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/graphlink"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

const (
	// maxEventAttendees is the most people an event a sync reads may have (an
	// interview invitation holds no more).
	maxEventAttendees = 100
	// maxEvents is the most events one refresh reads.
	maxEvents = 10_000
	// maxEventPages is the most pages one refresh asks for: enough for
	// maxEvents when Outlook gives ten at a time, its smallest usual page
	// (it is asked for 250, but long descriptions make its pages small).
	maxEventPages = maxEvents / 10
	// maxStalePages is how many pages in a row may bring nothing new before
	// Outlook is taken to be going round in circles.
	maxStalePages = 5
	// smallestPeriod is the shortest period not halved again.
	smallestPeriod = 24 * time.Hour
)

const eventFields = "id,subject,body,bodyPreview,start,end,isAllDay,isCancelled,isOrganizer,sensitivity,showAs,location,onlineMeeting,webLink,changeKey,attendees,transactionId"

// eventList is events in the order Outlook first gave them. One given twice
// (calendarView repeats events across its pages) is there once, as it was
// given last.
type eventList struct {
	at     map[string]int
	events []graphEvent
}

// take adds e, and is whether it was not there yet.
func (l *eventList) take(e graphEvent) bool {
	if at, ok := l.at[e.ID]; ok {
		l.events[at] = e
		return false
	}
	l.at[e.ID] = len(l.events)
	l.events = append(l.events, e)
	return true
}

// eventRead is one refresh's reading of a calendar.
type eventRead struct {
	list   eventList
	pages  int  // asked for so far
	halved bool // a period was read again in halves (logged once)
}

// readEvents is every event of the connected calendar between two moments,
// or an error: never a part of them as if it were all.
func (s *Service) readEvents(ctx context.Context, c store.CalendarConnection, token string, from, to time.Time) ([]graphEvent, error) {
	read := eventRead{list: eventList{at: map[string]int{}}}
	if err := s.readPeriod(ctx, c, token, from, to, &read); err != nil {
		return nil, err
	}
	return read.list.events, nil
}

// readPeriod reads the events of a period. Where Outlook's way from one page
// to the next goes wrong, the period is read again as two halves: each has
// fewer pages to go wrong, and one that fits a page has none.
func (s *Service) readPeriod(ctx context.Context, c store.CalendarConnection, token string, from, to time.Time, read *eventRead) error {
	events, err := s.readPages(ctx, c, token, from, to, &read.pages)
	var problem *outlookProblem
	if errors.As(err, &problem) && problem.shorter && to.Sub(from) > smallestPeriod {
		if !read.halved {
			read.halved = true
			logx.From(ctx).Info("outlook calendar: read in shorter periods", "error", problem, "link", problem.link)
		}
		half := from.Add(to.Sub(from) / 2)
		if err := s.readPeriod(ctx, c, token, from, half, read); err != nil {
			return err
		}
		return s.readPeriod(ctx, c, token, half, to, read)
	}
	if err != nil {
		return err
	}
	for _, e := range events {
		read.list.take(e)
	}
	if len(read.list.events) > maxEvents {
		return errTooManyEvents
	}
	return nil
}

// readPages follows Outlook's links from a period's first page to its last.
// pages counts those asked for in the whole refresh.
func (s *Service) readPages(ctx context.Context, c store.CalendarConnection, token string, from, to time.Time, pages *int) ([]graphEvent, error) {
	q := url.Values{"startDateTime": {from.UTC().Format(time.RFC3339)}, "endDateTime": {to.UTC().Format(time.RFC3339)}, "$top": {"250"}, "$select": {eventFields}}
	next := s.graph(s.calendarPath(c.CalendarID)+"/calendarView") + "?" + q.Encode()
	list, asked, stale := eventList{at: map[string]int{}}, map[string]bool{}, 0
	for next != "" {
		following := len(asked) > 0
		switch {
		case !graphlink.Safe(s.config.Provider.GraphURL, next): // the token goes with it
			return nil, brokenPaging("the next link does not lead to Microsoft Graph", next)
		case asked[next]:
			return nil, brokenPaging("the next link was followed before", next)
		case stale >= maxStalePages:
			return nil, brokenPaging("page after page brought nothing new", next)
		case *pages >= maxEventPages:
			return nil, &outlookProblem{what: incompleteCalendar, check: "no end within the pages one refresh asks for", link: graphlink.Shape(next)}
		}
		asked[next] = true
		*pages++
		raw, err := s.request(ctx, "GET", next, token, nil, "")
		if following && linkRefused(err) {
			return nil, brokenPaging("the next link was refused ("+err.Error()+")", next)
		}
		if err != nil {
			return nil, err
		}
		var page struct {
			Value *[]graphEvent `json:"value"`
			Next  string        `json:"@odata.nextLink"`
		}
		if json.Unmarshal(raw, &page) != nil || page.Value == nil {
			return nil, &outlookProblem{what: unreadableAnswer, check: "a page has no list of events", link: graphlink.Shape(next), shorter: following}
		}
		stale++
		for _, e := range *page.Value {
			if e.ID == "" {
				return nil, &outlookProblem{what: unreadableAnswer, check: "an event has no id", link: graphlink.Shape(next)}
			}
			if _, _, err := e.times(); err != nil {
				return nil, err
			}
			if len(e.Attendees) > maxEventAttendees {
				return nil, errTooManyPeople
			}
			if list.take(e) {
				stale = 0
			}
		}
		if len(list.events) > maxEvents {
			return nil, errTooManyEvents
		}
		next = page.Next
	}
	return list.events, nil
}

func brokenPaging(check, link string) error {
	return &outlookProblem{what: incompleteCalendar, check: check, link: graphlink.Shape(link), shorter: true}
}

// linkRefused is whether Outlook would not answer a link it gave itself. A
// sign-in refused only there is no reason to ask the person to reconnect: the
// page before it was given, and the halves tell if the sign-in has ended.
// Asked to wait, or out of reach, the refresh ends and tries again later.
func linkRefused(err error) bool {
	var provider *providerError
	return errors.As(err, &provider) && provider.Status != http.StatusTooManyRequests &&
		(provider.Status/100 == 4 || provider.Status == http.StatusInternalServerError)
}
