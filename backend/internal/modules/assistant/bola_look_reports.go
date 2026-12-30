package assistant

// Looking up how the agency is doing (1.301.0): each recruiter's work and
// fees, the funnel, the forecast and the pipeline, as the reports show them
// to the recruiter.

import (
	"context"
	"fmt"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
)

// monthStart is the first day of that day's month.
func monthStart(day time.Time) time.Time { return day.AddDate(0, 0, 1-day.Day()) }

func amounts(of []api.MoneyTotal) string {
	out := make([]string, len(of))
	for i, m := range of {
		out[i] = money(m.Currency, m.Amount)
	}
	return strings.Join(out, " and ")
}

// lookUpPerformance is what each colleague did in some days and the fees of
// their placements; without days, this month, and up to a day, that one's.
func lookUpPerformance(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	last, err := ask.day("to", l.today(), l.zone)
	if err != nil {
		return "", err
	}
	from, to, err := l.days(ask, monthStart(last), last)
	if err != nil {
		return "", err
	}
	if first := to.AddDate(-1, 0, 1); from.Before(first) { // at most a year of it is counted
		from = first
	}
	q := url.Values{"from": {from.Format("2006-01-02")}, "to": {to.Format("2006-01-02")}}
	var work api.ActivityReport
	if err := l.get(ctx, api.PermissionReportsRead, "/v1/reports/activity", q, &work); err != nil {
		return "", err
	}
	var sums api.Report
	if err := l.get(ctx, api.PermissionReportsRead, "/v1/reports/summary", q, &sums); err != nil {
		return "", err
	}
	if !sums.FeesHidden {
		l.needs[api.PermissionPlacementsFeesRead] = true
	}
	rows := work.Rows
	if who := ask.args["owner"]; who != "" || ask.is("mine") {
		id, _, err := l.colleague(ctx, orWords(who, "me"))
		if err != nil {
			return "", err
		}
		rows = keepIf(slices.Clone(rows), func(r api.ActivityRow) bool { return r.UserId == id })
	}
	fees := map[string]string{}
	for _, r := range sums.Recruiters {
		fees[given(r.RecruiterId)] = facts("Fees", amounts(r.Fees), "Fell through", strings.TrimPrefix(strconv.Itoa(r.FellThrough), "0"))
	}
	var b strings.Builder
	fmt.Fprintf(&b, "What each did, %s", l.between(from, to))
	if !work.Team {
		b.WriteString(" (the recruiter's own work: their role does not show others')")
	}
	b.WriteString(":")
	for _, r := range rows[:min(len(rows), 2*rowsShown)] {
		b.WriteString("\n- " + r.UserName + ": " + activityWords(r.Done))
		if t, err := r.Target.Get(); err == nil {
			b.WriteString("; target: " + orWords(strings.Join(goalWords(t), ", "), "none set"))
		}
		if f := fees[r.UserId]; f != "" {
			b.WriteString("; " + f)
		}
	}
	if len(rows) == 0 {
		b.WriteString(" nothing.")
	}
	b.WriteString(moreWords(2*rowsShown, len(rows)))
	if sums.FeesHidden {
		b.WriteString("\nFees are not shown to the recruiter's role.")
	}
	return b.String(), nil
}

func activityWords(d api.ActivityCounts) string {
	var out []string
	for _, c := range []struct {
		n    int
		what string
	}{
		{d.Calls, "calls with candidates"}, {d.ClientCalls, "calls with clients"}, {d.ClientMeetings, "client meetings"}, {d.InternalInterviews, "internal interviews"},
		{d.CvsSent, "CVs sent"}, {d.Interviews, "interviews arranged"}, {d.Placements, "placements"},
	} {
		if c.n > 0 {
			out = append(out, strconv.Itoa(c.n)+" "+c.what)
		}
	}
	return orWords(strings.Join(out, ", "), "nothing recorded")
}

// goalWords are the counts a colleague is asked to reach, those that are set.
func goalWords(t api.ActivityGoal) []string {
	var out []string
	add := func(n *int, what string) {
		if n != nil {
			out = append(out, strconv.Itoa(*n)+" "+what)
		}
	}
	add(apiconv.ValueOrNil(t.Calls), "calls with candidates")
	add(apiconv.ValueOrNil(t.ClientCalls), "calls with clients")
	add(apiconv.ValueOrNil(t.ClientMeetings), "client meetings")
	add(apiconv.ValueOrNil(t.InternalInterviews), "internal interviews")
	add(apiconv.ValueOrNil(t.CvsSent), "CVs sent")
	add(apiconv.ValueOrNil(t.Interviews), "interviews")
	add(apiconv.ValueOrNil(t.Placements), "placements")
	return out
}

