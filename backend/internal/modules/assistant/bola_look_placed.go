package assistant

// Looking up offers and placements with their fees and pay (1.301.0), each as
// its own page shows it to the recruiter. The pay is read for the rows
// written out only, one application at a time: every row of a list read with
// pay counts as shown in the log of who was shown a salary.

import (
	"context"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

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
	var found api.OfferList
	if err := l.get(ctx, api.PermissionOffersRead, "/v1/offers", q, &found); err != nil {
		return "", err
	}
	more := len(found.Items) >= offersAtOnce
	if id, name, err := l.onlyCompany(ctx, ask); err != nil {
		return "", err
	} else if id != "" {
		found.Items = keepIf(found.Items, func(o api.Offer) bool { return strings.EqualFold(companyName(o.CompanyName), name) }) // not noted: the others are not told of
	}
	shown := found.Items[:min(len(found.Items), rowsShown)]
	pays, err := l.offered(ctx, shown)
	if err != nil {
		return "", err
	}
	terms := make([]string, len(shown))
	for i, o := range shown {
		terms[i] = given(o.Terms)
	}
	if err := l.meet(ctx, terms...); err != nil {
		return "", err
	}
	var b strings.Builder
	b.WriteString("Offers: " + strconv.Itoa(len(found.Items)))
	if more {
		fmt.Fprintf(&b, " among the newest %d made", offersAtOnce)
	}
	b.WriteString(".")
	for _, o := range shown {
		starts, ends := "", ""
		if d, err := o.StartDate.Get(); err == nil {
			starts = d.Format("2 Jan 2006")
		}
		if d, err := o.ExpiresOn.Get(); err == nil {
			ends = d.Format("2 Jan 2006")
		}
		b.WriteString("\n- " + facts("", l.person(o.CandidateId, o.CandidateName), "For", l.job(o.JobTitle), "At", l.company(o.CompanyName), "", plain(o.Status), "Pay", pays[o.Id], "Starts", starts, "Open until", ends,
			"Made", l.day(o.CreatedAt), "Terms", l.line(given(o.Terms), 300)))
	}
	return b.String() + moreWords(rowsShown, len(found.Items)), nil
}

// offered is the pay in these offers, by their id, for someone who may see it.
func (l *looker) offered(ctx context.Context, shown []api.Offer) (map[string]string, error) {
	out, read := map[string]string{}, map[string]bool{}
	if !l.p.Can(api.PermissionOffersSalaryRead) {
		return out, nil
	}
	for _, o := range shown {
		if read[o.ApplicationId] {
			continue
		}
		read[o.ApplicationId] = true
		l.needs[api.PermissionOffersSalaryRead] = true
		var of api.OfferList
		if err := l.get(ctx, api.PermissionOffersRead, "/v1/offers", url.Values{"applicationId": {o.ApplicationId}, "includeSalary": {"true"}}, &of); err != nil {
			return nil, err
		}
		for _, o := range of.Items {
			if s, err := o.Salary.Get(); err == nil {
				out[o.Id] = salaryWords(s)
			}
		}
	}
	return out, nil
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
		l.needs[api.PermissionPlacementsFeesRead] = true
	}
	company, _, err := l.onlyCompany(ctx, ask)
	if err != nil {
		return "", err
	}
	owner := ""
	if who := ask.args["owner"]; who != "" || ask.is("mine") {
		if owner, _, err = l.colleague(ctx, orWords(who, "me")); err != nil {
			return "", err
		}
	}
	narrowed := company != "" || owner != ""
	found, all, err := l.placements(ctx, q, narrowed)
	if err != nil {
		return "", err
	}
	total, among := found.Total, ""
	if narrowed {
		read := len(found.Items)
		found.Items = keepIf(found.Items, func(p api.Placement) bool {
			return (company == "" || p.CompanyId == company) && (owner == "" || given(p.RecruiterId) == owner)
		})
		if total = len(found.Items); !all {
			among = fmt.Sprintf(" among the newest %d of %d (from and to, days, find the others)", read, found.Total)
		}
	}
	shown := found.Items[:min(len(found.Items), rowsShown)]
	pays, err := l.placedAt(ctx, shown)
	if err != nil {
		return "", err
	}
	files, err := l.placementFiles(ctx, shown)
	if err != nil {
		return "", err
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Placements: %d%s.", total, among)
	if fees && !narrowed && found.FeeTotals != nil {
		b.WriteString(" Fees: " + feeTotals(*found.FeeTotals) + ".")
	}
	switch {
	case !fees:
		b.WriteString(" Their fees, pay and files are not shown to the recruiter's role.")
	case !l.seesPlacementFiles():
		b.WriteString(" Their files are not shown to the recruiter's role.")
	}
	for _, p := range shown {
		b.WriteString("\n- " + l.placement(p, pays[p.Id], files[p.Id]))
	}
	return b.String() + moreWords(rowsShown, total), nil
}

