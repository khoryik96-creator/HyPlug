package assistant

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// someDoor answers what is read with the one of these that has the type asked
// for, or an error among them.
type someDoor []any

func (d someDoor) Get(_ context.Context, _ authz.Principal, _ string, _ url.Values, into any) error {
	for _, v := range d {
		if err, ok := v.(error); ok {
			return err
		}
		if reflect.TypeOf(v) == reflect.TypeOf(into).Elem() {
			reflect.ValueOf(into).Elem().Set(reflect.ValueOf(v))
			return nil
		}
	}
	return apperr.NotFound("record")
}

func (d someDoor) Search(ctx context.Context, p authz.Principal, path string, _, into any) error {
	return d.Get(ctx, p, path, nil, into)
}

func (someDoor) Counts(context.Context, authz.Principal, string, any) ([]int, error) {
	return nil, nil
}

// lookerFor reads through door as Farah Aziz, in a chat that knows Siti
// Aisyah and Mei Tan.
func lookerFor(role api.Role, door Door) *looker {
	return &looker{door: door, p: authz.NewPrincipal("t", "user_1", "", "Farah Aziz", role), now: time.Date(2026, 12, 30, 4, 0, 0, 0, time.UTC), zone: time.UTC,
		labels: Labels{siti, meiTan}, names: map[string]string{siti: "Siti Aisyah", meiTan: "Mei Tan"}, called: map[string]string{}, needs: map[api.Permission]bool{}}
}

func TestALookUpIsReadHoweverTheAIWritesIt(t *testing.T) {
	for line, want := range map[string]string{
		"contacts | company: Northwind Trading":                "contacts company=Northwind Trading",
		"contacts | Northwind Trading":                         "contacts company=Northwind Trading",
		"Contact | name: Mei Tan":                              "contact who=Mei Tan",
		"job | role: Finance Manager | client: “Northwind”":    "job company=Northwind job=Finance Manager",
		"jobs | status: open | recruiter: me":                  "jobs owner=me status=open",
		"jobs | search: accountant | location: Penang":         "jobs job=accountant place=Penang",
		"contacts | role: HR | client: Northwind":              "contacts company=Northwind role=HR",
		"candidates | skills: Python, SQL | city: Penang":      "candidates place=Penang skill=Python, SQL",
		"candidates | company: Northwind | title: Engineer":    "candidates search=Northwind Engineer",
		"candidates | role: Engineer | skill: SQL | skill: Go": "candidates search=Engineer skill=SQL, Go",
		`candidates | cv: "night shift"`:                       `candidates cv="night shift"`,
		`candidates | cv: "night shift" OR "shift lead"`:       `candidates cv="night shift" OR "shift lead"`,
		"candidates | job: Finance Manager":                    "candidates job=Finance Manager", // on that job: it takes none, and says so
		"leads | company: Contoh | town: Ipoh":                 "leads place=Ipoh search=Contoh",
		"benefit | Northwind":                                  "benefits company=Northwind",
		"client | Goh & Lim: Contoh":                           "client company=Goh & Lim: Contoh",
		"placements | company: | owner: me | since:2026-01-31": "placements from=2026-01-31 owner=me",
		"weather | in: Penang":                                 "",
		"":                                                     "",
	} {
		ask, ok := readLookUp(line)
		got := ""
		if ok {
			got = ask.of.name
			for _, key := range slices.Sorted(keysOf(ask.args)) {
				got += " " + key + "=" + ask.args[key]
			}
		}
		assert.Equal(t, want, got, line)
	}
}

func keysOf(m map[string]string) func(func(string) bool) {
	return func(yield func(string) bool) {
		for k := range m {
			if !yield(k) {
				return
			}
		}
	}
}

func TestAmountsInWords(t *testing.T) {
	for amount, want := range map[string]string{"30000.00": "MYR 30,000", "8500.50": "MYR 8,500.50", "950": "MYR 950", "-1234567.00": "MYR -1,234,567", " ": ""} {
		assert.Equal(t, want, money("MYR", amount), amount)
	}
	most, same := "10000.00", "8000"
	assert.Equal(t, "SGD 8,000 to 10,000 a month", pay("SGD", "8000", &most, "month"))
	assert.Equal(t, "SGD 8,000 a year", pay("SGD", "8000", &same, "year"))
	assert.Equal(t, "SGD 8,000 a day", pay("SGD", "8000", nil, "day"))
}

