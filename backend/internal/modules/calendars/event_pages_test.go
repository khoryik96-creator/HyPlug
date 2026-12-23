package calendars

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

var periodStart = time.Date(2026, 11, 22, 0, 0, 0, 0, time.UTC)

const period = 125 * 24 * time.Hour // as syncWindow's

// pagedOutlook is a stand-in Outlook that gives a calendar in pages. It takes
// its next link back however the path is written, as Graph does.
type pagedOutlook struct {
	*httptest.Server
	events  []pagedEvent
	perPage int
	link    func(host, query string) string // the next link; the plain one when nil
	answer  func(w http.ResponseWriter, from, to time.Time, skip int) bool
	asked   int
	periods [][2]time.Time // of the first pages asked for
}
type pagedEvent struct {
	id, subject string
	start, end  time.Time
}

func newPagedOutlook(t *testing.T, events []pagedEvent, perPage int) *pagedOutlook {
	t.Helper()
	o := &pagedOutlook{events: events, perPage: perPage}
	o.Server = httptest.NewServer(http.HandlerFunc(o.serve))
	t.Cleanup(o.Close)
	return o
}

func (o *pagedOutlook) serve(w http.ResponseWriter, r *http.Request) {
	o.asked++
	if r.Header.Get("Authorization") != "Bearer private-access" {
		w.WriteHeader(http.StatusTeapot)
		return
	}
	from, _ := time.Parse(time.RFC3339, r.URL.Query().Get("startDateTime"))
	to, _ := time.Parse(time.RFC3339, r.URL.Query().Get("endDateTime"))
	skip, _ := strconv.Atoi(r.URL.Query().Get("$skip"))
	if skip == 0 {
		o.periods = append(o.periods, [2]time.Time{from, to})
	}
	if o.answer != nil && o.answer(w, from, to, skip) {
		return
	}
	in := []pagedEvent{}
	for _, e := range o.events {
		if e.start.Before(to) && e.end.After(from) {
			in = append(in, e)
		}
	}
	page := map[string]any{"value": pagedValues(in[min(skip, len(in)):min(skip+o.perPage, len(in))])}
	if skip+o.perPage < len(in) {
		page["@odata.nextLink"] = o.next(from, to, skip+o.perPage)
	}
	_ = json.NewEncoder(w).Encode(page)
}

func (o *pagedOutlook) next(from, to time.Time, skip int) string {
	query := url.Values{"startDateTime": {from.Format(time.RFC3339)}, "endDateTime": {to.Format(time.RFC3339)}, "$skip": {strconv.Itoa(skip)}}.Encode()
	if o.link != nil {
		return o.link(o.URL, query)
	}
	return o.URL + "/me/calendars/AAMk=/calendarView?" + query
}

func pagedValues(events []pagedEvent) []map[string]any {
	out := make([]map[string]any, 0, len(events))
	at := func(t time.Time) map[string]string {
		return map[string]string{"dateTime": t.Format("2006-01-02T15:04:05"), "timeZone": "UTC"}
	}
	for _, e := range events {
		out = append(out, map[string]any{"id": e.id, "subject": e.subject, "start": at(e.start), "end": at(e.end)})
	}
	return out
}

func (o *pagedOutlook) read(t *testing.T, ctx context.Context) ([]graphEvent, error) { //nolint:revive // t first, as every helper here
	t.Helper()
	m := New(nil)
	m.ConnectOutlookWith(Deps{}, Config{HTTP: o.Client(), Provider: Provider{AuthorizeURL: o.URL, TokenURL: o.URL, GraphURL: o.URL}})
	return m.service.readEvents(ctx, store.CalendarConnection{CalendarID: "AAMk="}, "private-access", periodStart, periodStart.Add(period))
}

// spread is n one-hour events spread evenly over the period.
func spread(n int) []pagedEvent {
	events := make([]pagedEvent, n)
	for i := range events {
		start := periodStart.Add(period / time.Duration(n) * time.Duration(i)).Truncate(time.Second)
		events[i] = pagedEvent{id: fmt.Sprintf("event-%05d", i), start: start, end: start.Add(time.Hour)}
	}
	return events
}

