package assistant

// Reading for a look-up (1.301.0): who and what the words of one mean ("Dana
// Lim", "Candidate 3", "Northwind"), and how what is found is written for the
// AI: people as labels, days as days, amounts with their currency.

import (
	"context"
	"fmt"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// looker reads for one question as the person who asked it.
type looker struct {
	door    Door
	p       authz.Principal
	now     time.Time
	zone    *time.Location
	labels  Labels
	names   map[string]string // whom it met, by id, also without a label: taken out of what people wrote
	as      asWritten         // how what people wrote has their names, where it is not so
	clients []string          // the companies met, and those the question names: left whole in it
	called  map[string]string // the companies looked up by id: what the AI reads in place of one
	needs   map[api.Permission]bool
	records []RecordName // the jobs and companies it named (Bola never exports)
	kinds   []string     // the look-ups made, for the audit log
	find    finder       // nil: a text's names are not looked for
	cleaner *catchUpText // made of labels, names and clients; nil when it must be made anew
}

// rowsShown is how many of a list a look-up writes out.
const rowsShown = 25

// get reads path as the asker; needs says whose permission shows it, so the
// answer made from it is hidden from them once their role loses it.
func (l *looker) get(ctx context.Context, need api.Permission, path string, query url.Values, into any) error {
	l.needs[need] = true
	return l.door.Get(ctx, l.p, path, query, into)
}

// needed are the permissions behind what was read, as saved.
func (l *looker) needed() []string {
	out := make([]string, 0, len(l.needs))
	for n := range l.needs {
		if l.p.Can(n) {
			out = append(out, string(n))
		}
	}
	slices.Sort(out)
	return out
}

// text puts labels in place of the names of everyone met so far.
func (l *looker) text() catchUpText {
	if l.cleaner == nil {
		t := deskText(Desk{Names: l.names, As: l.as, Clients: l.clients}, l.labels)
		l.cleaner = &t
	}
	return *l.cleaner
}

// said is what people wrote, as the AI may read it: names as labels, no
// phone, email or link, its amounts kept.
func (l *looker) said(text string, n int) string { return l.text().withAmounts(text, n) }

// line is said on one line.
func (l *looker) line(text string, n int) string {
	return strings.Join(strings.Fields(l.said(text, n)), " ")
}

// person is someone's label, given one now when they have none and there is
// room; their name is only kept to take it out of texts.
func (l *looker) person(id, name string) string {
	if id == "" {
		return "someone no longer in HyPlug"
	}
	name = strings.TrimSpace(name)
	called, has := l.names[id], slices.Contains(l.labels, id)
	if name != "" {
		l.names[id] = name
	}
	if !has && len(l.labels) < labelsMax {
		l.labels = append(slices.Clone(l.labels), id)
	}
	switch {
	case l.cleaner == nil || name == "" || called == name && has:
	case called == "" && !has: // someone new
		l.cleaner.add(redact.IdentityOf(name, "", ""), l.labels.of(id))
	default:
		l.cleaner = nil
	}
	return l.labels.of(id)
}

// company and job are a record's name as the AI sees it, noted for the
// guard that keeps an answer from listing more than a few. A company's is as
// HyPlug has it, from now on in what people wrote too.
func (l *looker) company(name string) string {
	name = companyName(name)
	l.keep(name)
	return l.record("company", name)
}
func (l *looker) job(title string) string { return l.record("job", l.line(title, 120)) }

func companyName(name string) string { return clip(strings.Join(strings.Fields(name), " "), 120) }

// firm is where a candidate works or worked: no client of the recruiter's,
// so without the whole name of someone in it ("Dana Lim Consulting").
func (l *looker) firm(name string) string {
	shown, whole := l.text().firm(name)
	if whole {
		l.keep(shown)
	}
	return clip(shown, 120)
}

func (l *looker) keep(company string) {
	if company == "" || slices.Contains(l.clients, company) {
		return
	}
	l.clients = append(l.clients, company)
	if l.cleaner != nil {
		l.cleaner.keep(company)
	}
}

func (l *looker) record(kind, shown string) string {
	if r := (RecordName{Kind: kind, Name: shown}); len([]rune(shown)) >= minName && !slices.Contains(l.records, r) {
		l.records = append(l.records, r)
	}
	return shown
}

func (l *looker) day(t time.Time) string { return t.In(l.zone).Format("2 Jan 2006") }

func (l *looker) moment(t time.Time) string { return t.In(l.zone).Format("Mon 2 Jan 2006, 3:04 PM") }

// today is the asker's day, at its start.
func (l *looker) today() time.Time {
	n := l.now.In(l.zone)
	return time.Date(n.Year(), n.Month(), n.Day(), 0, 0, 0, 0, l.zone)
}

// facts are "Label: value" of what is there, joined; pairs of label and value.
func facts(pairs ...string) string {
	var out []string
	for i := 0; i+1 < len(pairs); i += 2 {
		switch {
		case pairs[i+1] == "":
		case pairs[i] == "":
			out = append(out, pairs[i+1])
		default:
			out = append(out, pairs[i]+": "+pairs[i+1])
		}
	}
	return strings.Join(out, "; ")
}

// plain is a value of HyPlug's own in words: "on_hold" is "on hold".
func plain[T ~string](v T) string { return strings.ReplaceAll(string(v), "_", " ") }

// given is a nullable text, "" when there is none.
func given[T ~string](n nullable.Nullable[T]) string {
	return strings.TrimSpace(string(n.GetOrEmpty()))
}

// money is "MYR 8,000" ("MYR 8,000.50" with its cents), "" when none is saved.
func money[C ~string](currency C, amount string) string {
	if amount = strings.TrimSpace(amount); amount == "" {
		return ""
	}
	whole, cents, _ := strings.Cut(amount, ".")
	minus := strings.HasPrefix(whole, "-")
	whole = strings.TrimPrefix(whole, "-")
	var b strings.Builder
	for i, r := range whole {
		if i > 0 && (len(whole)-i)%3 == 0 {
			b.WriteByte(',')
		}
		b.WriteRune(r)
	}
	if strings.Trim(cents, "0") != "" {
		b.WriteString("." + cents)
	}
	out := b.String()
	if minus {
		out = "-" + out
	}
	return strings.TrimSpace(string(currency) + " " + out)
}

// pay is an amount of pay: "MYR 8,000 to 10,000 a month".
func pay(currency api.CurrencyCode, lowest string, most *string, period api.PayPeriod) string {
	out := money(currency, lowest)
	if most != nil && *most != "" && *most != lowest {
		out += " to " + money("", *most)
	}
	return out + " a " + string(period)
}

// moreWords says how many of a list were left out, and how to see them.
func moreWords(shown, total int) string {
	if total <= shown {
		return ""
	}
	return fmt.Sprintf("\n(the first %d of %d; narrow the look-up to see others)", shown, total)
}

// newestOf says so of what was written, of which search: finds the older.
func newestOf(shown, total int) string {
	if total <= shown {
		return ""
	}
	return fmt.Sprintf("\n(the newest %d of %d; search: a word of them finds the older ones)", shown, total)
}

// onlyWords says so of a list that no look-up narrows: "the newest 40 of 57".
func onlyWords(which string, shown, total int) string {
	if total <= shown {
		return ""
	}
	return fmt.Sprintf("\n(the %s %d of %d)", which, shown, total)
}

// companyNamed is the one company a look-up names, by its id, its name or
// the beginning of it; an error that lists them when there are several, or
// those spelt like it when there is none.
func (l *looker) companyNamed(ctx context.Context, name string) (id, called string, err error) {
	if name == "" {
		return "", "", inWords("Say which client: company: their name.")
	}
	if isKind(name, ScreenCompany) {
		var c api.Company
		if err := l.get(ctx, api.PermissionCompaniesRead, "/v1/companies/"+url.PathEscape(name), nil, &c); err != nil {
			return "", "", err
		}
		l.called[name] = l.company(c.Name)
		return c.Id, l.called[name], nil
	}
	var found api.CompanyPage
	if err := l.get(ctx, api.PermissionCompaniesRead, "/v1/companies", url.Values{"q": {name}, "limit": {"50"}}, &found); err != nil {
		return "", "", err
	}
	like, core := []api.CompanySummary{}, coreName(name)
	for _, c := range found.Items {
		if strings.EqualFold(strings.TrimSpace(c.Name), name) {
			return c.Id, l.company(c.Name), nil
		}
		if slices.Equal(coreName(c.Name), core) {
			like = append(like, c)
		}
	}
	if len(like) == 0 {
		like = found.Items
	}
	switch len(like) {
	case 1:
		return like[0].Id, l.company(like[0].Name), nil
	case 0:
		return l.companySpelt(ctx, name)
	}
	names := make([]string, 0, maxListed)
	for _, c := range like[:min(len(like), maxListed)] {
		names = append(names, l.company(c.Name))
	}
	many := howMany(len(like), len(like) == len(found.Items) && given(found.NextCursor) != "")
	return "", "", inWords(fmt.Sprintf("%s companies in HyPlug match %q: %s. Look up the one the recruiter means by its whole name, or ask them which.", many, name, strings.Join(names, "; ")))
}

// companySpelt is the one company of the same name but for its legal form
// ("Sdn Bhd"); an error that lists those spelt like it otherwise.
func (l *looker) companySpelt(ctx context.Context, name string) (id, called string, err error) {
	var like api.CompaniesNamedLike
	if err := l.get(ctx, api.PermissionCompaniesRead, "/v1/companies/named-like", url.Values{"name": {name}}, &like); err != nil {
		return "", "", err
	}
	var names []string
	same := []api.CompanyNamedLike{}
	for _, c := range like.Items {
		names = append(names, l.company(c.Name))
		if c.SameName {
			same = append(same, c)
		}
	}
	switch {
	case len(same) == 1:
		return same[0].Id, l.company(same[0].Name), nil
	case len(names) == 0:
		return "", "", inWords(fmt.Sprintf("No company called %q is in HyPlug, or none the recruiter may see.", name))
	}
	return "", "", inWords(fmt.Sprintf("No company called %q is in HyPlug. Spelt like it: %s.", name, strings.Join(names, "; ")))
}

// labelled is who "Candidate 3" or "Contact 12" is, as the AI writes it.
func (l *looker) labelled(who string) (string, bool) {
	kind, number, ok := strings.Cut(strings.ToLower(strings.TrimSpace(who)), " ")
	if !ok || !isOneOf(kind, "candidate", "contact", "person") {
		return "", false
	}
	n, err := strconv.Atoi(strings.TrimSpace(number))
	if err != nil || n < 1 || n > len(l.labels) {
		return "", false
	}
	return l.labels[n-1], true
}

// someone is the candidate or contact a look-up names, by label, id or name.
func (l *looker) someone(ctx context.Context, who string, candidates, contacts bool) (string, error) {
	if who == "" {
		return "", inWords("Say who: who: their label (Candidate 3, Contact 5) or their name.")
	}
	id, ok := l.labelled(who)
	if !ok && (isKind(who, "candidate") || isKind(who, ScreenContact)) {
		id, ok = who, true
	}
	if ok {
		if isKind(id, ScreenContact) && !contacts || !isKind(id, ScreenContact) && !candidates {
			return "", inWords("That person is a " + map[bool]string{true: "client's contact", false: "candidate"}[isKind(id, ScreenContact)] + ": use the look-up for one.")
		}
		return id, nil
	}
	type hit struct {
		id, name string
		is       func() string
	}
	var exact, like []hit
	more := false
	add := func(id, name string, is func() string) {
		h := hit{id, name, is}
		if strings.EqualFold(strings.Join(strings.Fields(name), " "), strings.Join(strings.Fields(who), " ")) {
			exact = append(exact, h)
		}
		like = append(like, h)
	}
	q := url.Values{"q": {who}, "limit": {"50"}} // the one of that very name may be older than many it is part of
	if candidates && l.p.Can(api.PermissionCandidatesRead) {
		var found api.CandidatePage
		if err := l.get(ctx, api.PermissionCandidatesRead, "/v1/candidates", q, &found); err != nil {
			return "", err
		}
		for _, c := range found.Items {
			add(c.Id, c.FullName, func() string { return "candidate, " + orWords(l.line(given(c.CurrentTitle), 80), "no job title") })
		}
		more = given(found.NextCursor) != ""
	}
	if contacts && l.p.Can(api.PermissionContactsRead) {
		var found api.ContactPage
		if err := l.get(ctx, api.PermissionContactsRead, "/v1/contacts", q, &found); err != nil {
			return "", err
		}
		for _, c := range found.Items {
			add(c.Id, c.FullName, func() string {
				return "contact at " + l.company(c.CompanyName) + ", " + orWords(l.line(given(c.Title), 80), "no job title")
			})
		}
		more = more || given(found.NextCursor) != ""
	}
	if len(exact) > 0 {
		like, more = exact, false
	}
	switch len(like) {
	case 0:
		return "", inWords("No one of that name is in HyPlug, or none the recruiter may see.")
	case 1:
		return like[0].id, nil
	}
	says := make([]string, 0, maxListed)
	for _, h := range like[:min(len(like), maxListed)] { // only these get a label
		says = append(says, l.person(h.id, h.name)+" ("+h.is()+")")
	}
	if n := len(like) - len(says); n > 0 {
		says = append(says, "and others")
	}
	return "", inWords(fmt.Sprintf("%s people match that name: %s. Look up the one the recruiter means by label, or ask which.", howMany(len(like), more), strings.Join(says, "; ")))
}

// colleague is the user a look-up names, by "me" or their name.
func (l *looker) colleague(ctx context.Context, name string) (id, called string, err error) {
	if isOneOf(strings.ToLower(name), "me", "myself", "i", "mine", "recruiter", "the recruiter") {
		return l.p.UserID, "the recruiter who asks", nil
	}
	var users api.UserList
	if err := l.door.Get(ctx, l.p, "/v1/users", nil, &users); err != nil {
		return "", "", err
	}
	var like []api.UserSummary
	for _, u := range users.Items {
		if strings.EqualFold(u.Name, name) {
			return u.Id, u.Name, nil
		}
		if containsWords(words(u.Name), words(name)) {
			like = append(like, u)
		}
	}
	if len(like) == 1 {
		return like[0].Id, like[0].Name, nil
	}
	names := make([]string, 0, len(users.Items))
	for _, u := range users.Items[:min(len(users.Items), 60)] {
		names = append(names, u.Name)
	}
	return "", "", inWords(fmt.Sprintf("No one colleague is called %q. The colleagues: %s.", name, strings.Join(names, ", ")))
}
