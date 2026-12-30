package assistant

// Looking up clients' contacts (1.301.0): how many and who they are at a
// client, each as a label ("Contact 5") with their job title, never a name, a
// phone number or an email address.

import (
	"context"
	"fmt"
	"net/url"
	"slices"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// contactsOf are a company's contacts, or those of them that q asks for: all
// up to pagesRead pages; more is whether there are others still.
func (l *looker) contactsOf(ctx context.Context, companyID string, q url.Values) (all []api.ContactSummary, more bool, err error) {
	q.Set("companyId", companyID)
	q.Set("limit", pageSize)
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

// beginWords reports a text in which each of want begins a word: "hr" is in
// "HR Manager" and not in "Christopher".
func beginWords(text string, want []string) bool {
	has := words(text)
	for _, w := range want {
		if !slices.ContainsFunc(has, func(h string) bool { return strings.HasPrefix(h, w) }) {
			return false
		}
	}
	return true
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
	role, status, err := l.contactKind(ctx, ask)
	if err != nil {
		return "", err
	}
	all, more, err := l.contactsOf(ctx, id, url.Values{})
	if err != nil {
		return "", err
	}
	if len(all) == 0 {
		return "HyPlug has no contacts at " + name + ".", nil
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Contacts at %s in HyPlug: %s (%s).", name, howMany(len(all), more), contactStatuses(all))
	only := url.Values{} // what only the page's own list knows of them
	if err := l.narrowed(ctx, ask, api.FolderKindContact, only); err != nil {
		return "", err
	}
	want := words(ask.args["search"])
	narrow := len(only) > 0 || role != "" || status != "" || len(want) > 0
	if len(only) > 0 {
		if all, more, err = l.contactsOf(ctx, id, only); err != nil {
			return "", err
		}
	}
	all = slices.DeleteFunc(all, func(c api.ContactSummary) bool {
		return role != "" && given(c.Role) != role || status != "" && string(c.Status) != status || !beginWords(c.FullName+" "+given(c.Title)+" "+plain(given(c.Role)), want)
	})
	if narrow {
		fmt.Fprintf(&b, " Of them that match (a search looks in their name, job title and role in hiring): %s.", howMany(len(all), more))
	}
	for _, c := range all[:min(len(all), rowsShown)] {
		b.WriteString("\n" + l.contactRow(c, false))
	}
	return b.String() + moreWords(rowsShown, len(all)), nil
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
	files, err := l.contactFiles(ctx, id)
	return out + files, err
}
