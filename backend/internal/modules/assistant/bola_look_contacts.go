package assistant

// Looking up clients' contacts (1.301.0): how many and who they are at a
// client, each as a label ("Contact 5") with their job title, never a name, a
// phone number or an email address.

import (
	"context"
	"fmt"
	"net/url"
	"strconv"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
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

func contactStatuses(of []api.ContactSummary) string {
	all := make([]api.ContactStatus, len(of))
	for i, c := range of {
		all[i] = c.Status
	}
	return statusCounts(all, api.ContactStatusActive, api.ContactStatusLeft)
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
	q := url.Values{"q": {ask.args["search"]}, "limit": {strconv.Itoa(rowsShown)}}
	var page api.ContactPage
	if err := l.get(ctx, api.PermissionContactsRead, "/v1/contacts", q, &page); err != nil {
		return "", err
	}
	if len(page.Items) == 0 {
		return "No contact in HyPlug matches that.", nil
	}
	rows := make([]string, len(page.Items))
	for i, c := range page.Items {
		rows[i] = l.contactRow(c, true)
	}
	n, more, err := l.inAll(ctx, api.PermissionContactsRead, "/v1/contacts", q, len(rows), page.NextCursor.GetOrEmpty(), nil)
	if err != nil {
		return "", err
	}
	return "Contacts that match: " + howMany(n, more) + "\n" + strings.Join(rows, "\n") + newestWords(len(rows), n), nil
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
	if err := l.meet(ctx, given(c.Notes)); err != nil {
		return "", err
	}
	out := label + ": " + facts("", orWords(l.line(given(c.Title), 120), "no job title"), "At", l.company(c.CompanyName), "Role", plain(given(c.Role)), "", plain(c.Status),
		"", savedWays(given(c.Email), given(c.Phone), given(c.Mobile)), "Owner", orWords(given(c.OwnerName), "nobody"), "In HyPlug since", l.day(c.CreatedAt), "Last changed", l.day(c.UpdatedAt))
	if n := given(c.Notes); n != "" {
		out += "\nWritten on their page: " + l.said(n, aboutText)
	}
	return out, nil
}
