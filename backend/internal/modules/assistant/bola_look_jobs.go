package assistant

// Looking up jobs (1.301.0): a client's or everyone's, one job in full with
// its budget for someone who may see it, and who is on it at which stage.

import (
	"context"
	"fmt"
	"net/url"
	"slices"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

const (
	jobText    = 3000 // characters of a job's description
	peopleOnIt = 60   // candidates of one job written out
)

// jobNamed is the one job a look-up names, by its title or the beginning of
// it, and its client when given; the open one among several of a name.
func (l *looker) jobNamed(ctx context.Context, ask lookUpAsk) (api.JobOrderSummary, error) {
	var none api.JobOrderSummary
	name := ask.args["job"]
	if name == "" {
		return none, inWords("Say which job: job: its title (and company: the client, when there are several).")
	}
	if isKind(name, ScreenJob) {
		var j api.JobOrder
		err := l.get(ctx, api.PermissionJobsRead, "/v1/jobs/"+url.PathEscape(name), nil, &j)
		return api.JobOrderSummary{Id: j.Id, Title: j.Title, CompanyId: j.CompanyId, CompanyName: j.CompanyName, Status: j.Status}, err
	}
	q := url.Values{"q": {name}}
	if ask.args["company"] != "" {
		id, _, err := l.companyNamed(ctx, ask.args["company"])
		if err != nil {
			return none, err
		}
		q.Set("companyId", id)
	}
	found, _, err := l.jobsWhere(ctx, q)
	if err != nil {
		return none, err
	}
	narrow := func(to func(api.JobOrderSummary) bool) {
		if some := slices.DeleteFunc(slices.Clone(found), func(j api.JobOrderSummary) bool { return !to(j) }); len(some) > 0 {
			found = some
		}
	}
	if len(found) > 1 {
		narrow(func(j api.JobOrderSummary) bool { return strings.EqualFold(strings.TrimSpace(j.Title), name) })
		narrow(func(j api.JobOrderSummary) bool { return j.Status == api.JobStatusOpen })
	}
	switch len(found) {
	case 0:
		return none, inWords(fmt.Sprintf("No job called %q is in HyPlug, or none the recruiter may see.", name))
	case 1:
		return found[0], nil
	}
	says := make([]string, 0, maxListed)
	for _, j := range found[:min(len(found), maxListed)] {
		says = append(says, l.job(j.Title)+" at "+l.company(j.CompanyName)+" ("+plain(j.Status)+")")
	}
	return none, inWords(fmt.Sprintf("%d jobs match %q: %s. Look up the one the recruiter means by title and company, or ask which.", len(found), name, strings.Join(says, "; ")))
}

// lookUpJobs are the jobs of a client, a colleague or everyone, by status.
func lookUpJobs(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	q := url.Values{}
	status, err := ask.oneOf("status", "open", "on_hold", "filled", "closed")
	if err != nil {
		return "", err
	}
	if status != "" {
		q.Set("status", status)
	}
	of := "in HyPlug"
	if ask.args["company"] != "" {
		id, name, err := l.companyNamed(ctx, ask.args["company"])
		if err != nil {
			return "", err
		}
		q.Set("companyId", id)
		of = "at " + name
	}
	setIf(q, "q", strings.TrimSpace(ask.args["job"]+" "+ask.args["place"]))
	jobs, more, err := l.jobsWhere(ctx, q)
	if err != nil {
		return "", err
	}
	if who := ask.args["owner"]; who != "" || ask.is("mine") {
		id, called, err := l.colleague(ctx, orWords(who, "me"))
		if err != nil {
			return "", err
		}
		jobs = slices.DeleteFunc(jobs, func(j api.JobOrderSummary) bool { return given(j.OwnerId) != id })
		of += " owned by " + called
	}
	if len(jobs) == 0 {
		return "No such jobs " + of + map[bool]string{true: ", by their title, place and client's name"}[q.Has("q")] + ".", nil
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Jobs %s: %s (%s).", of, howMany(len(jobs), more), jobStatuses(jobs))
	for _, j := range jobs[:min(len(jobs), rowsShown)] {
		at := ""
		if q.Get("companyId") == "" {
			at = l.company(j.CompanyName)
		}
		b.WriteString("\n- " + l.job(j.Title) + ": " + facts("At", at, "", plain(j.Status), "Openings", fmt.Sprint(j.Openings), "Where", l.line(given(j.Location), 120),
			"Owner", given(j.OwnerName), "Opened", l.day(j.CreatedAt)))
	}
	return b.String() + moreWords(rowsShown, len(jobs)), nil
}

// lookUpJob is one job in full, with its candidates by stage.
func lookUpJob(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	named, err := l.jobNamed(ctx, ask)
	if err != nil {
		return "", err
	}
	var j api.JobOrder
	if err := l.get(ctx, api.PermissionJobsRead, "/v1/jobs/"+named.Id, nil, &j); err != nil {
		return "", err
	}
	budget := "not shown to the recruiter's role"
	if l.p.Can(api.PermissionJobsSalaryRead) {
		l.needs[api.PermissionJobsSalaryRead] = true
		budget = "not saved"
		if s, err := j.Salary.Get(); err == nil {
			if r, err := s.Range.Get(); err == nil {
				var most *string
				if v, err := r.Max.Get(); err == nil {
					most = &v
				}
				budget = pay(r.Currency, r.Min, most, r.Period)
			}
		}
	}
	if err := l.meet(ctx, j.Title, clipRunes(given(j.Description), jobText)); err != nil {
		return "", err
	}
	contact := ""
	if id := given(j.ContactId); id != "" && l.p.Can(api.PermissionContactsRead) {
		contact = l.person(id, given(j.ContactName))
	}
	var b strings.Builder
	b.WriteString(l.job(j.Title) + " at " + l.company(j.CompanyName) + ": " + facts("", plain(j.Status), "Openings", fmt.Sprint(j.Openings), "Where", strings.Trim(l.line(given(j.Location), 120)+", "+given(j.Country), ", "),
		"Type", plain(given(j.WorkType)), "Work", plain(given(j.WorkArrangement)), "Salary budget", budget, "Client's contact", contact, "Owner", orWords(given(j.OwnerName), "nobody"),
		"Taken in", j.IntakeDate.Format("2 Jan 2006"), "Last changed", l.day(j.UpdatedAt)))
	on, err := l.peopleOnJob(ctx, j.Id)
	if err != nil {
		return "", err
	}
	brief, err := l.jobBrief(ctx, j.Id) // once its candidates have labels: a call names them by their first names alone
	if err != nil {
		return "", err
	}
	b.WriteString(brief + on)
	more, err := l.adsAndRetainer(ctx, j.Id)
	if err != nil {
		return "", err
	}
	b.WriteString(more)
	files, err := l.jobFiles(ctx, j.Id)
	if err != nil {
		return "", err
	}
	b.WriteString(files)
	if d := given(j.Description); d != "" {
		b.WriteString("\nDescription: " + l.said(d, jobText))
	}
	return b.String(), nil
}

func (l *looker) peopleOnJob(ctx context.Context, id string) (string, error) {
	if !l.p.Can(api.PermissionPipelineRead) {
		return "\nIts candidates: not shown to the recruiter's role.", nil
	}
	var on api.ApplicationList
	if err := l.get(ctx, api.PermissionPipelineRead, "/v1/jobs/"+id+"/applications", url.Values{"limit": {"1000"}}, &on); err != nil {
		return "", err
	}
	if len(on.Items) == 0 {
		return "\nNo candidates on it.", nil
	}
	n := map[string]int{}
	for _, a := range on.Items {
		n[string(a.Stage)]++
	}
	var stages []string
	for _, s := range []string{"placed", "offer", "interview", "submitted", "screening", "applied", "rejected", "withdrawn"} {
		if n[s] > 0 {
			stages = append(stages, fmt.Sprintf("%s %d", stageWords[s], n[s]))
		}
	}
	apps := slices.Clone(on.Items)
	slices.SortStableFunc(apps, func(a, b api.Application) int { return stageRank(string(b.Stage)) - stageRank(string(a.Stage)) })
	out := fmt.Sprintf("\nCandidates on it: %d (%s)", len(apps), strings.Join(stages, ", "))
	for _, a := range apps[:min(len(apps), peopleOnIt)] {
		out += "\n- " + l.person(a.CandidateId, a.CandidateName) + ": " + facts("", stageWord(string(a.Stage), stepOf(a)), "Since", l.day(a.StageChangedAt), "", l.line(given(a.CandidateTitle), 100),
			"Why closed", plain(given(a.Reason)))
	}
	return out + onlyWords("furthest", peopleOnIt, len(apps)), nil
}

func (l *looker) adsAndRetainer(ctx context.Context, id string) (string, error) {
	var ads api.JobAdList
	if err := l.get(ctx, api.PermissionJobsRead, "/v1/jobs/"+id+"/ads", nil, &ads); err != nil {
		return "", err
	}
	out := ""
	for _, a := range ads.Items {
		since := ""
		if t, err := a.PublishedAt.Get(); err == nil {
			since = l.day(t)
		}
		out += "\nJob ad: " + facts("", l.line(a.Title, 120), "", plain(a.Status), "Published", since)
	}
	if !l.p.Can(api.PermissionPlacementsFeesRead) {
		return out, nil
	}
	var r api.JobRetainer
	if err := l.get(ctx, api.PermissionPlacementsFeesRead, "/v1/jobs/"+id+"/retainer", nil, &r); err != nil {
		return "", err
	}
	if len(r.Stages) == 0 {
		return out, nil
	}
	cur := r.Currency.GetOrEmpty()
	out += "\nRetainer: " + money(cur, r.Total) + " in all"
	for _, s := range r.Stages {
		due := ""
		if d, err := s.DueOn.Get(); err == nil {
			due = d.Format("2 Jan 2006")
		}
		out += "; " + facts("", l.line(s.Label, 80)+" "+money(cur, s.Amount), "due", due, "", plain(s.InvoiceStatus))
	}
	return out, nil
}