// A list as long as one request gives may go on: Bola is told so, never that
// this is all there is.
func TestAListAsLongAsOneRequestGivesMayGoOn(t *testing.T) {
	day := openapi_types.Date{Time: time.Date(2027, 1, 4, 0, 0, 0, 0, time.UTC)}
	placed := make([]api.Placement, 500)
	for i := range placed {
		placed[i] = api.Placement{Id: "plc_" + time.Duration(i).String(), StartDate: day, RecruiterId: nullable.NewNullableWithValue("user_1"), Status: "active"}
	}
	door := someDoor{
		api.OfferList{Items: make([]api.Offer, 500)}, api.NoteList{Items: make([]api.Note, 500)}, api.EmailList{Items: make([]api.Email, 200)},
		api.PlacementList{Items: placed, Total: 640}, api.AttachmentCounts{}, api.Candidate{Id: siti, FullName: "Siti Aisyah"},
	}
	for line, want := range map[string]string{
		"offers":                   "Offers: 500 among the newest 500 made.",
		"notes | who: Candidate 1": "Notes and calls on Candidate 1: more than 500.",
		"emails | Candidate 1":     "Emails to Candidate 1 from HyPlug: more than 200.",
		"placements":               "Placements: 640.",
		"placements | owner: me":   "Placements: 500 among the newest 500 of 640 (from and to, days, find the others).", // one day's alone fill the list
	} {
		got := lookerFor(api.RoleOwner, door).read(t.Context(), line)
		first, _, _ := strings.Cut(got, "\n")
		assert.True(t, strings.HasPrefix(first, want), "%s: %s", line, first)
	}
}

// Notes and emails are searched for a word of them, of all there are and not
// only of the newest written out.
func TestNotesAndEmailsAreSearched(t *testing.T) {
	notes, emails := make([]api.Note, 40), make([]api.Email, 40)
	for i := range notes {
		notes[i] = api.Note{Kind: api.NoteKindGeneral, Body: "Likes tea", AuthorName: "Farah Aziz"}
		emails[i] = api.Email{Subject: "Hello", Body: "Coffee?", SentByName: "Farah Aziz"}
	}
	notes[33].Body, emails[38].Subject = "She holds a forklift licence.", "Your forklift licence"
	door := someDoor{api.NoteList{Items: notes}, api.EmailList{Items: emails}, api.Candidate{Id: siti, FullName: "Siti Aisyah"}}
	read := func(line string) string { return lookerFor(api.RoleOwner, door).read(t.Context(), line) }

	assert.Equal(t, "Notes and calls on Candidate 1: 40; with \"Forklift licences\" in them: 0.", read("notes | who: Candidate 1 | search: Forklift licences"))
	got := read("notes | who: Candidate 1 | search: licence forklift")
	assert.Contains(t, got, "Notes and calls on Candidate 1: 40; with \"licence forklift\" in them: 1.\n")
	assert.Contains(t, got, "She holds a forklift licence.")
	got = read("emails | who: Candidate 1 | search: forklift")
	assert.Contains(t, got, "Emails to Candidate 1 from HyPlug: 40; with \"forklift\" in them: 1.\n")
	assert.Contains(t, got, "Subject: Your forklift licence")

	notes[7].Body = "Knows Mei Tan from school."
	got = read("notes | who: Candidate 1 | search: Contact 2")
	assert.Contains(t, got, "Notes and calls on Candidate 1: 40; with \"Contact 2\" in them: 1.\n", "by the name behind the label")
	assert.Contains(t, got, "Knows Contact 2 from school.")

	got = read("notes | who: Candidate 1")
	assert.True(t, strings.HasPrefix(got, "Notes and calls on Candidate 1: 40.\n"), got)
	assert.True(t, strings.HasSuffix(got, "\n(the newest 20 of 40; search: a word of them finds the older ones)"), got)
}

