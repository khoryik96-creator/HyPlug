package app_test

import (
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// searchDesk is a recruiter with a synced mailbox, whose Outlook is searched.
type searchDesk struct {
	*testApp
	t       *testing.T
	token   string
	outlook *outlookSearchMail
}

func newSearchDesk(t *testing.T, mail ...searchableMail) searchDesk {
	t.Helper()
	a := newTestApp(t, nil)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	f := &outlookSearchMail{outlookMailFixture: outlookMailFixture{folder: "inbox"}, mail: mail}
	connectTestOutlook(t, a, token, http.HandlerFunc(f.serve))
	require.Equal(t, 204, a.request("POST", "/v1/outlook/mail", token, nil).Status)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	return searchDesk{testApp: a, t: t, token: token, outlook: f}
}

func (d searchDesk) search(typed string, more ...string) api.OutlookMailPage {
	d.t.Helper()
	query := url.Values{"search": {typed}}
	for i := 0; i+1 < len(more); i += 2 {
		query.Set(more[i], more[i+1])
	}
	r := d.request("GET", "/v1/outlook/mail?"+query.Encode(), d.token, nil)
	require.Equal(d.t, 200, r.Status, "%s", r.Body)
	var page api.OutlookMailPage
	r.JSON(&page)
	return page
}

// ranked is a page's emails as "group: subject", the same ones in a row counted.
func ranked(page api.OutlookMailPage) []string {
	var out []string
	last, times := "", 0
	flush := func() {
		if times == 1 {
			out = append(out, last)
		} else if times > 1 {
			out = append(out, fmt.Sprintf("%s ×%d", last, times))
		}
	}
	for _, item := range page.Items {
		line := item.Subject
		if item.Match != nil {
			line = string(*item.Match) + ": " + line
		}
		if line != last {
			flush()
			last, times = line, 0
		}
		times++
	}
	flush()
	return out
}

// mailAt is an email in Outlook, so many hours old: text is what it says.
func mailAt(id string, hours int, subject, text string, more map[string]any) searchableMail {
	at := time.Now().UTC().Truncate(time.Second).Add(-time.Duration(hours) * time.Hour)
	item := map[string]any{
		"id": id, "parentFolderId": "inbox", "conversationId": "thread-" + id, "subject": subject,
		"from": mailPerson("Hana Aziz", "hana@example.test"), "toRecipients": []any{mailPerson("Recruiter", "recruiter@example.test")},
		"receivedDateTime": at, "lastModifiedDateTime": at, "isRead": true,
	}
	for key, value := range more {
		item[key] = value
	}
	return searchableMail{item: item, text: subject + " " + text}
}

// headOfFinance is a mailbox where the emails about a role stand far below
// newer ones that merely have its words somewhere.
func headOfFinance() []searchableMail {
	var mail []searchableMail
	for i := range 120 {
		mail = append(mail, mailAt("apart-"+strconv.Itoa(i), 1+i, "Job Title: Director of IT", "My head office is part of a group of banks, and I like finance.", nil))
	}
	return append(mail,
		mailAt("text-new", 200, "Arif Rahman's CV", "For the role of Head of Group Finance.", nil),
		mailAt("text-old", 250, "Notes from Tuesday", "They want a Head of Group Finance by March.", nil),
		mailAt("draft", 300, "RE: CVs Review - Head of Group Finance + AI (5+2)", "", map[string]any{"isDraft": true}),
		mailAt("reply", 301, "Automatic reply: CVs Review - Head of Group Finance + AI (5+2)", "I am away.", nil),
		mailAt("other-order", 302, "Group: Head of Finance", "", nil),
		mailAt("old", 24*150, "Head of Group Finance", "The first email about it, older than HyPlug's copy.", nil),
	)
}

// The emails with the words typed in their subject come first, however old,
// then those that say them together, then those that have them somewhere.
func TestTheBestAnswersToAMailSearchComeFirst(t *testing.T) {
	t.Parallel()
	d := newSearchDesk(t, headOfFinance()...)
	want := []string{
		"best: RE: CVs Review - Head of Group Finance + AI (5+2)",
		"best: Automatic reply: CVs Review - Head of Group Finance + AI (5+2)",
		"best: Head of Group Finance",
		"best: Group: Head of Finance", // the words in another order, after those as typed
		"text: Arif Rahman's CV",
		"text: Notes from Tuesday",
	}
	first := d.search("Head of Group Finance")
	assert.Equal(t, append(append([]string{}, want...), "apart: Job Title: Director of IT ×44"), ranked(first))
	assert.True(t, first.SearchNote.IsNull())
	// The list's pages hold every email once, in that order.
	next, err := first.NextOffset.Get()
	require.NoError(t, err)
	assert.Equal(t, 50, next)
	second := d.search("Head of Group Finance", "offset", "50")
	assert.Equal(t, []string{"apart: Job Title: Director of IT ×50"}, ranked(second))
	third := d.search("Head of Group Finance", "offset", "100")
	assert.Equal(t, []string{"apart: Job Title: Director of IT ×26"}, ranked(third))
	assert.True(t, third.NextOffset.IsNull())
	all := slices.Concat(first.Items, second.Items, third.Items)
	once := map[string]bool{}
	for i, item := range all {
		assert.False(t, once[item.Id], "listed twice")
		once[item.Id] = true
		if i > 6 {
			assert.False(t, item.ReceivedAt.After(all[i-1].ReceivedAt), "the newest first among equals")
		}
	}
	// A plus, capitals and a subject copied whole make no difference.
	assert.Equal(t, want[:2], ranked(d.search("head of GROUP finance + AI"))[:2])
	assert.Equal(t, []string{want[0], want[1]}, ranked(d.search("RE: CVs Review - Head of Group Finance + AI (5+2)")))
	// In double quotes, only emails that have the words together.
	quoted := ranked(d.search(`"head of group finance"`))
	assert.Equal(t, []string{want[0], want[1], want[2], want[4], want[5]}, quoted)
}

// HyPlug's own copy answers at once, without Outlook: by subject, name and
// address, parts of words too.
func TestAQuickMailSearchDoesNotAskOutlook(t *testing.T) {
	t.Parallel()
	d := newSearchDesk(t, headOfFinance()...)
	assert.Empty(t, d.search("Head of Group Finance", "quick", "true").Items, "nothing of it is in the copy yet")
	assert.Equal(t, []string{"best: Availability for the interview"}, ranked(d.search("avail interv", "quick", "true")))
	assert.Equal(t, []string{"best: Availability for the interview"}, ranked(d.search("nadia avail", "quick", "true")), "a name and a word of the subject")
	assert.Equal(t, []string{"apart: Availability for the interview"}, ranked(d.search("bility", "quick", "true")), "the middle of a word")
	assert.Empty(t, d.search(`"interview availability"`, "quick", "true").Items, "in quotes the words belong together")
	asked, _ := d.outlook.asked()
	assert.Empty(t, asked)
	d.search("Head of Group Finance")
	d.outlook.forget()
	quick := d.search("Head of Group Finance", "quick", "true")
	assert.Equal(t, []string{
		"best: RE: CVs Review - Head of Group Finance + AI (5+2)", "best: Automatic reply: CVs Review - Head of Group Finance + AI (5+2)",
		"best: Head of Group Finance", "best: Group: Head of Finance",
	}, ranked(quick), "what an earlier search kept")
	assert.True(t, quick.SearchNote.IsNull())
	asked, _ = d.outlook.asked()
	assert.Empty(t, asked)
}

// Someone's name finds what was sent to them too, before newer emails that
// merely mention it. HyPlug keeps no names of who an email went to.
func TestAMailSearchFindsWhatWasSentToSomeone(t *testing.T) {
	t.Parallel()
	d := newSearchDesk(t,
		mailAt("mentions", 1, "Notes from Tuesday", "Daniel Tan cannot make it.", nil),
		mailAt("apart", 2, "Shortlist", "Daniel Goh and Wei Tan.", nil),
		mailAt("from", 30, "My CV", "", map[string]any{"from": mailPerson("Daniel Tan", "dtan@example.com")}),
		mailAt("sent", 40, "Offer letter", "", map[string]any{"parentFolderId": "sentitems", "from": mailPerson("Recruiter", "recruiter@example.test"),
			"toRecipients": []any{mailPerson("Tan, Daniel", "dtan@example.com")}}),
	)
	assert.Equal(t, []string{"best: My CV", "best: Offer letter", "text: Notes from Tuesday", "apart: Shortlist"}, ranked(d.search("Daniel Tan")))
	assert.Equal(t, []string{"best: My CV", "best: Offer letter"}, ranked(d.search("dtan@example.com")))
	// Outlook's own search words: as Outlook answers, newest first.
	d.outlook.forget()
	assert.Equal(t, []string{"Offer letter"}, ranked(d.search("subject:Offer")))
	asked, _ := d.outlook.asked()
	assert.Equal(t, []string{`"subject:Offer"`}, asked)
}

// Should Microsoft refuse one way of asking, the others still answer; the
// list says so only when emails may be missing.
func TestAMailSearchOutlookAnswersInPart(t *testing.T) {
	t.Parallel()
	d := newSearchDesk(t, headOfFinance()...)
	note := func(page api.OutlookMailPage) string {
		value, _ := page.SearchNote.Get()
		return value
	}
	d.outlook.refuses = func(search string) bool { return search != `"head of group finance"` }
	only := d.search("Head of Group Finance")
	assert.Empty(t, note(only))
	assert.Equal(t, "apart: Job Title: Director of IT ×50", ranked(only)[0], "as Outlook lists them: the best ones are past its newest")
	d.outlook.refuses = func(search string) bool { return strings.HasPrefix(search, `"\"`) }
	assert.Equal(t, "best: RE: CVs Review - Head of Group Finance + AI (5+2)", ranked(d.search("Head of Group Finance"))[0])
	d.outlook.refuses = func(search string) bool { return search == `"head of group finance"` }
	partly := d.search("Head of Group Finance")
	assert.Equal(t, "Outlook did not answer in full: some emails may be missing.", note(partly))
	assert.Equal(t, "best: RE: CVs Review - Head of Group Finance + AI (5+2)", ranked(partly)[0])
	d.outlook.refuses = func(string) bool { return true }
	assert.Equal(t, "Searched HyPlug's copy only: Outlook did not answer.", note(d.search("Head of Group Finance")))
}
