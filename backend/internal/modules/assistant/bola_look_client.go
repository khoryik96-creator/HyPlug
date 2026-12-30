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

// contactsOf are a company's contacts, all of them up to pagesRead pages;
// more is whether there are others still.
func (l *looker) contactsOf(ctx context.Context, companyID string) (all []api.ContactSummary, more bool, err error) {
	q := url.Values{"companyId": {companyID}, "limit": {pageSize}}
	for range pagesRead {
		var page api.ContactPage
		if err := l.get(ctx, api.PermissionContactsRead, "/v1/contacts", q, &page); err != nil {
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

func contactStatuses(of []api.ContactSummary) string {
	all := make([]api.ContactStatus, len(of))
	for i, c := range of {
		all[i] = c.Status
	}
	return statusCounts(all, api.ContactStatusActive, api.ContactStatusLeft)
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
	var b strings.Builder
	b.WriteString("Benefits of " + name + ":")
	for _, r := range s.Benefits {
		says := []string{l.line(given(r.Value), 500)}
		if r.ByGrade != nil {
			for _, g := range *r.ByGrade {
				says = append(says, l.line(g.Grade, 80)+": "+l.line(g.Value, 300))
			}
		}
		b.WriteString("\n- " + l.line(r.Label, 120) + ": " + facts("", strings.Join(compact(says), "; "), "Remarks", l.line(given(r.Remarks), 500)))
	}
	if len(s.PreOffer) > 0 {
		b.WriteString("\nBefore an offer:")
	}
	for _, r := range s.PreOffer {
		applies := ""
		if yes, err := r.Applies.Get(); err == nil {
			applies = map[bool]string{true: "applies", false: "does not apply"}[yes]
		}
		b.WriteString("\n- " + l.line(r.Label, 120) + ": " + facts("", applies, "Remarks", l.line(given(r.Remarks), 500)))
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

// savedWays says which ways to reach someone are saved, never what they are.
func savedWays(email, phone, mobile string) string {
	var out []string
	for _, w := range []struct{ what, is string }{{"email", email}, {"phone", phone}, {"mobile", mobile}} {
		if w.is != "" {
			out = append(out, w.what)
		}
	}
	if len(out) == 0 {
		return "no phone or email saved"
	}
	return joinAnd(out) + " saved"
}

func (l *looker) contactRow(c api.ContactSummary, company bool) string {
	at := ""
	if company {
		at = l.company(c.CompanyName)
	}
	return "- " + l.person(c.Id, c.FullName) + ": " + facts("", orWords(l.line(given(c.Title), 120), "no job title"), "At", at, "Role", plain(given(c.Role)), "", plain(c.Status),
		"", savedWays(given(c.Email), given(c.Phone), given(c.Mobile)), "Owner", given(c.OwnerName), "Last touched", l.day(c.TouchedAt))
}

// lookUpContacts are the people at one client, counted and written out, or
// those a search finds anywhere.
func lookUpContacts(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	if ask.args["company"] == "" {
		return l.contactsAnywhere(ctx, ask)
	}
	id, name, err := l.companyNamed(ctx, ask.args["company"])
	if err != nil {
		return "", err
	}
	all, more, err := l.contactsOf(ctx, id)
	if err != nil {
		return "", err
	}
	if len(all) == 0 {
		return "HyPlug has no contacts at " + name + ".", nil
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Contacts at %s in HyPlug: %s (%s).", name, howMany(len(all), more), contactStatuses(all))
	if s := strings.ToLower(ask.args["search"]); s != "" {
		found := all[:0]
		for _, c := range all {
			if strings.Contains(strings.ToLower(c.FullName+" "+given(c.Title)+" "+plain(given(c.Role))), s) {
				found = append(found, c)
			}
		}
		all = found
		fmt.Fprintf(&b, " With %q in their name, title or role: %d.", l.line(ask.args["search"], 80), len(all))
	}
	for _, c := range all[:min(len(all), rowsShown)] {
		b.WriteString("\n" + l.contactRow(c, false))
	}
	return b.String() + moreWords(rowsShown, len(all)), nil
}

func (l *looker) contactsAnywhere(ctx context.Context, ask lookUpAsk) (string, error) {
	if ask.args["search"] == "" {
		return "", inWords("Say of which client (company: their name), or what to search for (search: a name, job title or role).")
	}
	var page api.ContactPage
	if err := l.get(ctx, api.PermissionContactsRead, "/v1/contacts", url.Values{"q": {ask.args["search"]}, "limit": {strconv.Itoa(rowsShown)}}, &page); err != nil {
		return "", err
	}
	if len(page.Items) == 0 {
		return "No contact in HyPlug matches that.", nil
	}
	rows := make([]string, len(page.Items))
	for i, c := range page.Items {
		rows[i] = l.contactRow(c, true)
	}
	out := fmt.Sprintf("Contacts that match: %d", len(rows))
	if page.NextCursor.GetOrEmpty() != "" {
		out = fmt.Sprintf("More contacts match than these %d", len(rows))
	}
	return out + "\n" + strings.Join(rows, "\n"), nil
}

// lookUpContact is one contact in full, but for how to reach them.
func lookUpContact(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	id, err := l.someone(ctx, ask.args["who"], false, true)
	if err != nil {
		return "", err
	}
	var c api.Contact
	if err := l.get(ctx, api.PermissionContactsRead, "/v1/contacts/"+id, nil, &c); err != nil {
		return "", err
	}
	label := l.person(c.Id, c.FullName)
	out := label + ": " + facts("", orWords(l.line(given(c.Title), 120), "no job title"), "At", l.company(c.CompanyName), "Role", plain(given(c.Role)), "", plain(c.Status),
		"", savedWays(given(c.Email), given(c.Phone), given(c.Mobile)), "Owner", orWords(given(c.OwnerName), "nobody"), "In HyPlug since", l.day(c.CreatedAt), "Last changed", l.day(c.UpdatedAt))
	if n := given(c.Notes); n != "" {
		out += "\nWritten on their page: " + l.said(n, aboutText)
	}
	return out, nil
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
	out := fmt.Sprintf("Companies that match: %d", len(rows))
	if page.NextCursor.GetOrEmpty() != "" {
		out = fmt.Sprintf("More companies match than these %d (totals gives how many there are)", len(rows))
	}
	return out + "\n" + strings.Join(rows, "\n"), nil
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