// A list that no look-up narrows does not send the AI looking for a way.
func TestAListThatCannotBeNarrowedSaysOnlyWhichOfItAreGiven(t *testing.T) {
	door := someDoor{api.ActivityList{Items: make([]api.ActivityEntry, 57)}, api.TaskList{Items: make([]api.Task, 80)}, api.FolderList{Items: make([]api.Folder, 60)},
		api.Forecast{Lines: make([]api.ForecastLine, 31)}, api.Candidate{Id: siti, FullName: "Siti Aisyah"}}
	for line, end := range map[string]string{
		"history | who: Candidate 1": "\n(the newest 40 of 57)", "tasks": "\n(the first 50 of 80)", "folders | type: contact": "\n(the first 50 of 60)", "forecast": "\n(the largest 25 of 31)",
	} {
		assert.True(t, strings.HasSuffix(lookerFor(api.RoleOwner, door).read(t.Context(), line), end), line)
	}
}

// Several people of a name are counted as many as they are, and only those
// told of get a label; the one of that very name is found behind them.
func TestSeveralPeopleOfANameAreCounted(t *testing.T) {
	people := make([]api.CandidateSummary, 12)
	for i := range people {
		people[i] = api.CandidateSummary{Id: fmt.Sprintf("cand_%026d", i), FullName: "Aina Yusof " + string(rune('A'+i))}
	}
	l := lookerFor(api.RoleOwner, someDoor{api.CandidatePage{Items: people}, api.ContactPage{}})
	got := l.read(t.Context(), "candidate | who: Aina")
	assert.True(t, strings.HasPrefix(got, "12 people match that name: Candidate 3 (candidate, no job title); "), got)
	assert.Contains(t, got, "; Candidate 12 (candidate, no job title); and others. ")
	assert.Len(t, l.labels, 12)
	l = lookerFor(api.RoleOwner, someDoor{api.CandidatePage{Items: people, NextCursor: nullable.NewNullableWithValue("on")}, api.ContactPage{}})
	assert.True(t, strings.HasPrefix(l.read(t.Context(), "candidate | who: Aina"), "more than 12 people match that name: "))

	people[11].FullName = "Aina Yusof"
	l = lookerFor(api.RoleOwner, someDoor{api.CandidatePage{Items: people}, api.ContactPage{}, api.Candidate{Id: people[11].Id, FullName: "Aina Yusof"}, api.ApplicationList{}, api.DocumentList{}})
	assert.Contains(t, l.read(t.Context(), "candidate | who: aina yusof"), "Candidate 3: no job title")
	assert.Equal(t, people[11].Id, l.labels[2])
}

// Which files a candidate's page has, not what they are called: most are
// named after the candidate, in ways no search for a name finds.
func TestACandidatesFilesAreNamedByTheirKind(t *testing.T) {
	door := someDoor{api.Candidate{Id: siti, FullName: "Siti Aisyah"}, api.ApplicationList{}, api.DocumentList{Items: []api.Document{
		{FileName: "SitiAisyah-CV.pdf", Source: api.DocumentSourceOriginal, Main: true, PageCount: nullable.NewNullableWithValue(3)}, {FileName: "CV_siti.docx", Source: api.DocumentSourceFormatted}}}}
	l := lookerFor(api.RoleOwner, door)
	got := l.read(t.Context(), "candidate | who: Candidate 1")
	assert.Contains(t, got, "\nFiles on their page: 2\n- Their own CV; their main CV; Pages: 3; Added: ")
	assert.Contains(t, got, "\n- A CV formatted for clients; Added: ")
	assert.NotContains(t, strings.ToLower(got), "siti")
	assert.Contains(t, l.needed(), "documents:read")
}