func assertAll(t *testing.T, want []pagedEvent, got []graphEvent) {
	t.Helper()
	ids := map[string]int{}
	for _, e := range got {
		ids[e.ID]++
	}
	missing := 0
	for _, e := range want {
		if ids[e.id] != 1 {
			missing++
		}
	}
	assert.Zero(t, missing, "every event is there, once")
	assert.Len(t, got, len(want))
}

// A calendar with a second page failed for ever when Outlook wrote the link
// to it in other words than HyPlug had asked: Microsoft says to follow it as
// it is.
func TestOutlooksNextPageIsReadHoweverItsLinkIsWritten(t *testing.T) {
	for name, path := range map[string]string{
		"as asked":            "/me/calendars/AAMk=/calendarView",
		"in brackets":         "/me/calendars('AAMk=')/calendarView",
		"other capitals":      "/Me/Calendars/AAMk=/calendarview",
		"escaped":             "/me/calendars('AAMk%3D')/calendarView",
		"the person's id":     "/users/0f1e-aaaa/calendars/AAMk=/calendarView",
		"id in brackets":      "/users('0f1e-aaaa')/calendars('AAMk%3D')/calendarView",
		"address":             "/users('dana.lim%40example.test')/calendar/calendarView",
		"the main calendar":   "/me/calendarView",
		"with a # at its end": "/me/calendarView",
	} {
		t.Run(name, func(t *testing.T) {
			events := spread(600)
			o := newPagedOutlook(t, events, 250)
			o.link = func(host, query string) string {
				if strings.Contains(name, "#") {
					query += "#"
				}
				return host + path + "?" + query
			}
			got, err := o.read(t, context.Background())
			require.NoError(t, err)
			assertAll(t, events, got)
			assert.Equal(t, 3, o.asked, "three pages, nothing read twice")
		})
	}
}

// calendarView is known to give an event again on a later page: it is one
// event, as given last, and no reason to throw the calendar away.
func TestAnEventOutlookGivesTwiceIsTakenOnce(t *testing.T) {
	o := newPagedOutlook(t, nil, 2)
	hour := func(id, subject string, h int) pagedEvent {
		start := periodStart.Add(time.Duration(h) * time.Hour)
		return pagedEvent{id: id, subject: subject, start: start, end: start.Add(time.Hour)}
	}
	o.answer = func(w http.ResponseWriter, from, to time.Time, skip int) bool {
		page := map[string]any{"value": pagedValues([]pagedEvent{hour("a", "", 1), hour("b", "Before", 2), hour("b", "Before", 2)}), "@odata.nextLink": o.next(from, to, 1)}
		if skip > 0 {
			page = map[string]any{"value": pagedValues([]pagedEvent{hour("b", "Moved", 5), hour("c", "", 6)})}
		}
		_ = json.NewEncoder(w).Encode(page)
		return true
	}
	got, err := o.read(t, context.Background())
	require.NoError(t, err)
	require.Len(t, got, 3)
	assert.Equal(t, []string{"a", "b", "c"}, []string{got[0].ID, got[1].ID, got[2].ID})
	assert.Equal(t, "Moved", got[1].Subject, "as given last")
	assert.Contains(t, got[1].Start.DateTime, "T05:00")
}

