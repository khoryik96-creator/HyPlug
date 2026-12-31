package assistant

// Looking up people (1.301.0): candidates by a search or one by one, with
// their pay for someone who may see it, and what was written and sent about
// anyone or anything in HyPlug.

import (
	"context"
	"fmt"
	"net/url"
	"slices"
	"strconv"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

const (
	notesRead   = 20   // notes and emails of one record written out
	noteText    = 1200 // characters of one of them
	repliesRead = 5    // replies under one note written out, the latest
	replyText   = 500  // characters of one of them
	profileText = 600  // characters of one job in a candidate's history
)

func salaryWords(s api.SalaryAmount) string { return pay(s.Currency, s.Amount, nil, s.Period) }

func rangeWords(s api.SalaryRange) string {
	var most *string
	if v, err := s.Max.Get(); err == nil {
		most = &v
	}
	return pay(s.Currency, s.Min, most, s.Period)
}

func noticeWords(n api.NoticePeriod) string {
	unit := string(n.Unit)
	if n.Value != 1 {
		unit += "s"
	}
	return fmt.Sprintf("%d %s", n.Value, unit)
}

func (l *looker) candidateRow(c api.CandidateSummary) string {
	who := l.person(c.Id, c.FullName) // first: their name is taken out of the rest
	at := orWords(l.line(given(c.CurrentTitle), 120), "no job title")
	if co := l.firm(given(c.CurrentCompany)); co != "" {
		at += " at " + co
	}
	var notice, now, wants string
	if n, err := c.NoticePeriod.Get(); err == nil {
		notice = noticeWords(n)
	}
	if s, err := c.CurrentSalary.Get(); err == nil {
		now = salaryWords(s)
	}
	if s, err := c.ExpectedSalary.Get(); err == nil {
		wants = rangeWords(s)
	}
	return "- " + who + ": " + facts("", at, "Lives in", l.line(given(c.Location), 120), "Availability", plain(given(c.Availability)), "Notice", notice,
		"Current pay", now, "Expects", wants, "Tags", l.line(strings.Join(c.Tags, ", "), 200), "Last changed", l.day(c.UpdatedAt))
}

// lookUpCandidate is one candidate in full: profile, pay, the jobs they are
// on and which files are on their page; never how to reach them.
func lookUpCandidate(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	id, err := l.someone(ctx, ask.args["who"], true, false)
	if err != nil {
		return "", err
	}
	var c api.Candidate
	if err := l.get(ctx, api.PermissionCandidatesRead, "/v1/candidates/"+id, nil, &c); err != nil {
		return "", err
	}
	label := l.person(c.Id, c.FullName)
	if err := l.meet(ctx, writtenOn(c)...); err != nil {
		return "", err
	}
	at := orWords(l.line(given(c.CurrentTitle), 120), "no job title")
	if co := l.firm(given(c.CurrentCompany)); co != "" {
		at += " at " + co
	}
	var notice, work string
	if n, err := c.NoticePeriod.Get(); err == nil {
		notice = noticeWords(n)
	}
	if w, err := c.WorkAuthorization.Get(); err == nil {
		work = strings.TrimSpace(plain(w.Status) + " " + plain(given(w.Basis)) + " " + l.line(given(w.Note), 200))
	}
	var b strings.Builder
	b.WriteString(label + ": " + facts("", at, "Lives in", l.line(given(c.Location), 120), "Nationality", given(c.Nationality), "Right to work", work, "Notice", notice,
		"Availability", plain(given(c.Availability)), "Industry", l.line(given(c.Industry), 200), "Specialization", l.line(given(c.Specialization), 200), "Source", plain(given(c.Source)),
		"Owner", orWords(given(c.OwnerName), "nobody"), "", savedWays(string(c.Email.GetOrEmpty()), given(c.Phone), ""), "Tags", l.line(strings.Join(c.Tags, ", "), 300),
		"Skills", l.line(strings.Join(c.Skills, ", "), 800), "Certifications", l.line(strings.Join(c.Certifications, ", "), 300), "In HyPlug since", l.day(c.CreatedAt), "Last changed", l.day(c.UpdatedAt)))
	b.WriteString("\n" + l.compensation(c))
	for _, w := range c.Experience[:min(len(c.Experience), 12)] {
		to := given(w.EndDate)
		if w.Current {
			to = "now"
		}
		b.WriteString("\n- Worked: " + facts("", l.line(given(w.Title), 120), "At", l.firm(given(w.Company)), "", strings.Trim(given(w.StartDate)+" to "+to, " "), "", l.line(given(w.Description), profileText)))
	}
	for _, e := range c.Education[:min(len(c.Education), 6)] {
		year := ""
		if y, err := e.EndYear.Get(); err == nil {
			year = strconv.Itoa(y)
		}
		b.WriteString("\n- Studied: " + facts("", l.line(given(e.Qualification), 160), "At", l.line(given(e.Institution), 160), "", year))
	}
	jobs, err := l.jobsOfCandidate(ctx, id)
	if err != nil {
		return "", err
	}
	files, err := l.filesOf(ctx, id)
	return b.String() + jobs + files, err
}

// filesOf says which files a candidate's page has: their kind, length and
// day, not what they are called, since most are named after the candidate.
func (l *looker) filesOf(ctx context.Context, id string) (string, error) {
	if !l.p.Can(api.PermissionDocumentsRead) {
		return "", nil
	}
	var on api.DocumentList
	if err := l.get(ctx, api.PermissionDocumentsRead, "/v1/candidates/"+id+"/documents", nil, &on); err != nil {
		return "", err
	}
	if len(on.Items) == 0 {
		return "\nNo CV or other file on their page.", nil
	}
	out := fmt.Sprintf("\nFiles on their page: %d", len(on.Items))
	for _, d := range on.Items[:min(len(on.Items), 10)] {
		main, pages := "", ""
		if d.Main {
			main = "their main CV"
		}
		if n, err := d.PageCount.Get(); err == nil {
			pages = strconv.Itoa(n)
		}
		out += "\n- " + facts("", orWords(fileWords[d.Source], plain(d.Source)), "", main, "Pages", pages, "Added", l.day(d.CreatedAt))
	}
	return out + onlyWords("newest", 10, len(on.Items)), nil
}

// fileWords are the kinds of files on a candidate's page.
var fileWords = map[api.DocumentSource]string{
	api.DocumentSourceOriginal: "Their own CV", api.DocumentSourceFormatted: "A CV formatted for clients", api.DocumentSourceJobstreet: "A CV from JobStreet",
	api.DocumentSourceLinkedin: "A profile from LinkedIn", api.DocumentSourceOther: "Another file",
}

// writtenOn are the texts on a candidate's profile that may name others.
func writtenOn(c api.Candidate) []string {
	var out []string
	for _, w := range c.Experience[:min(len(c.Experience), 12)] {
		out = append(out, clipRunes(given(w.Description), profileText))
	}
	if w, err := c.WorkAuthorization.Get(); err == nil {
		out = append(out, given(w.Note))
	}
	if pays, err := c.Compensation.Get(); err == nil {
		out = append(out, given(pays.SalaryNotes))
		if s, err := pays.CurrentSalary.Get(); err == nil {
			out = append(out, deref(s.Breakdown), deref(s.Description))
		}
		if s, err := pays.ExpectedSalary.Get(); err == nil {
			out = append(out, deref(s.Description))
		}
	}
	return out
}

// compensation is a candidate's pay, or that the recruiter may not see it.
func (l *looker) compensation(c api.Candidate) string {
	if !l.p.Can(api.PermissionCandidatesCompensationRead) {
		return "Their pay: not shown to the recruiter's role."
	}
	l.needs[api.PermissionCandidatesCompensationRead] = true
	pays, err := c.Compensation.Get()
	if err != nil {
		return "Their pay: nothing saved."
	}
	var now, wants string
	if s, err := pays.CurrentSalary.Get(); err == nil {
		now = facts("", salaryWords(s), "", l.line(deref(s.Breakdown), 400), "", l.line(deref(s.Description), 400))
	}
	if s, err := pays.ExpectedSalary.Get(); err == nil {
		wants = facts("", rangeWords(s), "", l.line(deref(s.Description), 400))
	}
	return "Their pay: " + orWords(facts("Now", now, "Expects", wants, "Notes", l.line(given(pays.SalaryNotes), 800)), "nothing saved.")
}

func (l *looker) jobsOfCandidate(ctx context.Context, id string) (string, error) {
	if !l.p.Can(api.PermissionPipelineRead) {
		return "", nil
	}
	var on api.ApplicationList
	if err := l.get(ctx, api.PermissionPipelineRead, "/v1/candidates/"+id+"/applications", url.Values{"limit": {"50"}}, &on); err != nil {
		return "", err
	}
	if len(on.Items) == 0 {
		return "\nOn no job in HyPlug.", nil
	}
	notes := make([]string, len(on.Items))
	for i, a := range on.Items {
		notes[i] = given(a.ReasonNote)
	}
	if err := l.meet(ctx, notes...); err != nil {
		return "", err
	}
	out := ""
	for _, a := range on.Items {
		out += "\n- On the job: " + facts("", l.job(a.JobTitle), "At", l.company(a.CompanyName), "Stage", stageWord(string(a.Stage), stepOf(a)), "Since", l.day(a.StageChangedAt),
			"Why closed", strings.TrimSpace(plain(given(a.Reason))+" "+l.line(given(a.ReasonNote), 300)))
	}
	return out, nil
}

func stepOf(a api.Application) *string {
	if s := given(a.Step); s != "" {
		return &s
	}
	return nil
}

// lookedAt is what a look-up of notes or history is about.
type lookedAt struct{ kind, id, called string }

// about finds the candidate, contact, client or job a look-up names.
func (l *looker) about(ctx context.Context, ask lookUpAsk) (lookedAt, error) {
	if ask.args["job"] != "" {
		j, err := l.jobNamed(ctx, ask)
		return lookedAt{ScreenJob, j.Id, "the job " + l.job(j.Title)}, err
	}
	if ask.args["who"] == "" && ask.args["company"] != "" {
		id, name, err := l.companyNamed(ctx, ask.args["company"])
		return lookedAt{ScreenCompany, id, name}, err
	}
	id, err := l.someone(ctx, ask.args["who"], true, true)
	if err != nil {
		return lookedAt{}, err
	}
	kind := "candidate"
	if isKind(id, ScreenContact) {
		kind = ScreenContact
	}
	if err := l.nameOf(ctx, kind, id); err != nil {
		return lookedAt{}, err
	}
	return lookedAt{kind, id, l.labels.of(id)}, nil
}

// nameOf reads a person as the recruiter may see them now, so that their name
// is taken out of what is written about them. An error when they may not:
// their label can be from before the recruiter's role changed.
func (l *looker) nameOf(ctx context.Context, kind, id string) error {
	if kind == ScreenContact {
		var c api.Contact
		if err := l.get(ctx, api.PermissionContactsRead, "/v1/contacts/"+id, nil, &c); err != nil {
			return err
		}
		l.person(id, c.FullName)
		return nil
	}
	var c api.Candidate
	if err := l.get(ctx, api.PermissionCandidatesRead, "/v1/candidates/"+id, nil, &c); err != nil {
		return err
	}
	l.person(id, c.FullName)
	return nil
}

// lookUpNotes are the notes and calls written on a record's page, newest
// first, each with what colleagues last replied under it, as the page shows
// them to the recruiter.
func lookUpNotes(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	of, err := l.about(ctx, ask)
	if err != nil {
		return "", err
	}
	var notes api.NoteList
	if err := l.get(ctx, api.PermissionNotesRead, "/v1/notes", url.Values{"subjectType": {of.kind}, "subjectId": {of.id}}, &notes); err != nil {
		return "", err
	}
	all, search := notes.Items, ask.args["search"]
	want := words(search)
	if len(want) > 0 {
		all = slices.DeleteFunc(slices.Clone(all), func(n api.Note) bool {
			text := whatItSays(n)
			for _, r := range repliesOf(n) {
				text += "\n" + r.Body
			}
			return !beginWords(text, want)
		})
	}
	shown := all[:min(len(all), notesRead)]
	texts := make([]string, len(shown))
	met := []string{search}
	for i, n := range shown {
		texts[i] = clipRunes(whatItSays(n), noteText)
		met = append(met, texts[i])
		for _, r := range repliesShown(repliesOf(n), want) {
			met = append(met, clipRunes(r.Body, replyText))
		}
	}
	if err := l.meet(ctx, met...); err != nil {
		return "", err
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Notes and calls on %s: %s%s", of.called, howMany(len(notes.Items), len(notes.Items) >= notesAtOnce), l.withIt(search, len(all)))
	if notes.HiddenSensitive > 0 {
		fmt.Fprintf(&b, ", and %d marked sensitive that the recruiter may not read", notes.HiddenSensitive)
	}
	b.WriteString(".")
	for i, n := range shown {
		if n.Sensitive {
			l.needs[api.PermissionNotesSensitiveRead] = true
		}
		kind := noteWords[string(n.Kind)]
		if n.Kind == api.NoteKindTranscript { // it says someone's pay: read only by who may see it
			l.needs[api.PermissionCandidatesCompensationRead] = true
			kind = "What was said on a call"
		}
		if n.Outcome != nil {
			kind += " (" + outcomeWords[string(*n.Outcome)] + ")"
		}
		if n.JobBrief != nil && *n.JobBrief {
			kind += ", tagged Job brief"
		}
		b.WriteString("\n- " + facts("", l.day(n.CreatedAt), "", orWords(kind, "Note"), "By", n.AuthorName) + ": " + l.line(texts[i], noteText))
		b.WriteString(l.replies(repliesOf(n), want))
	}
	return b.String() + newestOf(notesRead, len(all)), nil
}

// replies are the replies under a note that are written out, oldest first,
// each on its own line under the note's.
func (l *looker) replies(all []api.NoteReply, want []string) string {
	var b strings.Builder
	if shown := repliesShown(all, want); len(shown) < len(all) {
		which := "\n  (the latest %d of %d replies)"
		if shown[0].Id != all[len(all)-len(shown)].Id {
			which = "\n  (%d of its %d replies, with what was searched for)"
		}
		fmt.Fprintf(&b, which, len(shown), len(all))
		all = shown
	}
	for _, r := range all {
		b.WriteString("\n  " + facts("Reply", l.day(r.CreatedAt), "By", r.AuthorName) + ": " + l.line(r.Body, replyText))
	}
	return b.String()
}

// repliesOf are the replies under a note, oldest first.
func repliesOf(n api.Note) []api.NoteReply {
	if n.Replies == nil {
		return nil
	}
	return *n.Replies
}

// repliesShown are those of a note's replies that are written out: the latest,
// or the latest of those with the words searched for when some have them.
func repliesShown(all []api.NoteReply, want []string) []api.NoteReply {
	if len(all) > repliesRead && len(want) > 0 {
		if with := slices.DeleteFunc(slices.Clone(all), func(r api.NoteReply) bool { return !beginWords(r.Body, want) }); len(with) > 0 {
			all = with
		}
	}
	return all[max(0, len(all)-repliesRead):]
}

// withIt says how many of what was written have the words searched for.
func (l *looker) withIt(search string, n int) string {
	if search == "" {
		return ""
	}
	return fmt.Sprintf("; with %q in them: %d", l.line(search, 80), n)
}

// callHeadings are the parts of a call's summary, in words.
var callHeadings = map[api.CallSummaryHeading]string{
	api.CallSummaryHeadingSituation: "Situation", api.CallSummaryHeadingWants: "What they want", api.CallSummaryHeadingAvailability: "Notice",
	api.CallSummaryHeadingConcerns: "Concerns", api.CallSummaryHeadingNextSteps: "Next steps",
}

// whatItSays is a note's text; a whole call as recorded has its summary first,
// since it is longer than what is given of a note.
func whatItSays(n api.Note) string {
	if n.Kind != api.NoteKindTranscript || n.Summary == nil {
		return n.Body
	}
	said := ""
	for _, s := range n.Summary.Sections {
		said += orWords(callHeadings[s.Heading], plain(s.Heading)) + ": " + strings.Join(s.Points, "; ") + ". "
	}
	if said != "" {
		said = "In short: " + said + "The call began: "
	}
	return said + n.Body
}

// lookUpEmails are the emails HyPlug sent to a candidate or contact.
func lookUpEmails(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	id, err := l.someone(ctx, ask.args["who"], true, true)
	if err != nil {
		return "", err
	}
	kind, q := "candidate", url.Values{"candidateId": {id}}
	if isKind(id, ScreenContact) {
		kind, q = ScreenContact, url.Values{"contactId": {id}}
	}
	if err := l.nameOf(ctx, kind, id); err != nil {
		return "", err
	}
	var sent api.EmailList
	if err := l.get(ctx, api.PermissionEmailsRead, "/v1/emails", q, &sent); err != nil {
		return "", err
	}
	all, search := sent.Items, ask.args["search"]
	if want := words(search); len(want) > 0 {
		all = slices.DeleteFunc(slices.Clone(all), func(e api.Email) bool { return !beginWords(e.Subject+" "+e.Body, want) })
	}
	shown := all[:min(len(all), notesRead)]
	texts := []string{search}
	for _, e := range shown {
		texts = append(texts, e.Subject, clipRunes(e.Body, noteText))
	}
	if err := l.meet(ctx, texts...); err != nil {
		return "", err
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Emails to %s from HyPlug: %s%s.", l.labels.of(id), howMany(len(sent.Items), len(sent.Items) >= emailsAtOnce), l.withIt(search, len(all)))
	for _, e := range shown {
		if e.Salary { // shown to them: the page hides it from a role that may not see pay
			l.needs[api.PermissionCandidatesCompensationRead] = true
		}
		b.WriteString("\n- " + facts("", l.moment(e.CreatedAt), "", plain(e.Status), "By", e.SentByName, "Subject", l.line(e.Subject, 200)) + ": " + l.line(e.Body, noteText))
	}
	return b.String() + newestOf(notesRead, len(all)), nil
}

// lookUpHistory is who changed what on a record, newest first.
func lookUpHistory(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	of, err := l.about(ctx, ask)
	if err != nil {
		return "", err
	}
	var h api.ActivityList
	if err := l.get(ctx, api.PermissionNotesActivityRead, "/v1/activity", url.Values{"entityType": {of.kind}, "entityId": {of.id}}, &h); err != nil {
		return "", err
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Changes to %s: %d.", of.called, len(h.Items))
	for _, a := range h.Items[:min(len(h.Items), 2*notesRead)] {
		b.WriteString("\n- " + facts("", l.moment(a.At), "", strings.NewReplacer(".", " ", "_", " ").Replace(a.Action), "By", a.ActorName))
	}
	return b.String() + onlyWords("newest", 2*notesRead, len(h.Items)), nil
}