// What an answer is made of decides who may read it later: an email that
// says someone's pay is not for a role that sees none.
func TestAnEmailThatSaysPayNeedsTheRightToSeeIt(t *testing.T) {
	for _, says := range []bool{true, false} {
		l := lookerFor(api.RoleOwner, someDoor{api.Candidate{Id: siti, FullName: "Siti Aisyah"}, api.EmailList{Items: []api.Email{{Subject: "Your offer", Body: "MYR 8,250 a month", Salary: says}}}})
		assert.Contains(t, l.read(t.Context(), "emails | who: Candidate 1"), "Subject: Your offer: MYR 8,250 a month")
		assert.Equal(t, says, slices.Contains(l.needed(), "candidates.compensation:read"))
		assert.Contains(t, l.needed(), "emails:read")
		assert.Contains(t, l.needed(), "candidates:read")
	}
}

// A whole call as recorded is long: its summary comes first. It says pay, so
// an answer made from it is only for who may read both.
func TestARecordedCallIsReadByItsSummaryFirst(t *testing.T) {
	call := api.Note{Kind: api.NoteKindTranscript, Sensitive: true, AuthorName: "Farah Aziz", Body: "Hello Siti Aisyah, how are you?", Summary: &api.CallSummary{Status: api.CallSummaryStatusDone, Sections: []api.CallSummarySection{
		{Heading: api.CallSummaryHeadingWants, Points: []string{"MYR 9,000 a month", "a team to lead"}}, {Heading: api.CallSummaryHeadingNextSteps, Points: []string{"Mei Tan calls on Friday"}},
	}}}
	read := func(notes ...api.Note) (string, []string) {
		l := lookerFor(api.RoleOwner, someDoor{api.NoteList{Items: notes}, api.Candidate{Id: siti, FullName: "Siti Aisyah"}})
		return l.read(t.Context(), "notes | who: Candidate 1"), l.needed()
	}
	said, needs := read(call)
	assert.Contains(t, said, "What was said on a call; By: Farah Aziz: In short: What they want: MYR 9,000 a month; a team to lead. Next steps: Contact 2 calls on Friday. The call began: Hello Candidate 1, how are you?")
	assert.Equal(t, []string{"candidates.compensation:read", "candidates:read", "notes.sensitive:read", "notes:read"}, slices.Sorted(slices.Values(needs)))

	call.Summary = nil // the AI was off
	said, _ = read(call)
	assert.Contains(t, said, "By: Farah Aziz: Hello Candidate 1, how are you?")
	said, needs = read(api.Note{Kind: api.NoteKindGeneral, Body: "Likes tea", AuthorName: "Farah Aziz"})
	assert.Contains(t, said, "Likes tea")
	assert.NotContains(t, needs, "candidates.compensation:read")
	assert.NotContains(t, needs, "notes.sensitive:read")
}

// A look-up that gives nothing says why in words the AI can pass on, and
// never what went wrong inside HyPlug.
func TestALookUpThatGivesNothingSaysWhy(t *testing.T) {
	invalid := apperr.New(api.ErrorCodeVALIDATIONFAILED, "Some fields are not valid.").WithDetail("fields", []any{map[string]any{"field": "from", "message": "a range covers at most a year"}})
	for _, c := range []struct {
		err        error
		line, want string
	}{
		{apperr.New(api.ErrorCodeFORBIDDEN, "no"), "client | Northwind", lookUpNoRights},
		{apperr.NotFound("company"), "client | " + contoh, "Not in HyPlug, or not the recruiter's to see."},
		{invalid, "performance", "HyPlug did not understand this look-up (from: a range covers at most a year)."},
		{errors.New("db down: 8250"), "placements | company: Northwind", "This could not be read just now: say so, and that asking again may help."},
		{errors.New("db down: 8250"), "contacts | company: Northwind", "This could not be read just now: say so, and that asking again may help."},
		{nil, "weather", `There is no such look-up. Those there are stand under "What you can look up in HyPlug".`},
		{nil, "placements | from: last week", `Write days as YYYY-MM-DD (from was "last week").`},
		{nil, "interviews | from: 2026-12-02 | to: 2026-12-01", `The day after "to" is before the one after "from".`},
		{nil, "offers | status: lost", `"lost" is no status HyPlug knows. Those there are: draft, pending_approval, approved, sent, accepted, declined, withdrawn.`},
		{nil, "contact | who: Candidate 1", "That person is a candidate: use the look-up for one."},
		{nil, "candidate | who: Contact 2", "That person is a client's contact: use the look-up for one."},
		{nil, "candidate", "Say who: who: their label (Candidate 3, Contact 5) or their name."},
	} {
		door := someDoor{}
		if c.err != nil {
			door = someDoor{c.err}
		}
		assert.Equal(t, c.want, lookerFor(api.RoleOwner, door).read(t.Context(), c.line), c.line)
	}
	assert.Equal(t, lookUpNoRights, lookerFor(api.RoleSourcer, someDoor{}).read(t.Context(), "forecast"), "not even asked of HyPlug")
}

