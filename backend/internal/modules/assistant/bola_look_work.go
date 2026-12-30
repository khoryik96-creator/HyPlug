package assistant

// Looking up the work around candidates and clients (1.301.0): interviews,
// the calendar, leads, claims, tasks and folders, each as its own page shows
// it to the recruiter. Offers and placements: bola_look_placed.go.

import (
	"context"
	"fmt"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// What the API's lists end at: one that long may not be all there is.
const (
	interviewsAtOnce = 200
	offersAtOnce     = 500
	tasksAtOnce      = 200
	notesAtOnce      = 500
	emailsAtOnce     = 200
)

// days are the from and to of a look-up, as given or as usual for it. With
// only one of them given, and outside the usual days, it is as many days from
// it, or up to it. The day "to" is meant to its end.
func (l *looker) days(ask lookUpAsk, from, to time.Time) (time.Time, time.Time, error) {
	a, err := ask.day("from", from, l.zone)
	if err != nil {
		return a, a, err
	}
	b, err := ask.day("to", to, l.zone)
	if err != nil || !b.Before(a) {
		return a, b, err
	}
	usual := int(to.Sub(from).Hours()+12) / 24 // a day is an hour longer or shorter where the clocks change
	switch {
	case ask.args["to"] == "":
		return a, a.AddDate(0, 0, usual), nil
	case ask.args["from"] == "":
		return b.AddDate(0, 0, -usual), b, nil
	}
	return a, b, inWords("The day after \"to\" is before the one after \"from\".")
}

func (l *looker) between(from, to time.Time) string { return l.day(from) + " to " + l.day(to) }

// lookUpInterviews are the interviews of some days: the coming two weeks
// when none are said.
func lookUpInterviews(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	from, to, err := l.days(ask, l.today(), l.today().AddDate(0, 0, 14))
	if err != nil {
		return "", err
	}
	q := url.Values{"from": {from.Format(time.RFC3339)}, "to": {to.AddDate(0, 0, 1).Format(time.RFC3339)}}
	if ask.is("mine") {
		q.Set("mine", "true")
	}
	var found api.InterviewList
	if err := l.get(ctx, api.PermissionInterviewsRead, "/v1/interviews", q, &found); err != nil {
		return "", err
	}
	shown := found.Items[:min(len(found.Items), rowsShown)]
	var texts []string
	for _, i := range shown {
		l.person(i.CandidateId, i.CandidateName) // known before the feedback is written out: it calls them by their first name
		texts = append(texts, i.Title)
		for _, f := range i.Feedback {
			texts = append(texts, given(f.Comments))
		}
	}
	if err := l.meet(ctx, texts...); err != nil {
		return "", err
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Interviews from %s: %s.", l.between(from, to), howMany(len(found.Items), len(found.Items) >= interviewsAtOnce))
	for _, i := range shown {
		who := make([]string, len(i.Interviewers))
		for n, w := range i.Interviewers {
			who[n] = w.Name
		}
		var said []string
		for _, f := range i.Feedback {
			said = append(said, f.Name+" "+recommendationWords[string(f.Recommendation)]+": "+l.line(given(f.Comments), 400))
		}
		b.WriteString("\n- " + facts("", l.moment(i.StartsAt), "", l.person(i.CandidateId, i.CandidateName), "For", l.job(i.JobTitle), "", l.line(i.Title, 120), "", plain(i.Mode), "", interviewWords[string(i.Status)],
			"Minutes", strconv.Itoa(i.DurationMinutes), "Interviewers", strings.Join(who, ", "), "Feedback", strings.Join(said, " / ")))
	}
	return b.String() + moreWords(rowsShown, len(found.Items)), nil
}

// lookUpCalendar is the recruiter's own calendar for some days.
func lookUpCalendar(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	from, to, err := l.days(ask, l.today(), l.today().AddDate(0, 0, 6))
	if err != nil {
		return "", err
	}
	cut := ""
	if most := from.AddDate(0, 0, 31); to.After(most) {
		to, cut = most, " (a month at a time)"
	}
	var found api.CalendarEventList
	if err := l.get(ctx, api.PermissionCalendarsUse, "/v1/calendar/events", url.Values{"from": {from.Format(time.RFC3339)}, "to": {to.AddDate(0, 0, 1).Format(time.RFC3339)}}, &found); err != nil {
		return "", err
	}
	shown := found.Items[:min(len(found.Items), 2*rowsShown)]
	with, err := l.interviewees(ctx, from, to, shown)
	if err != nil {
		return "", err
	}
	var texts []string
	for _, e := range shown {
		texts = append(texts, e.Title, e.Location, e.Notes)
	}
	if err := l.meet(ctx, texts...); err != nil {
		return "", err
	}
	var b strings.Builder
	fmt.Fprintf(&b, "On the recruiter's calendar from %s%s: %d.", l.between(from, to), cut, len(found.Items))
	for _, e := range shown {
		when := l.moment(e.StartsAt) + " to " + e.EndsAt.In(l.zone).Format("3:04 PM")
		if e.AllDay {
			when = e.StartsAt.In(l.zone).Format("Mon 2 Jan 2006") + ", all day"
		}
		invited := ""
		if n := len(e.Attendees); n > 0 {
			invited = strconv.Itoa(n) + " invited"
		}
		b.WriteString("\n- " + facts("", when, "", l.line(e.Title, 160), "", with[given(e.SourceId)], "Where", l.line(e.Location, 120), "", invited, "Notes", l.line(e.Notes, 300)))
	}
	return b.String() + moreWords(2*rowsShown, len(found.Items)), nil
}

// interviewees says of whom and for which job the interviews on a calendar
// are, by their id: an event has only the interview's own title.
func (l *looker) interviewees(ctx context.Context, from, to time.Time, events []api.CalendarEvent) (map[string]string, error) {
	if !l.p.Can(api.PermissionInterviewsRead) || !slices.ContainsFunc(events, func(e api.CalendarEvent) bool {
		return e.Source == api.CalendarEventSourceInterview || e.Source == api.CalendarEventSourceInterviewInvitation
	}) {
		return map[string]string{}, nil
	}
	var found api.InterviewList
	if err := l.get(ctx, api.PermissionInterviewsRead, "/v1/interviews", url.Values{"from": {from.Format(time.RFC3339)}, "to": {to.AddDate(0, 0, 1).Format(time.RFC3339)}}, &found); err != nil {
		return nil, err
	}
	out := make(map[string]string, len(found.Items))
	for _, i := range found.Items {
		if slices.ContainsFunc(events, func(e api.CalendarEvent) bool { return given(e.SourceId) == i.Id }) {
			out[i.Id] = "interview of " + l.person(i.CandidateId, i.CandidateName) + " for " + l.job(i.JobTitle)
		}
	}
	return out, nil
}

// lookUpLeads are job leads: companies hiring elsewhere, by a search or status.
func lookUpLeads(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	status, err := ask.oneOf("status", "new", "to_contact", "contacted", "follow_up", "client", "ignored")
	if err != nil {
		return "", err
	}
	q := url.Values{"limit": {"100"}}
	if status != "" {
		q.Set("status", status)
	}
	setIf(q, "q", clipRunes(strings.TrimSpace(ask.args["search"]+" "+ask.args["place"]), 100))
	var found api.JobLeadList
	if err := l.get(ctx, api.PermissionLeadsRead, "/v1/job-leads", q, &found); err != nil {
		return "", err
	}
	shown := found.Items[:min(len(found.Items), rowsShown)]
	var texts []string
	for _, d := range shown {
		texts = append(texts, given(d.Notes))
	}
	if err := l.meet(ctx, texts...); err != nil {
		return "", err
	}
	n, more, err := l.inAll(ctx, len(found.Items), found.NextCursor.GetOrEmpty(), "/v1/job-leads", nil, l.pagesOf(api.PermissionLeadsRead, "/v1/job-leads", q))
	if err != nil {
		return "", err
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Leads: %s.", howMany(n, more))
	for _, d := range shown {
		b.WriteString("\n- " + facts("", l.job(d.Title), "At", l.company(d.CompanyName), "", plain(d.Status), "Where", l.line(given(d.Location), 120), "First seen", l.day(d.FirstSeenAt), "Notes", l.line(given(d.Notes), 300)))
	}
	return b.String() + moreWords(rowsShown, n), nil
}

// lookUpClaims are expense claims: the recruiter's own, or the team's for
// someone who approves them.
func lookUpClaims(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	status, err := ask.oneOf("status", "draft", "submitted", "approved", "rejected", "paid")
	if err != nil {
		return "", err
	}
	q, path, need, whose := url.Values{"limit": {"100"}}, "/v1/claims", api.PermissionClaimsCreate, "The recruiter's own claims"
	if l.p.Can(api.PermissionClaimsApprove) && !ask.is("mine") {
		path, need, whose = "/v1/claims/team", api.PermissionClaimsApprove, "The team's claims"
	}
	if status != "" {
		q.Set("status", status)
	}
	for _, key := range []string{"from", "to"} {
		d, err := ask.day(key, time.Time{}, l.zone)
		if err != nil {
			return "", err
		}
		if !d.IsZero() {
			q.Set(key, d.Format("2006-01-02"))
		}
	}
	var found api.ClaimPage
	if err := l.get(ctx, need, path, q, &found); err != nil {
		return "", err
	}
	totals := make([]string, len(found.Totals))
	for i, t := range found.Totals {
		totals[i] = money(t.Currency, t.Amount)
	}
	shown := found.Items[:min(len(found.Items), rowsShown)]
	var texts []string
	for _, c := range shown {
		texts = append(texts, given(c.Merchant), given(c.Purpose))
	}
	if err := l.meet(ctx, texts...); err != nil {
		return "", err
	}
	var b strings.Builder
	b.WriteString(whose + ": " + strconv.Itoa(found.Total))
	if len(totals) > 0 {
		b.WriteString(", in all " + strings.Join(totals, " and "))
	}
	b.WriteString(".")
	for _, c := range shown {
		on := ""
		if d, err := c.ReceiptDate.Get(); err == nil {
			on = d.Format("2 Jan 2006")
		}
		b.WriteString("\n- " + facts("", c.UserName, "", on, "", money(c.Currency, given(c.Amount)), "", l.line(given(c.Merchant), 120), "", l.line(given(c.ClaimType), 80), "For", l.line(given(c.Purpose), 200), "", plain(c.Status)))
	}
	return b.String() + moreWords(rowsShown, found.Total), nil
}

// lookUpTasks are the recruiter's own tasks still to do.
func lookUpTasks(ctx context.Context, l *looker, _ lookUpAsk) (string, error) {
	var found api.TaskList
	if err := l.get(ctx, api.PermissionAutomationsTasksRead, "/v1/tasks", nil, &found); err != nil {
		return "", err
	}
	shown := found.Items[:min(len(found.Items), 2*rowsShown)]
	titles := make([]string, len(shown))
	for i, t := range shown {
		titles[i] = t.Title
	}
	if err := l.meet(ctx, titles...); err != nil {
		return "", err
	}
	var b strings.Builder
	fmt.Fprintf(&b, "The recruiter's tasks: %s.", howMany(len(found.Items), len(found.Items) >= tasksAtOnce))
	for _, t := range shown {
		who, done := l.subject(t), ""
		if id := given(t.CandidateId); id != "" {
			who = l.person(id, given(t.CandidateName))
		}
		if at, err := t.DoneAt.Get(); err == nil {
			done = "done " + l.day(at)
		}
		b.WriteString("\n- " + facts("Due", t.DueOn.Format("2 Jan 2006"), "", l.line(t.Title, 200), "About", who, "Job", l.job(given(t.JobTitle)), "", done))
	}
	return b.String() + onlyWords("first", 2*rowsShown, len(found.Items)), nil
}

// subject is what a task made on a record's page is about.
func (l *looker) subject(t api.Task) string {
	id, name := given(t.SubjectId), given(t.SubjectName)
	switch {
	case id == "" || name == "":
		return ""
	case isKind(id, ScreenCompany):
		return l.company(name)
	case isKind(id, ScreenJob):
		return "the job " + l.job(name)
	case isKind(id, ScreenContact), isKind(id, "candidate"):
		return l.person(id, name)
	}
	return ""
}

// lookUpFolders are the folders the recruiter has or was given.
func lookUpFolders(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	kind, err := ask.oneOf("type", "candidate", "contact", "company", "lead")
	if err != nil {
		return "", err
	}
	kinds := []string{"candidate", "contact", "company", "lead"}
	if kind != "" {
		kinds = []string{kind}
	}
	var rows []string
	for _, k := range kinds {
		var found api.FolderList
		if err := l.get(ctx, api.PermissionFoldersUse, "/v1/folders", url.Values{"kind": {k}}, &found); err != nil {
			return "", err
		}
		names := make([]string, len(found.Items))
		for i, f := range found.Items {
			names[i] = f.Name
		}
		if err := l.meet(ctx, names...); err != nil {
			return "", err
		}
		for _, f := range found.Items {
			whose := "shared with the recruiter"
			if f.Mine {
				whose = "the recruiter's own"
			}
			rows = append(rows, fmt.Sprintf("- %s (%s folder, %s): %d in it", l.line(f.Name, 120), k, whose, f.ItemCount))
		}
	}
	return fmt.Sprintf("Folders: %d.\n", len(rows)) + strings.Join(rows[:min(len(rows), 2*rowsShown)], "\n") + onlyWords("first", 2*rowsShown, len(rows)), nil
}

// lookUpTeam are the colleagues in HyPlug, with their roles, and the teams.
func lookUpTeam(ctx context.Context, l *looker, _ lookUpAsk) (string, error) {
	var users api.UserList
	if err := l.door.Get(ctx, l.p, "/v1/users", nil, &users); err != nil {
		return "", err
	}
	var teams api.TeamGroupList
	if err := l.door.Get(ctx, l.p, "/v1/teams", nil, &teams); err != nil {
		return "", err
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Colleagues in HyPlug: %d.", len(users.Items))
	for _, u := range users.Items[:min(len(users.Items), 4*rowsShown)] {
		b.WriteString("\n- " + u.Name + ": " + plain(u.Role))
	}
	for _, t := range teams.Items {
		fmt.Fprintf(&b, "\nTeam %s: %d people", l.line(t.Name, 80), t.MemberCount)
	}
	return b.String(), nil
}
