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
	shifts  bool                            // its order shifts between pages: one event is given again, another never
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
	if o.shifts && skip > 0 && skip < len(in) {
		in[skip-1], in[skip] = in[skip], in[skip-1]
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
	events, _, err := m.service.readEvents(ctx, store.CalendarConnection{CalendarID: "AAMk="}, "private-access", periodStart, periodStart.Add(period))
	return events, err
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

// Outlook links its pages by how many events to skip, in no order it
// promises. When that order shifts, a later page gives an event again and
// passes another over: taking the repeat once dropped a real meeting, and its
// busy time, without a word.
func TestAnEventPassedOverBetweenPagesIsNotLost(t *testing.T) {
	events := spread(40)
	o := newPagedOutlook(t, events, 15)
	o.shifts = true
	got, err := o.read(t, context.Background())
	require.NoError(t, err)
	assertAll(t, events, got)
	assert.Greater(t, len(o.periods), 1, "read in shorter periods")

	o = newPagedOutlook(t, spread(40), 15) // twice on one page: nothing shifted
	o.answer = func(w http.ResponseWriter, _, _ time.Time, _ int) bool {
		_ = json.NewEncoder(w).Encode(map[string]any{"value": pagedValues([]pagedEvent{events[0], events[1], events[1]})})
		return true
	}
	got, err = o.read(t, context.Background())
	require.NoError(t, err)
	assertAll(t, events[:2], got)
	assert.Equal(t, 1, o.asked)
}

// A busy day in small pages is read in parts of a day.
func TestADayOfManyMeetingsInSmallPagesIsRead(t *testing.T) {
	events := make([]pagedEvent, 16)
	for i := range events {
		start := periodStart.Add(50*24*time.Hour + time.Duration(i)*90*time.Minute)
		events[i] = pagedEvent{id: fmt.Sprintf("event-%02d", i), start: start, end: start.Add(30 * time.Minute)}
	}
	o := newPagedOutlook(t, events, 5)
	o.shifts = true
	got, err := o.read(t, context.Background())
	require.NoError(t, err)
	assertAll(t, events, got)
	assert.LessOrEqual(t, o.asked, 60, "a reasonable number of requests")
}

// An imported event a reading of several pages did not list is looked for at
// its time before it is taken as deleted, as often as a refresh has time for.
// Asked for by id, Outlook may answer with one in Deleted Items, or moved to
// another calendar: it stayed on HyPlug's calendar, busy, until it was over.
func TestAnEventNotListedIsLookedForAtItsTime(t *testing.T) {
	day := 24 * time.Hour
	inCalendar := []pagedEvent{
		{id: "still-there", start: periodStart, end: periodStart.Add(time.Hour)},
		{id: "no-minutes", start: periodStart.Add(9 * day), end: periodStart.Add(9 * day)},
		{id: "weeks-long", start: periodStart.Add(20 * day), end: periodStart.Add(60 * day)},
		{id: "beside", start: periodStart.Add(2 * day), end: periodStart.Add(2*day + time.Hour)},
	}
	o := newPagedOutlook(t, inCalendar, 10)
	byID, status, views := []string{}, http.StatusNotFound, http.StatusOK
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch _, id, one := strings.Cut(r.URL.Path, "/events/"); {
		case one && id == "ours":
			byID = append(byID, id)
			w.WriteHeader(status)
		case one: // in Deleted Items: its id finds it, as it was
			byID = append(byID, id)
			_ = json.NewEncoder(w).Encode(pagedValues([]pagedEvent{{id: id, start: periodStart.Add(2 * day), end: periodStart.Add(2*day + time.Hour)}})[0])
		case views != http.StatusOK:
			w.WriteHeader(views)
		default:
			o.serve(w, r)
		}
	}))
	defer server.Close()
	m := New(nil)
	m.ConnectOutlookWith(Deps{}, Config{HTTP: server.Client(), Provider: Provider{AuthorizeURL: server.URL, TokenURL: server.URL, GraphURL: server.URL}})
	row := func(source, id string, start, end time.Time) store.CalendarEvent {
		return store.CalendarEvent{ID: "row-" + id, Source: source, RemoteID: &id, StartsAt: start, EndsAt: end}
	}
	lookUp := func(pages int, had ...store.CalendarEvent) (ids []string, missing map[string]bool, err error) {
		o.asked, o.periods, byID = 0, nil, nil
		events, missing, err := m.service.lookUpUnlisted(context.Background(), store.CalendarConnection{CalendarID: "AAMk="}, "private-access", had, []graphEvent{{ID: "listed"}}, pages)
		for _, e := range events {
			ids = append(ids, e.ID)
		}
		return ids, missing, err
	}
	had := []store.CalendarEvent{row("outlook", "listed", periodStart, periodStart.Add(time.Hour)), row("outlook", "deleted", periodStart.Add(2*day), periodStart.Add(2*day+time.Hour))}
	for _, e := range inCalendar[:3] {
		had = append(had, row("outlook", e.id, e.start, e.start.Add(max(e.end.Sub(e.start), moment))))
	}
	ours := row("local", "ours", periodStart, periodStart.Add(time.Hour))

	ids, missing, err := lookUp(1, append(had, ours)...)
	require.NoError(t, err)
	assert.Equal(t, []string{"listed"}, ids)
	assert.Equal(t, map[string]bool{"row-ours": true}, missing)
	assert.Zero(t, o.asked, "one page passes nothing over")
	assert.Equal(t, []string{"ours"}, byID, "only HyPlug's own is asked for")

	ids, missing, err = lookUp(2, append(had, ours)...)
	require.NoError(t, err)
	assert.Equal(t, []string{"listed", "still-there", "no-minutes", "weeks-long"}, ids)
	assert.Equal(t, map[string]bool{"row-ours": true}, missing)
	assert.Equal(t, []string{"ours"}, byID)
	assert.Equal(t, 4, o.asked, "one request each")
	for _, p := range o.periods {
		assert.LessOrEqual(t, p[1].Sub(p[0]), day+2*time.Minute)
	}

	status = http.StatusBadRequest
	_, _, err = lookUp(2, ours)
	require.Error(t, err, "only not found says that HyPlug's own is gone")
	views = http.StatusServiceUnavailable
	_, _, err = lookUp(2, had...)
	require.Error(t, err, "no answer is not a deleted event")

	views, had = http.StatusOK, nil
	for i := range maxLookUps + 20 {
		had = append(had, row("outlook", strconv.Itoa(i), periodStart, periodStart.Add(time.Hour)))
	}
	_, _, err = lookUp(2, had...)
	require.NoError(t, err)
	assert.Equal(t, maxLookUps, o.asked)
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
		}, 12, incompleteCalendar},
		"an event again on every second page": {func(o *pagedOutlook, w http.ResponseWriter, from, to time.Time, skip int) {
			_ = json.NewEncoder(w).Encode(map[string]any{"value": pagedValues([]pagedEvent{{id: "a", start: from, end: from.Add(time.Hour)}}), "@odata.nextLink": o.next(from, to, skip+1)})
		}, 24, incompleteCalendar},
		"always round in circles": {func(o *pagedOutlook, w http.ResponseWriter, from, to time.Time, skip int) {
			_ = json.NewEncoder(w).Encode(map[string]any{"value": []any{}, "@odata.nextLink": o.next(from, to, skip+1)})
		}, 70, incompleteCalendar},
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