// Asked for the interviews from March on, or up to last month, with no other
// day said, Bola was told that its days were the wrong way round: the usual
// days, which are about today, were on the other side.
func TestALookUpWithOneDayGoesOnFromItOrUpToIt(t *testing.T) {
	door := someDoor{api.InterviewList{}, api.CalendarEventList{}, api.ActivityReport{}, api.Report{}}
	for line, want := range map[string]string{
		"interviews":                            "Interviews from 30 Dec 2026 to 13 Jan 2027: 0.",
		"interviews | from: 2027-03-01":         "Interviews from 1 Mar 2027 to 15 Mar 2027: 0.",
		"interviews | to: 2026-12-11":           "Interviews from 27 Nov 2026 to 11 Dec 2026: 0.",
		"interviews | from: 2027-01-04":         "Interviews from 4 Jan 2027 to 13 Jan 2027: 0.",
		"calendar | from: 2027-02-01":           "On the recruiter's calendar from 1 Feb 2027 to 7 Feb 2027: 0.",
		"performance | to: 2026-11-30":          "What each did, 1 Nov 2026 to 30 Nov 2026 (",
		"performance | from: 2026-11-16":        "What each did, 16 Nov 2026 to 30 Dec 2026 (",
		"report | to: 2026-06-30":               "The agency's report, 1 Apr 2026 to 30 Jun 2026.\n",
		"calendar | from:2027-02-01 | to: \"\"": "On the recruiter's calendar from 1 Feb 2027 to 7 Feb 2027: 0.",
	} {
		got := lookerFor(api.RoleOwner, door).read(t.Context(), line)
		assert.True(t, strings.HasPrefix(got, want), "%s: %s", line, got)
	}
}

// noCompanies answers all but what is asked of the companies.
type noCompanies struct{ Door }

func (d noCompanies) Get(ctx context.Context, p authz.Principal, path string, query url.Values, into any) error {
	if strings.HasPrefix(path, "/v1/companies") {
		return errors.New("db down")
	}
	return d.Door.Get(ctx, p, path, query, into)
}

// When the client asked about cannot be found just now, nobody else's records
// are given in its place.
func TestALookUpForOneClientNeverGivesAllClients(t *testing.T) {
	door := noCompanies{someDoor{api.PlacementList{Total: 3}, api.OfferList{}, api.JobOrderPage{}, api.ContactPage{}}}
	for _, name := range []string{"placements", "offers", "jobs", "contacts"} {
		assert.Equal(t, "This could not be read just now: say so, and that asking again may help.", lookerFor(api.RoleOwner, door).read(t.Context(), name+" | company: Northwind"), name)
	}
	assert.Contains(t, lookerFor(api.RoleOwner, door).read(t.Context(), "placements"), "Placements: 3.")
}

// Of all the offers read, those of other clients are not told of: nor are
// they noted for the guard against exports, which has room for some hundreds.
func TestOnlyTheClientAskedAboutIsNotedAmongTheOffers(t *testing.T) {
	door := someDoor{api.Company{Id: contoh, Name: "Contoh Berhad"}, api.OfferList{Items: []api.Offer{
		{CompanyName: "Harmoni Foods", JobTitle: "Chef"}, {CompanyName: "Contoh  Berhad", JobTitle: "Accountant"}}}}
	l := lookerFor(api.RoleOwner, door)
	assert.Contains(t, l.read(t.Context(), "offers | company: "+contoh), "Offers: 1.")
	assert.Equal(t, []RecordName{{Kind: "company", Name: "Contoh Berhad"}, {Kind: "job", Name: "Accountant"}}, l.records)
}

