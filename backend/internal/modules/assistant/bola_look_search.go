package assistant

// Searching candidates, clients and contacts (1.301.0) as their own pages do:
// by name, by the words of a CV or of a company's page, or by one thing saved
// of them (a skill, a town, a role in hiring, a folder). What is found is
// counted to its end, and a search that finds nobody says where it looked, so
// that one too narrow is never told as "there are none".

import (
	"context"
	"fmt"
	"maps"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

const (
	pageSize  = "100"
	pagesRead = 10                      // pages of a list counted through
	countFor  = 1500 * time.Millisecond // and for how long: someone waits for the answer
)

// countedPage is a page of which only the number is read.
type countedPage struct {
	Items      []struct{} `json:"items"`
	NextCursor string     `json:"nextCursor"`
}

// pages reads one more page of a list, from where the last one ended.
type pages func(ctx context.Context, from string) (countedPage, error)

// pagesOf reads on the list that path and q ask for.
func (l *looker) pagesOf(need api.Permission, path string, q url.Values) pages {
	q = maps.Clone(q)
	q.Set("limit", pageSize)
	return func(ctx context.Context, from string) (page countedPage, err error) {
		q.Set("cursor", from)
		return page, l.get(ctx, need, path, q, &page)
	}
}

// inAll is how many a list finds that goes on after its first page: shown is
// how many that had, next where it goes on. By HyPlug's own counting, as the
// list's page has it, where that counts (by: what it is asked; nil for a
// search by words, which it does not count), else by reading on, up to
// pagesRead pages more or for countFor; more is whether there are others.
func (l *looker) inAll(ctx context.Context, shown int, next, path string, by any, read pages) (n int, more bool, err error) {
	if next == "" {
		return shown, false, nil
	}
	if by != nil {
		counts, err := l.door.Counts(ctx, l.p, path+"/counts", by)
		if err != nil {
			return 0, false, err
		}
		if len(counts) == 1 && counts[0] > shown { // else it was not counted
			return counts[0], false, nil
		}
	}
	n = shown
	for i, start := 0, time.Now(); i < pagesRead && next != "" && time.Since(start) < countFor; i++ {
		page, err := read(ctx, next)
		if err != nil {
			return 0, false, err
		}
		n, next = n+len(page.Items), page.NextCursor
	}
	return n, next != "", nil
}

// newestWords says which of a longer list were written out.
func newestWords(shown, total int, more bool) string {
	if total <= shown && !more {
		return ""
	}
	return fmt.Sprintf("\n(these are the newest %d; narrow the look-up to see others: these alone do not tell the highest, lowest or most of all)", shown)
}

// lookUpCandidates are the candidates the Candidates page's own search finds.
func lookUpCandidates(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	by, err := l.candidatesAsked(ctx, ask)
	if err != nil {
		return "", err
	}
	if by == (api.CandidateSearch{}) {
		return "", inWords("Say whom to look for: search: a name, job title or company; skill; cv: words of their CV or profile; place; tag; owner: a colleague, or me.")
	}
	first, only := "Candidates that match: ", ""
	in := lookedIn(by)
	if len(in) > 0 {
		only = " (looked for " + strings.Join(in, " and ") + " only; cv: looks in their whole CV and profile)"
	}
	by.Limit = ptr(rowsShown)
	if l.p.Can(api.PermissionCandidatesCompensationRead) {
		by.IncludeSalary = ptr(true)
		l.needs[api.PermissionCandidatesCompensationRead] = true
	}
	var page api.CandidateSearchPage
	if err := l.search(ctx, by, &page); err != nil {
		return "", err
	}
	if len(page.Items) == 0 {
		if len(in) == 0 {
			return "No candidate in HyPlug matches all of that. Fewer or other words may find some.", nil
		}
		not := strings.Join(in, " nor ")
		by, page, only = wider(by), api.CandidateSearchPage{}, ""
		if err := l.search(ctx, by, &page); err != nil {
			return "", err
		}
		if len(page.Items) == 0 {
			return "No candidate in HyPlug matches that, neither " + not + " nor anywhere in their CV or profile. Fewer or other words may find some.", nil
		}
		first = "None has it " + not + ". Candidates who have it in their CV or elsewhere on their profile: "
	}
	var tags []string
	for _, h := range page.Items {
		tags = append(tags, h.Candidate.Tags...)
	}
	if err := l.meet(ctx, tags...); err != nil {
		return "", err
	}
	rows := make([]string, len(page.Items))
	for i, h := range page.Items {
		rows[i] = l.candidateRow(h.Candidate)
	}
	n, more, err := l.candidatesInAll(ctx, by, len(rows), page.NextCursor.GetOrEmpty())
	if err != nil {
		return "", err
	}
	return first + howMany(n, more) + only + "\n" + strings.Join(rows, "\n") + newestWords(len(rows), n, more), nil
}

func (l *looker) search(ctx context.Context, by api.CandidateSearch, into any) error {
	l.needs[api.PermissionCandidatesRead] = true
	return l.door.Search(ctx, l.p, "/v1/candidates/search", by, into)
}

// candidatesInAll counts what a search finds, without anyone's pay. One by
// what they expect is not read on: the log of who was shown a salary has
// everyone on every page of it.
func (l *looker) candidatesInAll(ctx context.Context, by api.CandidateSearch, shown int, next string) (n int, more bool, err error) {
	if by.ExpectedSalaryMax != nil {
		return shown, next != "", nil
	}
	by.IncludeSalary, by.Limit = nil, nil
	var counted any
	if by.Q == nil && by.Boolean == nil {
		counted = map[string]any{"searches": []any{by}}
	}
	return l.inAll(ctx, shown, next, "/v1/candidates", counted, func(ctx context.Context, from string) (page countedPage, err error) {
		by.Limit, by.Cursor = ptr(100), &from
		return page, l.search(ctx, by, &page)
	})
}

// candidatesAsked is a look-up of candidates as the page's own search takes it.
func (l *looker) candidatesAsked(ctx context.Context, ask lookUpAsk) (by api.CandidateSearch, err error) {
	given := func(key string) *string {
		if v := ask.args[key]; v != "" {
			return &v
		}
		return nil
	}
	by.Q, by.Boolean, by.Location = given("search"), given("cv"), given("place")
	if v := given("skill"); v != nil {
		by.Skills = ptr(parted(*v))
	}
	if v := given("tag"); v != nil {
		by.Tags = ptr(parted(*v))
	}
	out, err := ask.oneOf("availability", "looking", "passive", "not_looking", "placed")
	if err != nil {
		return by, err
	}
	if out != "" {
		by.Availability = &[]api.CandidateAvailability{api.CandidateAvailability(out)}
	}
	if by.NoticeMaxDays, err = ask.number("notice", 0, 365); err != nil {
		return by, err
	}
	if v := given("expects"); v != nil {
		if by.ExpectedSalaryMax, err = l.mostExpected(*v); err != nil {
			return by, err
		}
	}
	owner, err := l.owner(ctx, ask)
	if err != nil {
		return by, err
	}
	if owner != "" {
		by.Owners = &[]api.OwnerChoice{owner}
	}
	folder, err := l.folder(ctx, ask, api.FolderKindCandidate)
	if err != nil {
		return by, err
	}
	if folder != "" {
		by.FolderId = &folder
	}
	by.QuietDays, err = l.quiet(ask)
	return by, err
}

// parted are the parts of "python, sql".
func parted(v string) []string {
	parts := strings.Split(v, ",")
	for i, p := range parts {
		parts[i] = clipRunes(strings.TrimSpace(p), 60)
	}
	return compact(parts)
}

// amountAsked is "MYR 8000", "RM8,000 a month" or "8.5k MYR".
var amountAsked = regexp.MustCompile(`(?i)^(rm|[a-z]{3})?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(k)?(?:\s*(rm|[a-z]{3})\b)?(?:\s*(?:a|per|/)\s*month|\s+monthly)?$`)

// mostExpected is the most a candidate may want a month.
func (l *looker) mostExpected(v string) (*api.SalaryCap, error) {
	if !l.p.Can(api.PermissionCandidatesCompensationRead) {
		return nil, inWords(lookUpNoRights)
	}
	l.needs[api.PermissionCandidatesCompensationRead] = true
	m := amountAsked.FindStringSubmatch(v)
	if m == nil || m[1] == "" && m[4] == "" {
		return nil, inWords(fmt.Sprintf("Write the most they may expect a month as MYR 8000 (expects was %q).", v))
	}
	amount, currency := strings.ReplaceAll(m[2], ",", ""), strings.ToUpper(orWords(m[1], m[4]))
	if currency == "RM" {
		currency = "MYR"
	}
	if n, err := strconv.ParseFloat(amount, 64); err == nil && m[3] != "" { // "8.5k"
		amount = strconv.Itoa(int(n * 1000))
	}
	return &api.SalaryCap{Amount: amount, Currency: currency}, nil
}

// lookedIn is where the words of a search are looked for; nil when it has
// none, or looks in the whole CV and profile anyway.
func lookedIn(by api.CandidateSearch) (in []string) {
	if by.Q != nil {
		in = append(in, "in their name, job title or company")
	}
	if by.Skills != nil {
		in = append(in, "among their skills")
	}
	return in
}

// wider has the words of a search looked for in the whole CV and profile.
func wider(by api.CandidateSearch) api.CandidateSearch {
	var all []string
	if by.Q != nil {
		all = append(all, *by.Q)
	}
	if by.Skills != nil {
		all = append(all, *by.Skills...)
	}
	by.Q, by.QInCvs, by.Skills = ptr(clipRunes(strings.Join(all, " "), 200)), ptr(true), nil
	return by
}

// lookUpClients are the companies the Companies page's own search finds.
func lookUpClients(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	q := url.Values{}
	kind, err := ask.oneOf("type", "client", "prospect", "internal")
	if err != nil {
		return "", err
	}
	setIf(q, "type", kind)
	setIf(q, "q", ask.args["search"])
	var about []string
	for _, key := range []string{"industry", "place"} { // "logistics or shipping" and "Johor"
		if v := ask.args[key]; v != "" {
			about = append(about, "("+v+")")
		}
	}
	setIf(q, "boolean", strings.Join(about, " "))
	if err := l.narrowed(ctx, ask, api.FolderKindCompany, q); err != nil {
		return "", err
	}
	first := "Companies that match: "
	page, err := l.companies(ctx, q)
	if err != nil {
		return "", err
	}
	if len(page.Items) == 0 && q.Has("q") && !q.Has("boolean") {
		q.Set("boolean", allOf(q.Get("q")))
		q.Del("q")
		if page, err = l.companies(ctx, q); err != nil {
			return "", err
		}
		first = "None has it in its name or website. Companies that have it in their industry, town or what is written about them: "
	}
	if len(page.Items) == 0 {
		return "No company in HyPlug matches that, by its name, website, industry, town or what is written about it. Fewer or other words may find some.", nil
	}
	rows := make([]string, len(page.Items))
	for i, c := range page.Items {
		rows[i] = "- " + l.company(c.Name) + ": " + facts("", plain(c.Type), "Industry", l.line(given(c.Industry), 120), "Where", strings.Trim(l.line(given(c.City), 80)+", "+given(c.Country), ", "),
			"Owner", given(c.OwnerName), "Last touched", l.day(c.TouchedAt))
	}
	n, more, err := l.inAll(ctx, len(rows), page.NextCursor.GetOrEmpty(), "/v1/companies", asCounted(q), l.pagesOf(api.PermissionCompaniesRead, "/v1/companies", q))
	if err != nil {
		return "", err
	}
	return first + howMany(n, more) + "\n" + strings.Join(rows, "\n") + newestWords(len(rows), n, more), nil
}

func (l *looker) companies(ctx context.Context, q url.Values) (page api.CompanyPage, err error) {
	q.Set("limit", strconv.Itoa(rowsShown))
	return page, l.get(ctx, api.PermissionCompaniesRead, "/v1/companies", q, &page)
}

// allOf is a boolean search for every word of a text, in which nothing is an
// operator ("not", a bracket).
func allOf(text string) string {
	var out []string
	for _, w := range strings.Fields(text) {
		if w = strings.Join(words(w), " "); w != "" {
			out = append(out, `"`+w+`"`)
		}
	}
	return strings.Join(out, " ")
}

// contactsAnywhere are the contacts the Contacts page's own search finds.
func (l *looker) contactsAnywhere(ctx context.Context, ask lookUpAsk) (string, error) {
	q := url.Values{}
	setIf(q, "q", ask.args["search"])
	role, status, err := l.contactKind(ctx, ask)
	if err != nil {
		return "", err
	}
	setIf(q, "role", role)
	setIf(q, "status", status)
	if err := l.narrowed(ctx, ask, api.FolderKindContact, q); err != nil {
		return "", err
	}
	if len(q) == 0 {
		return "", inWords("Say of which client (company: their name), or whom to look for (search: a name or job title; role: what they do in hiring).")
	}
	q.Set("limit", strconv.Itoa(rowsShown))
	var page api.ContactPage
	if err := l.get(ctx, api.PermissionContactsRead, "/v1/contacts", q, &page); err != nil {
		return "", err
	}
	if len(page.Items) == 0 {
		return "No contact in HyPlug matches that, by their name, email or job title. Fewer or other words may find some, and role: finds them by what they do in hiring.", nil
	}
	rows := make([]string, len(page.Items))
	for i, c := range page.Items {
		rows[i] = l.contactRow(c, true)
	}
	n, more, err := l.inAll(ctx, len(rows), page.NextCursor.GetOrEmpty(), "/v1/contacts", asCounted(q), l.pagesOf(api.PermissionContactsRead, "/v1/contacts", q))
	if err != nil {
		return "", err
	}
	return "Contacts that match: " + howMany(n, more) + "\n" + strings.Join(rows, "\n") + newestWords(len(rows), n, more), nil
}

// contactKind is the role in hiring and the status a look-up of contacts asks
// for: the role by its key, from the company's own list in Settings.
func (l *looker) contactKind(ctx context.Context, ask lookUpAsk) (role, status string, err error) {
	if status, err = ask.oneOf("status", "active", "left"); err != nil || ask.args["role"] == "" {
		return "", status, err
	}
	var s api.FieldSettings
	if err := l.get(ctx, api.PermissionSettingsRead, "/v1/settings/fields", nil, &s); err != nil {
		return "", "", err
	}
	want := strings.Join(words(ask.args["role"]), " ")
	var labels []string
	for _, list := range s.Lists {
		if list.Name != api.FieldListNameContactRole {
			continue
		}
		for _, o := range list.Options {
			if strings.Join(words(o.Label), " ") == want || strings.ReplaceAll(o.Key, "_", " ") == want {
				return o.Key, status, nil
			}
			labels = append(labels, o.Label)
		}
	}
	return "", "", inWords(fmt.Sprintf("%q is no role in hiring HyPlug has. Those there are: %s. Or search: a job title.", ask.args["role"], strings.Join(labels, ", ")))
}

// asCounted is what a list was asked, for HyPlug's own counting; nil for a
// search by words, which that does not count.
func asCounted(q url.Values) any {
	if q.Has("q") || q.Has("boolean") {
		return nil
	}
	by := map[string]any{}
	for key := range q {
		switch v := q.Get(key); key {
		case "limit":
		case "owner":
			by["owners"] = []string{v}
		case "quietDays":
			by[key], _ = strconv.Atoi(v)
		default:
			by[key] = v
		}
	}
	return map[string]any{"filters": []any{by}}
}

func setIf(q url.Values, key, v string) {
	if v != "" {
		q.Set(key, v)
	}
}

// narrowed narrows a list to whose they are, a folder, and how long nobody
// was in touch.
func (l *looker) narrowed(ctx context.Context, ask lookUpAsk, kind api.FolderKind, q url.Values) error {
	owner, err := l.owner(ctx, ask)
	if err != nil {
		return err
	}
	setIf(q, "owner", owner)
	folder, err := l.folder(ctx, ask, kind)
	if err != nil {
		return err
	}
	setIf(q, "folder", folder)
	quiet, err := l.quiet(ask)
	if quiet != nil {
		q.Set("quietDays", strconv.Itoa(*quiet))
	}
	return err
}

// owner is whose records a look-up asks for, as the lists take it: "me",
// "none" or a colleague's id; "" when it does not say.
func (l *looker) owner(ctx context.Context, ask lookUpAsk) (string, error) {
	who := ask.args["owner"]
	switch {
	case ask.is("mine"):
		return "me", nil
	case who == "":
		return "", nil
	case isOneOf(strings.ToLower(who), "nobody", "no one", "none"):
		return "none", nil
	}
	id, _, err := l.colleague(ctx, who)
	return id, err
}

// folder is the folder a look-up asks for by its name; "" when it does not.
func (l *looker) folder(ctx context.Context, ask lookUpAsk, kind api.FolderKind) (string, error) {
	name := ask.args["folder"]
	if name == "" {
		return "", nil
	}
	var found api.FolderList
	if err := l.get(ctx, api.PermissionFoldersUse, "/v1/folders", url.Values{"kind": {string(kind)}}, &found); err != nil {
		return "", err
	}
	var like []string
	names := make([]string, len(found.Items))
	for i, f := range found.Items {
		if strings.EqualFold(strings.TrimSpace(f.Name), name) {
			return f.Id, nil
		}
		if containsWords(words(f.Name), words(name)) {
			like = append(like, f.Id)
		}
		names[i] = f.Name
	}
	if len(like) == 1 {
		return like[0], nil
	}
	if err := l.meet(ctx, names...); err != nil {
		return "", err
	}
	for i, n := range names {
		names[i] = l.line(n, 80)
	}
	return "", inWords(fmt.Sprintf("No one folder of this kind is called %q. Those the recruiter has: %s.", l.line(name, 80), orWords(strings.Join(names, "; "), "none")))
}

// quiet is for how many days nobody was in touch; only for someone who may
// read notes, as it tells of them.
func (l *looker) quiet(ask lookUpAsk) (*int, error) {
	n, err := ask.number("quiet", 1, 3650)
	if n != nil {
		l.needs[api.PermissionNotesRead] = true
	}
	return n, err
}