// Where the way to the next page goes wrong, the calendar is still read in
// full, in shorter periods, and the token goes nowhere but Outlook.
func TestALinkGoneWrongIsGotRoundWithShorterPeriods(t *testing.T) {
	elsewhere := 0
	foreign := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { elsewhere++ }))
	defer foreign.Close()
	circles := 0
	for name, set := range map[string]func(*pagedOutlook){
		"another host": func(o *pagedOutlook) {
			o.link = func(_, query string) string { return foreign.URL + "/me/calendarView?" + query }
		},
		"cannot be read": func(o *pagedOutlook) { o.link = func(host, _ string) string { return host + "/%zz" } },
		"the same page again": func(o *pagedOutlook) {
			o.link = func(host, query string) string {
				q, _ := url.ParseQuery(query)
				q.Set("$skip", "20")
				return host + "/me/calendarView?" + q.Encode()
			}
			o.events, o.perPage = spread(300), 20
		},
		"round in circles": func(o *pagedOutlook) {
			o.link = func(host, query string) string {
				circles++
				q, _ := url.ParseQuery(query)
				q.Set("$skip", "1")
				return host + "/me/calendarView?" + q.Encode() + "&again=" + strconv.Itoa(circles)
			}
		},
		"refused": func(o *pagedOutlook) {
			o.answer = func(w http.ResponseWriter, _, _ time.Time, skip int) bool {
				if skip > 0 {
					w.WriteHeader(http.StatusForbidden)
				}
				return skip > 0
			}
		},
		"no events in it": func(o *pagedOutlook) {
			o.answer = func(w http.ResponseWriter, _, _ time.Time, skip int) bool {
				if skip > 0 {
					_, _ = w.Write([]byte(`{}`))
				}
				return skip > 0
			}
		},
	} {
		t.Run(name, func(t *testing.T) {
			o := newPagedOutlook(t, spread(900), 250)
			set(o)
			got, err := o.read(t, context.Background())
			require.NoError(t, err)
			assertAll(t, o.events, got)
			assert.LessOrEqual(t, o.asked, 100, "a reasonable number of requests")
		})
	}
	assert.Zero(t, elsewhere, "the token stays with Outlook")
}

// The shorter periods cover the whole one, to its last moment: an event over
// the middle is there once, one that starts just there or ends the period
// is not lost.
func TestShorterPeriodsLeaveNothingOut(t *testing.T) {
	half, end := periodStart.Add(period/2), periodStart.Add(period)
	events := append(spread(40),
		pagedEvent{id: "over-the-middle", start: half.Add(-time.Hour), end: half.Add(time.Hour)},
		pagedEvent{id: "at-the-middle", start: half, end: half.Add(time.Minute)},
		pagedEvent{id: "before-the-middle", start: half.Add(-time.Minute), end: half},
		pagedEvent{id: "at-the-end", start: end.Add(-time.Second), end: end.Add(time.Hour)},
		pagedEvent{id: "whole", start: periodStart.Add(-time.Hour), end: end.Add(time.Hour)})
	o := newPagedOutlook(t, events, 25)
	o.link = func(string, string) string { return "https://untrusted.test/steal" }
	got, err := o.read(t, context.Background())
	require.NoError(t, err)
	assertAll(t, events, got)
	require.Equal(t, [2]time.Time{periodStart, end}, o.periods[0], "all of it first")
	require.Greater(t, len(o.periods), 2)
	assert.Equal(t, periodStart, o.periods[1][0])
	assert.Equal(t, o.periods[1][1], o.periods[2][0], "one goes on where the other ends")
	assert.Equal(t, end, o.periods[len(o.periods)-1][1])
}

// Long descriptions make Outlook's pages small: a full calendar still fits.
func TestAFullCalendarInSmallPagesIsReadToItsEnd(t *testing.T) {
	events := spread(maxEvents)
	o := newPagedOutlook(t, events, 10)
	got, err := o.read(t, context.Background())
	require.NoError(t, err)
	assertAll(t, events, got)
	assert.Equal(t, 1000, o.asked)

	o = newPagedOutlook(t, spread(maxEvents+1), 250)
	_, err = o.read(t, context.Background())
	require.ErrorIs(t, err, errTooManyEvents)
}

// Too much for one answer is asked for in shorter periods.
func TestAnAnswerTooBigToReadIsAskedForInParts(t *testing.T) {
	events := spread(90)
	o := newPagedOutlook(t, events, 250)
	o.answer = func(w http.ResponseWriter, from, to time.Time, _ int) bool {
		big := to.Sub(from) > 40*24*time.Hour
		if big {
			_, _ = w.Write(bytes.Repeat([]byte(" "), 5<<20+1))
		}
		return big
	}
	got, err := o.read(t, context.Background())
	require.NoError(t, err)
	assertAll(t, events, got)
}

