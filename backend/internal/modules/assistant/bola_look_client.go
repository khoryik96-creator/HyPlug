package assistant

// Looking up clients (1.301.0): what HyPlug holds of a company, its terms of
// business and what was billed, its benefits, and the people there.

import (
	"context"
	"fmt"
	"net/url"
	"strconv"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

const (
	pageSize  = "100"
	pagesRead = 10 // pages of a list counted through
	aboutText = 1500
)

// jobsWhere are the jobs a filter finds, up to pagesRead pages.
func (l *looker) jobsWhere(ctx context.Context, q url.Values) (all []api.JobOrderSummary, more bool, err error) {
	q.Set("limit", pageSize)
	for range pagesRead {
		var page api.JobOrderPage
		if err := l.get(ctx, api.PermissionJobsRead, "/v1/jobs", q, &page); err != nil {
			return nil, false, err
		}
		all = append(all, page.Items...)
		next := page.NextCursor.GetOrEmpty()
		if next == "" {
			return all, false, nil
		}
		q.Set("cursor", next)
	}
	return all, true, nil
}

// howMany is "12", or "more than 1,000" of a list not read to its end.
func howMany(n int, more bool) string {
	if more {
		return "more than " + money("", strconv.Itoa(n))
	}
	return money("", strconv.Itoa(n))
}

// statusCounts is "10 open, 2 on hold", in the order given.
func statusCounts[T ~string](of []T, order ...T) string {
	n := map[T]int{}
	for _, s := range of {
		n[s]++
	}
	var out []string
	for _, s := range order {
		if n[s] > 0 {
			out = append(out, fmt.Sprintf("%d %s", n[s], plain(s)))
		}
	}
	return strings.Join(out, ", ")
}

func jobStatuses(of []api.JobOrderSummary) string {
	all := make([]api.JobStatus, len(of))
	for i, j := range of {
		all[i] = j.Status
	}
	return statusCounts(all, api.JobStatusOpen, api.JobStatusOnHold, api.JobStatusFilled, api.JobStatusClosed)
}

// lookUpClient is what HyPlug holds of one company, with how many contacts
// and jobs it has.
func lookUpClient(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	id, _, err := l.companyNamed(ctx, ask.args["company"])
	if err != nil {
		return "", err
	}
	var c api.Company
	if err := l.get(ctx, api.PermissionCompaniesRead, "/v1/companies/"+id, nil, &c); err != nil {
		return "", err
	}
	if err := l.meet(ctx, given(c.Address), given(c.About)); err != nil {
		return "", err
	}
	name := l.company(c.Name)
	var b strings.Builder
	fmt.Fprintf(&b, "%s: %s", name, facts("", plain(c.Type), "Industry", l.line(given(c.Industry), 200), "Category", plain(given(c.Category)), "Size", plain(given(c.Size)),
		"Where", strings.Trim(l.line(given(c.City), 80)+", "+given(c.Country), ", "), "Address", l.line(given(c.Address), 300), "Company phone", given(c.Phone),
		"Website", given(c.Website), "Registration number", given(c.RegistrationNumber), "Owner", orWords(given(c.OwnerName), "nobody"),
		"In HyPlug since", l.day(c.CreatedAt), "Last changed", l.day(c.UpdatedAt)))
	if about := given(c.About); about != "" {
		b.WriteString("\nAbout them: " + l.said(about, aboutText))
	}
	if l.p.Can(api.PermissionContactsRead) {
		contacts, more, err := l.contactsOf(ctx, id)
		if err != nil {
			return "", err
		}
		fmt.Fprintf(&b, "\nContacts in HyPlug: %s", howMany(len(contacts), more))
		if s := contactStatuses(contacts); s != "" {
			b.WriteString(" (" + s + ")")
		}
	}
	if l.p.Can(api.PermissionJobsRead) {
		jobs, more, err := l.jobsWhere(ctx, url.Values{"companyId": {id}})
		if err != nil {
			return "", err
		}
		fmt.Fprintf(&b, "\nJobs in HyPlug: %s", howMany(len(jobs), more))
		if s := jobStatuses(jobs); s != "" {
			b.WriteString(" (" + s + ")")
		}
		var open []string
		for _, j := range jobs {
			if j.Status == api.JobStatusOpen && len(open) < rowsShown {
				open = append(open, l.job(j.Title))
			}
		}
		if len(open) > 0 {
			b.WriteString("\nOpen jobs: " + strings.Join(open, "; "))
		}
	}
	saved, err := l.savedOf(ctx, id)
	if err != nil {
		return "", err
	}
	return b.String() + "\nSaved of them: " + saved, nil
}

// savedOf says what is saved of a company beside its details.
func (l *looker) savedOf(ctx context.Context, id string) (string, error) {
	var (
		terms    api.CompanyTerms
		benefits api.CompanyBenefits
		files    api.CompanyDocumentList
	)
	for path, into := range map[string]any{"/terms": &terms, "/benefits": &benefits, "/documents": &files} {
		if err := l.get(ctx, api.PermissionCompaniesRead, "/v1/companies/"+id+path, nil, into); err != nil {
			return "", err
		}
	}
	var out []string
	if len(terms.Tiers) > 0 || given(terms.Notes) != "" {
		out = append(out, "terms of business")
	}
	if len(benefits.Benefits) > 0 || len(benefits.PreOffer) > 0 {
		out = append(out, "benefits")
	}
	if n := len(files.Items); n > 0 {
		out = append(out, fmt.Sprintf("%d documents", n))
	}
	if len(out) == 0 {
		return "no terms of business, benefits or documents", nil
	}
	return joinAnd(out), nil
}

// lookUpTerms are a client's terms of business, and what was billed to them
// for someone who may see fees.
func lookUpTerms(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	id, name, err := l.companyNamed(ctx, ask.args["company"])
	if err != nil {
		return "", err
	}
	var t api.CompanyTerms
	if err := l.get(ctx, api.PermissionCompaniesRead, "/v1/companies/"+id+"/terms", nil, &t); err != nil {
		return "", err
	}
	texts := []string{given(t.Notes)}
	for _, r := range t.Tiers {
		texts = append(texts, given(r.Remarks))
	}
	if err := l.meet(ctx, texts...); err != nil {
		return "", err
	}
	var b strings.Builder
	switch {
	case len(t.Tiers) == 0 && given(t.Notes) == "":
		fmt.Fprintf(&b, "No terms of business are saved for %s.", name)
	default:
		fmt.Fprintf(&b, "Terms of business with %s", name)
		if on, err := t.SignedOn.Get(); err == nil {
			b.WriteString(", signed on " + on.Format("2 Jan 2006"))
		}
		b.WriteString(" (the fee is a share of the yearly salary):")
	}
	for _, r := range t.Tiers {
		salary := "any salary"
		from, below := given(r.SalaryFrom), given(r.SalaryBelow)
		switch {
		case from != "" && below != "":
			salary = fmt.Sprintf("yearly salary from %s to below %s", money(t.SalaryCurrency, from), money(t.SalaryCurrency, below))
		case from != "":
			salary = "yearly salary from " + money(t.SalaryCurrency, from)
		case below != "":
			salary = "yearly salary below " + money(t.SalaryCurrency, below)
		}
		fee, pays, guarantee := "not saved", "", ""
		if v := given(r.FeePercent); v != "" {
			fee = strings.TrimSuffix(money("", v), ".") + "%"
		}
		if n, err := r.PaymentTermsDays.Get(); err == nil {
			pays = fmt.Sprintf("%d days after the invoice", n)
		}
		if n, err := r.GuaranteeDays.Get(); err == nil {
			guarantee = fmt.Sprintf("%d days", n)
		}
		b.WriteString("\n- " + facts("For", salary, "Fee", fee, "Guarantee", guarantee, "Payment", pays, "Remarks", l.line(given(r.Remarks), 600)))
	}
	if n := given(t.Notes); n != "" {
		b.WriteString("\nNotes on the terms: " + l.said(n, 2500))
	}
	if !l.p.Can(api.PermissionPlacementsFeesRead) {
		return b.String(), nil
	}
	var billed api.CompanyBilling
	if err := l.get(ctx, api.PermissionPlacementsFeesRead, "/v1/companies/"+id+"/billing", nil, &billed); err != nil {
		return "", err
	}
	b.WriteString("\nPlacement fees with them this year (" + strconv.Itoa(billed.Year) + "): " + feeTotals(billed.ThisYear))
	b.WriteString("\nPlacement fees with them in all: " + feeTotals(billed.AllTime))
	return b.String(), nil
}

func feeTotals(of []api.FeeTotal) string {
	if len(of) == 0 {
		return "none"
	}
	out := make([]string, len(of))
	for i, f := range of {
		out[i] = fmt.Sprintf("%s (%s paid, %s invoiced and not paid, %s not invoiced)", money(f.Currency, f.Total), money(f.Currency, f.Paid), money(f.Currency, f.Invoiced), money(f.Currency, f.NotInvoiced))
	}
	return strings.Join(out, "; ")
}

// lookUpBenefits are a client's benefits and what they ask before an offer.
func lookUpBenefits(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	id, name, err := l.companyNamed(ctx, ask.args["company"])
	if err != nil {
		return "", err
	}
	var s api.CompanyBenefits
	if err := l.get(ctx, api.PermissionCompaniesRead, "/v1/companies/"+id+"/benefits", nil, &s); err != nil {
		return "", err
	}
	if len(s.Benefits) == 0 && len(s.PreOffer) == 0 {
		return "No benefits are saved for " + name + ".", nil
	}
	var texts []string
	for _, r := range s.Benefits {
		texts = append(texts, r.Label, given(r.Value), given(r.Remarks))
		if r.ByGrade != nil {
			for _, g := range *r.ByGrade {
				texts = append(texts, g.Grade, g.Value)
			}
		}
	}
	for _, r := range s.PreOffer {
		texts = append(texts, r.Label, given(r.Remarks))
	}
	if err := l.meet(ctx, texts...); err != nil {
		return "", err
	}
	var b strings.Builder
	b.WriteString("Benefits of " + name + ":")
	for _, r := range s.Benefits {
		says := []string{l.line(given(r.Value), 500)}
		if r.ByGrade != nil {
			for _, g := range *r.ByGrade {
				says = append(says, l.line(g.Grade, 80)+": "+l.line(g.Value, 300))
			}
		}
		if text := facts("", strings.Join(compact(says), "; "), "Remarks", l.line(given(r.Remarks), 500)); text != "" { // one left empty is not one they give
			b.WriteString("\n- " + l.line(r.Label, 120) + ": " + text)
		}
	}
	if len(s.PreOffer) > 0 {
		b.WriteString("\nBefore an offer:")
	}
	for _, r := range s.PreOffer {
		applies := ""
		if yes, err := r.Applies.Get(); err == nil {
			applies = map[bool]string{true: "applies", false: "does not apply"}[yes]
		}
		if text := facts("", applies, "Remarks", l.line(given(r.Remarks), 500)); text != "" {
			b.WriteString("\n- " + l.line(r.Label, 120) + ": " + text)
		}
	}
	return b.String(), nil
}

// compact leaves out the empty ones.
func compact(in []string) []string {
	out := in[:0]
	for _, s := range in {
		if s != "" {
			out = append(out, s)
		}
	}
	return out
}

// lookUpTotals is how much HyPlug holds that the recruiter may see.
func lookUpTotals(ctx context.Context, l *looker, _ lookUpAsk) (string, error) {
	var out []string
	none := []map[string]any{{}}
	for _, k := range []struct {
		of, path, key string
		need          api.Permission
		filters       []map[string]any
		words         []string
	}{
		{"Candidates", "/v1/candidates/counts", "searches", api.PermissionCandidatesRead, none, nil},
		{"Companies", "/v1/companies/counts", "filters", api.PermissionCompaniesRead, append(none, map[string]any{"type": "client"}, map[string]any{"type": "prospect"}), []string{"clients", "prospects"}},
		{"Contacts", "/v1/contacts/counts", "filters", api.PermissionContactsRead, append(none, map[string]any{"status": "active"}, map[string]any{"status": "left"}), []string{"active", "who left"}},
	} {
		if !l.p.Can(k.need) {
			continue
		}
		l.needs[k.need] = true
		n, err := l.door.Counts(ctx, l.p, k.path, map[string]any{k.key: k.filters})
		if err != nil {
			return "", err
		}
		says := fmt.Sprintf("%s: %s", k.of, howMany(n[0], false))
		var parts []string
		for i, w := range k.words {
			parts = append(parts, howMany(n[i+1], false)+" "+w)
		}
		if len(parts) > 0 {
			says += " (" + strings.Join(parts, ", ") + ")"
		}
		out = append(out, says)
	}
	if l.p.Can(api.PermissionJobsRead) {
		jobs, more, err := l.jobsWhere(ctx, url.Values{})
		if err != nil {
			return "", err
		}
		says := "Jobs: " + howMany(len(jobs), more)
		if s := jobStatuses(jobs); s != "" {
			says += " (" + s + ")"
		}
		out = append(out, says)
	}
	if len(out) == 0 {
		return lookUpNoRights, nil
	}
	return "In HyPlug, as the recruiter may see it:\n" + strings.Join(out, "\n"), nil
}

// lookUpClients are the companies a search finds.
func lookUpClients(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	q := url.Values{"limit": {strconv.Itoa(rowsShown)}}
	kind, err := ask.oneOf("type", "client", "prospect", "internal")
	if err != nil {
		return "", err
	}
	if kind != "" {
		q.Set("type", kind)
	}
	if s := ask.args["search"]; s != "" {
		q.Set("q", s)
	}
	if err := l.ownedBy(ctx, ask, q); err != nil {
		return "", err
	}
	if d, err := strconv.Atoi(ask.args["quiet"]); err == nil && d > 0 {
		q.Set("quietDays", strconv.Itoa(min(d, 3650)))
	}
	var page api.CompanyPage
	if err := l.get(ctx, api.PermissionCompaniesRead, "/v1/companies", q, &page); err != nil {
		return "", err
	}
	if len(page.Items) == 0 {
		return "No company in HyPlug matches that.", nil
	}
	rows := make([]string, len(page.Items))
	for i, c := range page.Items {
		rows[i] = "- " + l.company(c.Name) + ": " + facts("", plain(c.Type), "Industry", l.line(given(c.Industry), 120), "Where", strings.Trim(l.line(given(c.City), 80)+", "+given(c.Country), ", "),
			"Owner", given(c.OwnerName), "Last touched", l.day(c.TouchedAt))
	}
	n, more, err := l.inAll(ctx, api.PermissionCompaniesRead, "/v1/companies", q, len(rows), page.NextCursor.GetOrEmpty(), companiesBy(q))
	if err != nil {
		return "", err
	}
	return "Companies that match: " + howMany(n, more) + "\n" + strings.Join(rows, "\n") + newestWords(len(rows), n), nil
}

// companiesBy asks how many companies of a kind, an owner's or left alone
// for some days there are; nil when words are searched for.
func companiesBy(q url.Values) map[string]any {
	if q.Has("q") {
		return nil
	}
	by := map[string]any{}
	if v := q.Get("type"); v != "" {
		by["type"] = v
	}
	if v := q.Get("owner"); v != "" {
		by["owners"] = []string{v}
	}
	if d, err := strconv.Atoi(q.Get("quietDays")); err == nil {
		by["quietDays"] = d
	}
	return map[string]any{"filters": []any{by}}
}

// ownedBy narrows a list to one colleague's.
func (l *looker) ownedBy(ctx context.Context, ask lookUpAsk, q url.Values) error {
	who := ask.args["owner"]
	switch {
	case ask.is("mine"):
		q.Set("owner", "me")
	case who == "":
	case isOneOf(strings.ToLower(who), "nobody", "no one", "none"):
		q.Set("owner", "none")
	default:
		id, _, err := l.colleague(ctx, who)
		if err != nil {
			return err
		}
		q.Set("owner", id)
	}
	return nil
}