// placements are those a list finds: its first page, or, when they are
// narrowed here (the API's list knows neither client nor recruiter), all of
// them up to pagesRead pages; all is false when there are more.
func (l *looker) placements(ctx context.Context, q url.Values, narrowed bool) (out api.PlacementList, all bool, err error) {
	seen := map[string]bool{}
	for page := range pagesRead {
		var found api.PlacementList
		if err := l.get(ctx, api.PermissionPlacementsRead, "/v1/placements", q, &found); err != nil {
			return out, false, err
		}
		if page == 0 {
			out.Total, out.FeeTotals = found.Total, found.FeeTotals
		}
		before := len(out.Items)
		for _, p := range found.Items {
			if !seen[p.Id] {
				seen[p.Id] = true
				out.Items = append(out.Items, p)
			}
		}
		if !narrowed || len(out.Items) >= out.Total {
			return out, true, nil
		}
		if len(out.Items) == before { // a day with more placements than one list holds
			break
		}
		q.Set("startTo", found.Items[len(found.Items)-1].StartDate.Format("2006-01-02")) // the last one's day again: it may hold others
	}
	return out, false, nil
}

// placedAt is the pay agreed for these placements, by their id, for someone
// who may see it; not for one that JobAdder had, which no application here is.
func (l *looker) placedAt(ctx context.Context, shown []api.Placement) (map[string]string, error) {
	out := map[string]string{}
	if !l.p.Can(api.PermissionPlacementsFeesRead) {
		return out, nil
	}
	for _, p := range shown {
		of := given(p.ApplicationId)
		if of == "" {
			continue
		}
		var found api.PlacementList
		if err := l.get(ctx, api.PermissionPlacementsRead, "/v1/placements", url.Values{"applicationId": {of}, "includeSalary": {"true"}}, &found); err != nil {
			return nil, err
		}
		for _, p := range found.Items {
			if m, err := p.Money.Get(); err == nil {
				if s, err := m.Salary.Get(); err == nil {
					out[p.Id] = salaryWords(s)
				}
			}
		}
	}
	return out, nil
}

func (l *looker) placement(p api.Placement, paid, files string) string {
	fee, invoiced := "", ""
	if m, err := p.Money.Get(); err == nil {
		if v := given(m.FeeAmount); v != "" {
			fee = money(m.FeeCurrency.GetOrEmpty(), v)
			if share := given(m.FeePercent); share != "" {
				fee += " (" + money("", share) + "%)"
			}
		}
	}
	if d, err := p.InvoicedOn.Get(); err == nil {
		invoiced = d.Format("2 Jan 2006")
	}
	who := "a candidate no longer in HyPlug"
	if id := given(p.CandidateId); id != "" {
		who = l.person(id, p.CandidateName)
	} else if given(p.ImportedFrom) != "" {
		who = "a candidate of the JobAdder archive"
	}
	return facts("", who, "As", l.job(p.JobTitle), "At", l.company(p.CompanyName), "", plain(p.JobType), "", plain(p.Status), "Starts", p.StartDate.Format("2 Jan 2006"), "Fee", fee, "Pay", paid,
		"Invoice", plain(p.InvoiceStatus), "Invoiced on", invoiced, "Guarantee ends", p.GuaranteeEndsOn.Format("2 Jan 2006"), "Replacement", strings.TrimPrefix(plain(p.Replacement), "none"), "Recruiter", given(p.RecruiterName),
		"Files kept with it", files)
}