// lookUpReport is the agency's funnel, where candidates come from and how
// long jobs take to fill; without days, the last 90.
func lookUpReport(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	from, to, err := l.days(ask, l.today().AddDate(0, 0, -90), l.today())
	if err != nil {
		return "", err
	}
	var r api.Report
	if err := l.get(ctx, api.PermissionReportsRead, "/v1/reports/summary", url.Values{"from": {from.Format("2006-01-02")}, "to": {to.Format("2006-01-02")}}, &r); err != nil {
		return "", err
	}
	if !r.FeesHidden {
		l.needs[api.PermissionPlacementsFeesRead] = true
	}
	var b strings.Builder
	fmt.Fprintf(&b, "The agency's report, %s.\nHow far applications got:", l.between(from, to))
	for _, s := range r.Funnel {
		fmt.Fprintf(&b, "\n- %s: %d", l.line(s.Label, 80), s.Reached)
		if p, err := s.PercentOfPrevious.Get(); err == nil {
			fmt.Fprintf(&b, " (%d%% of the stage before)", p)
		}
	}
	b.WriteString("\nWhere candidates came from:")
	for _, s := range r.Sources[:min(len(r.Sources), 15)] {
		fmt.Fprintf(&b, "\n- %s: %d applications, %d interviewed, %d placed", orWords(plain(s.Source), "not said"), s.Applications, s.Interviewed, s.Placed)
	}
	b.WriteString("\nPlacements by recruiter:")
	for _, p := range r.Recruiters[:min(len(r.Recruiters), 2*rowsShown)] {
		b.WriteString("\n- " + orWords(given(p.RecruiterName), "nobody") + ": " + facts("", strconv.Itoa(p.Placements), "Fees", amounts(p.Fees), "Fell through", strings.TrimPrefix(strconv.Itoa(p.FellThrough), "0")))
	}
	if d, err := r.TimeToFill.MedianDaysToFill.Get(); err == nil {
		fmt.Fprintf(&b, "\nHalf the jobs were filled within %v days.", d)
	}
	if r.FeesHidden {
		b.WriteString("\nFees are not shown to the recruiter's role.")
	}
	return b.String(), nil
}

// lookUpForecast are the fees expected from what is in the pipeline.
func lookUpForecast(ctx context.Context, l *looker, _ lookUpAsk) (string, error) {
	var f api.Forecast
	if err := l.get(ctx, api.PermissionReportsForecastRead, "/v1/reports/forecast", nil, &f); err != nil {
		return "", err
	}
	totals := func(of []api.ForecastTotal) string {
		out := make([]string, len(of))
		for i, t := range of {
			out[i] = money(t.Currency, t.Expected) + " expected (" + money(t.Currency, t.Full) + " if all are placed)"
		}
		return orWords(strings.Join(out, " and "), "nothing")
	}
	var b strings.Builder
	b.WriteString("Fees forecast, by month:")
	for _, m := range f.Months {
		b.WriteString("\n- " + m.Month + ": " + totals(m.Totals))
	}
	b.WriteString("\nBy recruiter:")
	for _, r := range f.Recruiters[:min(len(f.Recruiters), 2*rowsShown)] {
		b.WriteString("\n- " + orWords(given(r.RecruiterName), "nobody") + ": " + totals(r.Totals))
	}
	b.WriteString("\nThe largest:")
	for _, x := range f.Lines[:min(len(f.Lines), rowsShown)] {
		b.WriteString("\n- " + facts("", l.applicant(x.CandidateName), "For", l.job(x.JobTitle), "At", l.company(x.CompanyName), "", plain(x.Stage), "Expected", money(x.Currency, x.Expected)+" ("+strconv.Itoa(x.Percent)+"%)",
			"Full fee", money(x.Currency, given(x.Fee)), "Month", x.Month, "Recruiter", given(x.RecruiterName)))
	}
	if n := len(f.Gaps); n > 0 {
		fmt.Fprintf(&b, "\nNot counted, since no fee could be worked out: %d.", n)
	}
	return b.String() + onlyWords("largest", rowsShown, len(f.Lines)), nil
}

// applicant is a candidate a page names without saying which record: their
// label when just one of that name has one, else no name at all.
func (l *looker) applicant(name string) string {
	label := ""
	for _, id := range l.labels {
		if !isKind(id, ScreenContact) && l.names[id] == strings.TrimSpace(name) {
			if label != "" {
				return "a candidate"
			}
			label = l.labels.of(id)
		}
	}
	return orWords(label, "a candidate")
}

// lookUpPipeline is the pipeline as the dashboard shows it: how many are at
// each stage, by job, and who has not moved for long.
func lookUpPipeline(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	q := url.Values{}
	stuck, err := ask.number("stuck", 1, 365)
	if err != nil {
		return "", err
	}
	if stuck != nil {
		q.Set("stuckDays", strconv.Itoa(*stuck))
	}
	owner, err := l.owner(ctx, ask)
	if err != nil {
		return "", err
	}
	setIf(q, "owner", owner)
	var s api.PipelineSummary
	if err := l.get(ctx, api.PermissionPipelineRead, "/v1/pipeline/summary", q, &s); err != nil {
		return "", err
	}
	counts := func(c api.StageCounts) string {
		return orWords(stageCounts(map[string]int{"applied": c.Applied, "screening": c.Screening, "submitted": c.Submitted, "interview": c.Interview, "offer": c.Offer, "placed": c.Placed}), "nobody")
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Open jobs: %d (%d opened in the last 7 days).\nCandidates by stage: %s.\nIn the last 7 days: %d added, %d moved (%d the 7 days before). Placed in the last 30 days: %d.",
		s.OpenJobs, s.OpenedLast7Days, counts(s.StageCounts), s.AddedLast7Days, s.MovedLast7Days, s.MovedPrev7Days, s.PlacedLast30Days)
	for _, j := range s.Jobs[:min(len(s.Jobs), rowsShown)] {
		b.WriteString("\n- " + l.job(j.Title) + " at " + l.company(j.CompanyName) + ": " + counts(j.StageCounts))
	}
	b.WriteString(moreWords(rowsShown, len(s.Jobs)))
	if len(s.Stuck) > 0 {
		b.WriteString("\nNot moved for long:")
	}
	for _, a := range s.Stuck[:min(len(s.Stuck), rowsShown)] {
		b.WriteString("\n- " + facts("", l.person(a.CandidateId, a.CandidateName), "For", l.job(a.JobTitle), "At", l.company(a.CompanyName), "", stageWord(string(a.Stage), stepOf(a)), "Since", l.day(a.StageChangedAt)))
	}
	return b.String(), nil
}