// All that is looked up at once stays within bounds, each thing once.
func TestWhatIsLookedUpAtOnceIsBounded(t *testing.T) {
	long := api.NoteList{Items: slices.Repeat([]api.Note{{Kind: "general", Body: strings.Repeat("They open a depot. ", 100), AuthorName: "Farah Aziz"}}, 20)}
	door := someDoor{long, api.Candidate{Id: siti, FullName: "Siti Aisyah"}, api.Contact{Id: meiTan, FullName: "Mei Tan"}, api.Company{Id: contoh, Name: "Contoh Berhad"}}
	got := lookerFor(api.RoleOwner, door).readAll(t.Context(), []string{"notes | who: Candidate 1", "Notes | who:  Candidate 1", "notes | who: Contact 2", "notes | company: " + contoh, "notes | who: " + siti, "weather"})
	titles, all := []string{}, 0
	for _, s := range got {
		titles = append(titles, s.Title)
		all += len(s.Text)
		assert.LessOrEqual(t, len(s.Text), lookUpChars+100, s.Title)
	}
	assert.Equal(t, []string{"Looked up: notes | who: Candidate 1", "Looked up: notes | who: Contact 2", "Looked up: notes | company: Contoh Berhad", "Looked up: notes | who: Candidate 1", "Looked up: weather"}, titles)
	assert.LessOrEqual(t, all, lookUpsChars+1500)
	assert.True(t, strings.HasSuffix(got[0].Text, "\n(cut here: there is more in HyPlug)"), "says that it was cut")
}

// The bounds are of characters: a text in Chinese is not cut three times as
// early as one in English.
func TestTheBoundsCountCharacters(t *testing.T) {
	door := someDoor{api.NoteList{Items: slices.Repeat([]api.Note{{Kind: "general", Body: strings.Repeat("他們明年開新倉庫。", 130), AuthorName: "Farah Aziz"}}, 20)}, api.Candidate{Id: siti, FullName: "Siti Aisyah"}, api.Contact{Id: meiTan, FullName: "Mei Tan"}}
	got := lookerFor(api.RoleOwner, door).readAll(t.Context(), []string{"notes | who: Candidate 1", "notes | who: Contact 2"})
	require.Len(t, got, 2)
	assert.Greater(t, len([]rune(got[1].Text)), lookUpChars-1500)
}

func TestTheAIIsToldWhatARoleMayLookUp(t *testing.T) {
	now := time.Date(2026, 12, 30, 17, 0, 0, 0, time.UTC)
	kl := time.FixedZone("MYT", 8*3600)
	owner := LookUpSection(authz.NewPrincipal("t", "u", "", "", api.RoleOwner), now, kl)
	require.NotNil(t, owner)
	assert.Equal(t, "What you can look up in HyPlug", owner.Title)
	assert.Contains(t, owner.Text, "Today is Thursday 31 December 2026.")
	assert.Contains(t, owner.Text, "\nforecast = ")
	assert.NotContains(t, owner.Text, "Not shown to")
	sourcer := LookUpSection(authz.NewPrincipal("t", "u", "", "", api.RoleSourcer), now, kl)
	require.NotNil(t, sourcer)
	assert.NotContains(t, sourcer.Text, "\nforecast = ")
	assert.Regexp(t, `Not shown to the recruiter's role \(say so if asked, HyPlug does have them\): .*forecast`, sourcer.Text)
}

// HyPlug looks its totals up by itself only for a question about them: what
// asks for some of a kind is a search, which the AI picks.
func TestTotalsAreLookedUpFirstOnlyWhenAskedFor(t *testing.T) {
	for question, want := range map[string]bool{
		"How many candidates do we have?":               true,
		"how many open jobs are there in HyPlug now":    true,
		"What's the total, how many clients?":           true,
		"how many finance candidates do we have?":       false,
		"how many clients do we have in Penang?":        false,
		"how many candidates do I have?":                false,
		"how many people did we place?":                 false,
		"do we have candidates?":                        false,
		"how many contacts do we have at Contoh Rimbun": false,
	} {
		assert.Equal(t, want, asksTotals(askWords(question)), question)
	}
}