// When no way leads to the whole calendar, reading ends soon, with an error
// and never with a part of it.
func TestACalendarThatCannotBeReadWholeIsAnErrorSoon(t *testing.T) {
	made := 0
	for name, c := range map[string]struct {
		answer func(o *pagedOutlook, w http.ResponseWriter, from, to time.Time, skip int)
		most   int
		want   string
	}{
		"every link leads elsewhere": {func(_ *pagedOutlook, w http.ResponseWriter, from, _ time.Time, _ int) {
			_ = json.NewEncoder(w).Encode(map[string]any{"value": pagedValues([]pagedEvent{{id: "a", start: from, end: from.Add(time.Hour)}}), "@odata.nextLink": "https://untrusted.test/steal"})
		}, 10, incompleteCalendar},
		"always round in circles": {func(o *pagedOutlook, w http.ResponseWriter, from, to time.Time, skip int) {
			_ = json.NewEncoder(w).Encode(map[string]any{"value": []any{}, "@odata.nextLink": o.next(from, to, skip+1)})
		}, 60, incompleteCalendar},
		"always another page": {func(o *pagedOutlook, w http.ResponseWriter, from, to time.Time, skip int) {
			made++
			_ = json.NewEncoder(w).Encode(map[string]any{"value": pagedValues([]pagedEvent{{id: "new-" + strconv.Itoa(made), start: from, end: from.Add(time.Hour)}}), "@odata.nextLink": o.next(from, to, skip+1)})
		}, maxEventPages, incompleteCalendar},
		"an event without an id on the second page": {func(o *pagedOutlook, w http.ResponseWriter, from, to time.Time, skip int) {
			_ = json.NewEncoder(w).Encode(map[string]any{"value": pagedValues([]pagedEvent{{id: strings.Repeat("a", 1-skip), start: from, end: from.Add(time.Hour)}}), "@odata.nextLink": o.next(from, to, skip+1)})
		}, 2, unreadableAnswer},
		"no answer to the second page": {func(o *pagedOutlook, w http.ResponseWriter, from, to time.Time, skip int) {
			if skip > 0 {
				w.WriteHeader(http.StatusServiceUnavailable)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"value": []any{}, "@odata.nextLink": o.next(from, to, skip+1)})
		}, 2, "Outlook answered with an error (503)"},
	} {
		t.Run(name, func(t *testing.T) {
			o := newPagedOutlook(t, nil, 1)
			o.answer = func(w http.ResponseWriter, from, to time.Time, skip int) bool {
				c.answer(o, w, from, to, skip)
				return true
			}
			got, err := o.read(t, context.Background())
			require.Error(t, err)
			assert.Nil(t, got)
			assert.Equal(t, c.want, whatWentWrong(err))
			assert.LessOrEqual(t, o.asked, c.most)
		})
	}
}

// The log says which check failed and how Outlook wrote its link, and nothing
// of whose calendar it is.
func TestTheLogShowsTheLinksShapeAndNothingPrivate(t *testing.T) {
	var log bytes.Buffer
	o := newPagedOutlook(t, spread(30), 10)
	o.link = func(string, string) string {
		return "https://elsewhere.test/v1.0/users('dana.lim@example.test')/calendars('AAMk-private')/calendarView?$skiptoken=secret"
	}
	_, err := o.read(t, logx.Into(context.Background(), slog.New(slog.NewTextHandler(&log, nil))))
	require.NoError(t, err)
	assert.Equal(t, 1, strings.Count(log.String(), "read in shorter periods"), "once a refresh")
	assert.Contains(t, log.String(), "the next link does not lead to Microsoft Graph")
	assert.Contains(t, log.String(), "https://elsewhere.test/v1.0/users({id})/calendars({id})/calendarView")
	for _, private := range []string{"dana", "AAMk", "secret", "private-access", "event-0"} {
		assert.NotContains(t, log.String(), private)
	}
}
