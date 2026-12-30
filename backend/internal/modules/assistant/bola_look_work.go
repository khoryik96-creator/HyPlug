package assistant

// Looking up the work around candidates and clients (1.301.0): interviews,
// the calendar, offers, placements with their fees, leads, claims, tasks and
// folders, each as its own page shows it to the recruiter.

import (
	"context"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// days are the from and to of a look-up, as given or as usual for it. The
// day "to" is meant to its end.
func (l *looker) days(ask lookUpAsk, from, to time.Time) (time.Time, time.Time, error) {
	a, err := ask.day("from", from, l.zone)
	if err != nil {
		return a, a, err
	}
	b, err := ask.day("to", to, l.zone)
	if err == nil && b.Before(a) {
		err = inWords("The day after \"to\" is before the one after \"from\".")
	}
	return a, b, err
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
	var b strings.Builder
	fmt.Fprintf(&b, "Interviews from %s: %d.", l.between(from, to), len(found.Items))
	for _, i := range found.Items[:min(len(found.Items), rowsShown)] {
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
	var b strings.Builder
	fmt.Fprintf(&b, "On the recruiter's calendar from %s%s: %d.", l.between(from, to), cut, len(found.Items))
	for _, e := range found.Items[:min(len(found.Items), 2*rowsShown)] {
		when := l.moment(e.StartsAt) + " to " + e.EndsAt.In(l.zone).Format("3:04 PM")
		if e.AllDay {
			when = e.StartsAt.In(l.zone).Format("Mon 2 Jan 2006") + ", all day"
		}
		invited := ""
		if n := len(e.Attendees); n > 0 {
			invited = strconv.Itoa(n) + " invited"
		}
		b.WriteString("\n- " + facts("", when, "", l.line(e.Title, 160), "Where", l.line(e.Location, 120), "", invited, "Notes", l.line(e.Notes, 300)))
	}
	return b.String() + moreWords(2*rowsShown, len(found.Items)), nil
}

// lookUpOffers are the offers made, by status.
func lookUpOffers(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	status, err := ask.oneOf("status", "draft", "pending_approval", "approved", "sent", "accepted", "declined", "withdrawn")
	if err != nil {
		return "", err
	}
	q := url.Values{}
	if status != "" {
		q.Set("status", status)
	}
	if l.p.Can(api.PermissionOffersSalaryRead) {
		q.Set("includeSalary", "true")
		l.needs[api.PermissionOffersSalaryRead] = true
	}
	var found api.OfferList
	if err := l.get(ctx, api.PermissionOffersRead, "/v1/offers", q, &found); err != nil {
		return "", err
	}
	if id, name, err := l.onlyCompany(ctx, ask); err != nil {
		return "", err
	} else if id != "" {
		found.Items = keepIf(found.Items, func(o api.Offer) bool { return strings.EqualFold(l.line(o.CompanyName, 120), name) })
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Offers: %d.", len(found.Items))
	for _, o := range found.Items[:min(len(found.Items), rowsShown)] {
		amount, starts, ends := "", "", ""
		if s, err := o.Salary.Get(); err == nil {
			amount = salaryWords(s)
		}
		if d, err := o.StartDate.Get(); err == nil {
			starts = d.Format("2 Jan 2006")
		}
		if d, err := o.ExpiresOn.Get(); err == nil {
			ends = d.Format("2 Jan 2006")
		}
		b.WriteString("\n- " + facts("", l.person(o.CandidateId, o.CandidateName), "For", l.job(o.JobTitle), "At", l.company(o.CompanyName), "", plain(o.Status), "Pay", amount, "Starts", starts, "Open until", ends,
			"Made", l.day(o.CreatedAt), "Terms", l.line(given(o.Terms), 300)))
	}
	return b.String() + moreWords(rowsShown, len(found.Items)), nil
}

// onlyCompany is the company a list is narrowed to, "" when none is named.
func (l *looker) onlyCompany(ctx context.Context, ask lookUpAsk) (string, string, error) {
	if ask.args["company"] == "" {
		return "", "", nil
	}
	return l.companyNamed(ctx, ask.args["company"])
}

func keepIf[T any](in []T, keep func(T) bool) []T {
	out := in[:0]
	for _, v := range in {
		if keep(v) {
			out = append(out, v)
		}
	}
	return out
}

// lookUpPlacements are placements by the day they start, with their fees and
// pay for someone who may see them.
func lookUpPlacements(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	q := url.Values{}
	for key, words := range map[string][]string{"status": {"active", "fell_through", "cancelled", "backed_out"}, "invoice": {"not_invoiced", "invoiced", "paid"}} {
		v, err := ask.oneOf(key, words...)
		if err != nil {
			return "", err
		}
		if v != "" {
			q.Set(map[string]string{"status": "status", "invoice": "invoiceStatus"}[key], v)
		}
	}
	for key, as := range map[string]string{"from": "startFrom", "to": "startTo"} {
		d, err := ask.day(key, time.Time{}, l.zone)
		if err != nil {
			return "", err
		}
		if !d.IsZero() {
			q.Set(as, d.Format("2006-01-02"))
		}
	}
	fees := l.p.Can(api.PermissionPlacementsFeesRead)
	if fees {
		q.Set("includeSalary", "true")
		l.needs[api.PermissionPlacementsFeesRead] = true
	}
	var found api.PlacementList
	if err := l.get(ctx, api.PermissionPlacementsRead, "/v1/placements", q, &found); err != nil {
		return "", err
	}
	narrowed := false
	company, _, err := l.onlyCompany(ctx, ask)
	if err != nil {
		return "", err
	}
	if company != "" {
		narrowed = true
		found.Items = keepIf(found.Items, func(p api.Placement) bool { return p.CompanyId == company })
	}
	if who := ask.args["owner"]; who != "" || ask.is("mine") {
		id, _, err := l.colleague(ctx, orWords(who, "me"))
		if err != nil {
			return "", err
		}
		narrowed = true
		found.Items = keepIf(found.Items, func(p api.Placement) bool { return given(p.RecruiterId) == id })
	}
	total := found.Total
	if narrowed {
		total = len(found.Items)
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Placements: %d.", total)
	if fees && !narrowed && found.FeeTotals != nil {
		b.WriteString(" Fees: " + feeTotals(*found.FeeTotals) + ".")
	}
	if !fees {
		b.WriteString(" Their fees and pay are not shown to the recruiter's role.")
	}
	for _, p := range found.Items[:min(len(found.Items), rowsShown)] {
		b.WriteString("\n- " + l.placement(p))
	}
	return b.String() + moreWords(rowsShown, total), nil
}

func (l *looker) placement(p api.Placement) string {
	fee, paid, invoiced := "", "", ""
	if m, err := p.Money.Get(); err == nil {
		if v := given(m.FeeAmount); v != "" {
			fee = money(m.FeeCurrency.GetOrEmpty(), v)
			if share := given(m.FeePercent); share != "" {
				fee += " (" + money("", share) + "%)"
			}
		}
		if s, err := m.Salary.Get(); err == nil {
			paid = salaryWords(s)
		}
	}
	if d, err := p.InvoicedOn.Get(); err == nil {
		invoiced = d.Format("2 Jan 2006")
	}
	who := l.line(p.CandidateName, 120)
	if id := given(p.CandidateId); id != "" {
		who = l.person(id, p.CandidateName)
	} else if p.CandidateName != "" {
		who = "a candidate no longer in HyPlug"
	}
	return facts("", who, "As", l.job(p.JobTitle), "At", l.company(p.CompanyName), "", plain(p.JobType), "", plain(p.Status), "Starts", p.StartDate.Format("2 Jan 2006"), "Fee", fee, "Pay", paid,
		"Invoice", plain(p.InvoiceStatus), "Invoiced on", invoiced, "Guarantee ends", p.GuaranteeEndsOn.Format("2 Jan 2006"), "Replacement", strings.TrimPrefix(plain(p.Replacement), "none"), "Recruiter", given(p.RecruiterName))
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
	if s := orWords(ask.args["search"], ask.args["company"]); s != "" {
		q.Set("q", clipRunes(s, 100))
	}
	var found api.JobLeadList
	if err := l.get(ctx, api.PermissionLeadsRead, "/v1/job-leads", q, &found); err != nil {
		return "", err
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Leads: %s.", howMany(len(found.Items), found.NextCursor.GetOrEmpty() != ""))
	for _, d := range found.Items[:min(len(found.Items), rowsShown)] {
		b.WriteString("\n- " + facts("", l.job(d.Title), "At", l.company(d.CompanyName), "", plain(d.Status), "Where", l.line(given(d.Location), 120), "First seen", l.day(d.FirstSeenAt), "Notes", l.line(given(d.Notes), 300)))
	}
	return b.String() + moreWords(rowsShown, len(found.Items)), nil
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
	var b strings.Builder
	b.WriteString(whose + ": " + strconv.Itoa(found.Total))
	if len(totals) > 0 {
		b.WriteString(", in all " + strings.Join(totals, " and "))
	}
	b.WriteString(".")
	for _, c := range found.Items[:min(len(found.Items), rowsShown)] {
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
	var b strings.Builder
	fmt.Fprintf(&b, "The recruiter's tasks: %d.", len(found.Items))
	for _, t := range found.Items[:min(len(found.Items), 2*rowsShown)] {
		who, done := "", ""
		if id := given(t.CandidateId); id != "" {
			who = l.person(id, given(t.CandidateName))
		}
		if at, err := t.DoneAt.Get(); err == nil {
			done = "done " + l.day(at)
		}
		b.WriteString("\n- " + facts("Due", t.DueOn.Format("2 Jan 2006"), "", l.line(t.Title, 200), "About", who, "Job", l.job(given(t.JobTitle)), "", done))
	}
	return b.String() + moreWords(2*rowsShown, len(found.Items)), nil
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
		for _, f := range found.Items {
			whose := "shared with the recruiter"
			if f.Mine {
				whose = "the recruiter's own"
			}
			rows = append(rows, fmt.Sprintf("- %s (%s folder, %s): %d in it", l.line(f.Name, 120), k, whose, f.ItemCount))
		}
	}
	return fmt.Sprintf("Folders: %d.\n", len(rows)) + strings.Join(rows[:min(len(rows), 2*rowsShown)], "\n") + moreWords(2*rowsShown, len(rows)), nil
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
