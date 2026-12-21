package assistant

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

const (
	dana = "cand_dana"
	arif = "cand_arif"
	cara = "cand_cara"
	mei  = "cand_mei"
	// the web's fixed question for a dropped candidate (bolaDrop.ts)
	dropQuestion = "Summarise this candidate and match them to my open jobs"
)

// Who "her", "them", "this candidate" and "the one I dropped" mean, rule by
// rule, against what the chat remembers and the page open now.
func TestResolvePrecedence(t *testing.T) {
	type want struct {
		ids             []string
		onPage          bool
		primary, why    string
		secondary, why2 string
		plural          []string
		document, docOf string
		screen          *Screen
		dropped         string
	}
	dropped := Focus{Candidates: []string{dana}, By: focusDrop}
	chatOn := func(page string) Focus { return Focus{Candidates: []string{dana, arif, cara}, Page: page} }
	cases := []struct {
		name     string
		question string
		prev     Focus
		fresh    bool
		q        Question
		page     bool
		want     want
	}{
		{"a drop is its own subject", dropQuestion, Focus{}, true, Question{OnPage: dana, Dropped: true},
			false, want{onPage: true, primary: dana, why: whyDropped}},
		{"a dropped CV is read in place of the newest", dropQuestion, Focus{}, true, Question{OnPage: dana, Document: "doc_1", Dropped: true},
			false, want{onPage: true, primary: dana, why: whyDropped, document: "doc_1", docOf: dana}},
		{"F only: her is the chat's", "what's her notice period?", chatOn(""), true, Question{},
			false, want{ids: []string{dana}, primary: dana, why: whyChat}},
		{"a contact open: her is the contact, not the chat's", "when did we last call her?", chatOn(""), true, Question{Screen: &Screen{Type: ScreenContact, ID: "cont_1"}},
			false, want{}},
		{"a job open: her is still the chat's", "is she a fit for this job?", chatOn(""), true, Question{Screen: &Screen{Type: ScreenJob, ID: "jo_1"}},
			false, want{ids: []string{dana}, primary: dana, why: whyChat}},
		{"P only: her is the page's", "what's her notice period?", Focus{}, true, Question{OnPage: arif},
			false, want{onPage: true, primary: arif, why: whyScreen}},
		{"P == F: the page's", "what's her notice period?", chatOn(dana), true, Question{OnPage: dana},
			false, want{onPage: true, primary: dana, why: whyScreen}},
		{"P != F, not moved since: F first, P too", "what's her notice period?", chatOn(arif), true, Question{OnPage: arif},
			false, want{ids: []string{dana}, onPage: true, primary: dana, why: whyChat, secondary: arif, why2: whyScreen}},
		{"P != F after a drop: F first", "what's her notice period?", dropped, true, Question{OnPage: arif},
			false, want{ids: []string{dana}, onPage: true, primary: dana, why: whyDropped, secondary: arif, why2: whyScreen}},
		{"P opened after F: P first, F too", "what's her notice period?", chatOn(mei), true, Question{OnPage: arif},
			false, want{ids: []string{dana}, onPage: true, primary: arif, why: whyScreen, secondary: dana, why2: whyChat}},
		{"compare them: the chat's, in order", "compare them", chatOn(""), true, Question{},
			false, want{ids: []string{dana, arif, cara}, plural: []string{dana, arif, cara}}},
		{"which one: the chat's, P within the cap", "which one fits the Northwind job better?", Focus{Candidates: []string{dana, arif}}, true, Question{OnPage: mei},
			false, want{ids: []string{dana, arif}, onPage: true, plural: []string{dana, arif, mei}}},
		{"both takes two", "are both available next month?", chatOn(""), true, Question{},
			false, want{ids: []string{dana, arif}, plural: []string{dana, arif}}},
		{"the one I dropped: the drop", "is the one I dropped a fit for the Senior Auditor job?", Focus{Candidates: []string{arif}, Dropped: &FocusRecord{Kind: "candidate", ID: dana}}, true, Question{},
			false, want{ids: []string{dana}, dropped: dana}},
		{"the CV I dropped: its candidate and the CV", "does the CV I dropped mention SAP?", Focus{Dropped: &FocusRecord{Kind: "document", ID: "doc_1", Of: dana}}, true, Question{},
			false, want{ids: []string{dana}, document: "doc_1", docOf: dana, dropped: dana}},
		{"the job I dropped: the screen record", "find more candidates for the job I dropped", Focus{Dropped: &FocusRecord{Kind: "job", ID: "jo_1"}}, true, Question{},
			false, want{screen: &Screen{Type: "job", ID: "jo_1"}}},
		{"a page binds no pronoun", "is she senior enough?", chatOn(""), true, Question{},
			true, want{}},
		{"a page still finds the one I dropped", "is the one I dropped a fit for this role?", Focus{Dropped: &FocusRecord{Kind: "candidate", ID: dana}}, true, Question{},
			true, want{ids: []string{dana}, dropped: dana}},
		{"a page's her is not the one I dropped", "is the one I dropped a better fit than her?", Focus{Dropped: &FocusRecord{Kind: "candidate", ID: dana}}, true, Question{},
			true, want{ids: []string{dana}, dropped: dana}},
		{"the one I dropped against this candidate: each named", "is the one I dropped better than this candidate?", Focus{Candidates: []string{dana}, Dropped: &FocusRecord{Kind: "candidate", ID: dana}}, true, Question{OnPage: arif},
			false, want{ids: []string{dana}, onPage: true, primary: arif, why: whyScreen, dropped: dana}},
		{"the one I dropped against her: her is the one open", "is the one I dropped a better fit than her?", Focus{Candidates: []string{dana}, By: focusDrop, Dropped: &FocusRecord{Kind: "candidate", ID: dana}}, true, Question{OnPage: arif},
			false, want{ids: []string{dana}, onPage: true, primary: arif, why: whyScreen, dropped: dana}},
		{"the one I dropped against her, no page: her is the chat's other one", "is the one I dropped better than her?", Focus{Candidates: []string{arif, dana}, Dropped: &FocusRecord{Kind: "candidate", ID: dana}}, true, Question{},
			false, want{ids: []string{dana, arif}, primary: arif, why: whyChat, dropped: dana}},
		{"the one I dropped against her on the dropped one's page: her is the chat's other one", "is the one I dropped better than her?", Focus{Candidates: []string{arif, dana}, Dropped: &FocusRecord{Kind: "candidate", ID: dana}}, true, Question{OnPage: dana},
			false, want{ids: []string{arif}, onPage: true, primary: arif, why: whyChat, dropped: dana}},
		{"the one I dropped against her, nobody else known: her is nobody", "is the one I dropped better than her?", Focus{Candidates: []string{dana}, Dropped: &FocusRecord{Kind: "candidate", ID: dana}}, true, Question{},
			false, want{ids: []string{dana}, dropped: dana}},
		{"the one I dropped, then her pointing back: the drop only", "And the one I dropped, what's her current title?", Focus{Candidates: []string{mei, cara, arif}, Dropped: &FocusRecord{Kind: "candidate", ID: dana}}, true, Question{OnPage: arif},
			false, want{ids: []string{dana}, dropped: dana}},
		{"compare her with someone named: her is the one open", "compare her with Arif Rahman", Focus{Candidates: []string{arif, dana, cara}}, true, Question{OnPage: mei},
			false, want{ids: []string{arif}, onPage: true, primary: mei, why: whyScreen, secondary: arif, why2: whyChat}},
		{"she … either Monday or Tuesday is one", "can she start either Monday or Tuesday?", Focus{Candidates: []string{arif, dana}}, true, Question{OnPage: mei},
			false, want{ids: []string{arif}, onPage: true, primary: mei, why: whyScreen, secondary: arif, why2: whyChat}},
		{"her with both of them: her, and two remembered", "compare her with both of them", Focus{Candidates: []string{arif, dana, cara}}, true, Question{OnPage: mei},
			false, want{ids: []string{arif, dana}, onPage: true, primary: mei, why: whyScreen, plural: []string{mei, arif, dana}}},
		{"either of them is two, P left out", "can either of them start on Monday?", Focus{Candidates: []string{dana, arif}}, true, Question{OnPage: mei},
			false, want{ids: []string{dana, arif}, plural: []string{dana, arif}}},
		{"her after a contact drop: the contact", "when did we last speak to her?", Focus{Candidates: []string{dana}, By: focusRecord, Dropped: &FocusRecord{Kind: ScreenContact, ID: "cont_1"}, Screen: &FocusRecord{Kind: ScreenContact, ID: "cont_1"}}, true, Question{},
			false, want{screen: &Screen{Type: ScreenContact, ID: "cont_1"}}},
		{"her after a contact drop and a candidate since: the candidate", "when did we last speak to her?", Focus{Candidates: []string{dana}, Dropped: &FocusRecord{Kind: ScreenContact, ID: "cont_1"}, Screen: &FocusRecord{Kind: ScreenContact, ID: "cont_1"}}, true, Question{},
			false, want{ids: []string{dana}, primary: dana, why: whyChat}},
		{"her after a contact drop, a job open: the chat's", "is she a fit for this job?", Focus{Candidates: []string{dana}, By: focusRecord, Dropped: &FocusRecord{Kind: ScreenContact, ID: "cont_1"}, Screen: &FocusRecord{Kind: ScreenContact, ID: "cont_1"}}, true, Question{Screen: &Screen{Type: ScreenJob, ID: "jo_1"}},
			false, want{ids: []string{dana}, primary: dana, why: whyChat}},
		{"her after a contact drop, that contact open: the contact", "when did we last call her?", Focus{Candidates: []string{dana}, By: focusRecord, Dropped: &FocusRecord{Kind: ScreenContact, ID: "cont_1"}}, true, Question{Screen: &Screen{Type: ScreenContact, ID: "cont_1"}},
			false, want{}},
		{"she after a company drop: the chat's", "would she suit this company?", Focus{Candidates: []string{dana}, By: focusRecord, Dropped: &FocusRecord{Kind: ScreenCompany, ID: "comp_1"}, Screen: &FocusRecord{Kind: ScreenCompany, ID: "comp_1"}}, true, Question{},
			false, want{ids: []string{dana}, primary: dana, why: whyChat, screen: &Screen{Type: ScreenCompany, ID: "comp_1"}}},
		{"a stale focus binds no pronoun", "what's her notice period?", Focus{Candidates: []string{arif}, Dropped: &FocusRecord{Kind: "candidate", ID: dana}}, false, Question{},
			false, want{}},
		{"a stale focus still has its drop", "is the one I dropped available?", Focus{Candidates: []string{arif}, Dropped: &FocusRecord{Kind: "candidate", ID: dana}}, false, Question{},
			false, want{ids: []string{dana}, dropped: dana}},
		{"about nobody", "how many jobs are open?", chatOn(""), true, Question{},
			false, want{}},
		{"this candidate with P: P only", "is this candidate a fit?", chatOn(""), true, Question{OnPage: arif},
			false, want{onPage: true, primary: arif, why: whyScreen}},
		{"this candidate … them is one: P only", dropQuestion, chatOn(""), true, Question{OnPage: arif},
			false, want{onPage: true, primary: arif, why: whyScreen}},
		{"this candidate compared with them is a plural", "compare this candidate with them", chatOn(""), true, Question{OnPage: arif},
			false, want{ids: []string{dana, cara}, onPage: true, plural: []string{dana, arif, cara}}},
		{"this candidate without P: F", "is this candidate a fit?", chatOn(""), true, Question{},
			false, want{ids: []string{dana}, primary: dana, why: whyChat}},
		{"her CV: the one dropped", "does her CV mention SAP?", Focus{Candidates: []string{dana}, Document: "doc_1", DocumentOf: dana}, true, Question{},
			false, want{ids: []string{dana}, primary: dana, why: whyChat, document: "doc_1", docOf: dana}},
		{"this job after leaving its page", "find more candidates for this job", Focus{Screen: &FocusRecord{Kind: "job", ID: "jo_1"}}, true, Question{},
			false, want{screen: &Screen{Type: "job", ID: "jo_1"}}},
		{"the job open now wins", "find more candidates for this job", Focus{Screen: &FocusRecord{Kind: "job", ID: "jo_1"}}, true, Question{Screen: &Screen{Type: "job", ID: "jo_2"}},
			false, want{}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := Resolve(c.question, c.prev, c.fresh, c.q, c.page)
			assert.Equal(t, c.want.ids, got.IDs, "ids")
			assert.Equal(t, c.want.onPage, got.OnPage, "on page")
			assert.Equal(t, c.want.primary, got.Primary, "primary")
			assert.Equal(t, c.want.why, got.PrimaryWhy)
			assert.Equal(t, c.want.secondary, got.Secondary, "secondary")
			assert.Equal(t, c.want.why2, got.SecondaryWhy)
			assert.Equal(t, c.want.plural, got.Plural, "plural")
			assert.Equal(t, c.want.document, got.Document, "document")
			assert.Equal(t, c.want.docOf, got.DocumentOf)
			assert.Equal(t, c.want.screen, got.Screen, "screen")
			assert.Equal(t, c.want.dropped, got.Dropped, "dropped")
		})
	}
}

func TestResolveNotesAQuestionWithoutPronounIsWeak(t *testing.T) {
	r := Resolve("notice period?", Focus{Candidates: []string{dana}}, true, Question{}, false)
	assert.Equal(t, []string{dana}, r.IDs)
	assert.True(t, r.Weak, "read only when nobody is named")
	assert.False(t, Resolve("what's her notice period?", Focus{Candidates: []string{dana}}, true, Question{}, false).Weak)
}

func TestScreenAskedIsNarrow(t *testing.T) {
	for _, q := range []string{"find more candidates for this job", "how is that client doing?"} {
		assert.True(t, ScreenAsked(q), q)
	}
	for _, q := range []string{"is it good?", "what do they think?", "is she there?"} {
		assert.False(t, ScreenAsked(q), q)
	}
}

func TestWithRefsLeavesANamedQuestionToTheNamed(t *testing.T) {
	r := readOf(mei, dana)
	r.Named, r.OnPage = true, dana
	withRefs(r, Refer{Primary: dana, PrimaryWhy: whyScreen, Secondary: arif, SecondaryWhy: whyChat, Weak: true})
	assert.Empty(t, r.Meant, "\"tell me about Mei Tan\" on Dana's page means Mei, who is named")
	assert.Empty(t, r.Also)
	r = readOf(mei, dana)
	r.Named = true
	withRefs(r, Refer{Primary: dana, PrimaryWhy: whyChat})
	assert.Equal(t, dana, r.Meant, "\"is Mei Tan better than her?\": her is still meant")
}

func TestWithRefsNamesOnlyWhoWasRead(t *testing.T) {
	r := &Read{People: []ReadPerson{{Candidate: Candidate{ID: arif}}}, OnPage: arif}
	withRefs(r, Refer{Primary: dana, PrimaryWhy: whyChat, Secondary: arif, SecondaryWhy: whyScreen, Plural: []string{dana, arif}})
	assert.Empty(t, r.Also, "no one meant: not read, never mentioned")
	assert.Equal(t, arif, r.Meant, "them, with one read: that one")
	assert.Empty(t, r.Plural)
	both := &Read{People: []ReadPerson{{Candidate: Candidate{ID: dana}}, {Candidate: Candidate{ID: arif}}}}
	withRefs(both, Refer{Primary: dana, PrimaryWhy: whyDropped, Secondary: arif, SecondaryWhy: whyScreen})
	assert.Equal(t, []string{dana, whyDropped, arif, whyScreen}, []string{both.Meant, both.MeantWhy, both.Also, both.AlsoWhy})
}

// "Her" beside the one dropped is someone else only when set against them;
// a "her" pointing back at the one dropped reads nobody else.
func TestResolveTellsHerBesideTheDropFromHerPointingBack(t *testing.T) {
	prev := Focus{Candidates: []string{arif}, Dropped: &FocusRecord{Kind: "candidate", ID: dana}}
	for _, q := range []string{
		"how long has the one I dropped been with her current employer?",
		"the one I dropped, what's her notice period and her expected start date?",
		"for the one I dropped, go over her CV for gaps",
		"what did the one I dropped say when we spoke with her?",
		"the one I dropped, does she or her referee have SAP?",
		"And the one I dropped, what's her current title?",
	} {
		r := Resolve(q, prev, true, Question{OnPage: mei}, false)
		assert.Equal(t, []string{dana}, r.IDs, q)
		assert.False(t, r.OnPage, "the one open is not read: %s", q)
		assert.Empty(t, r.Primary, q)
		assert.Equal(t, dana, r.Dropped, q)
	}
	for _, q := range []string{
		"is she better than the one I dropped?",
		"is the one I dropped more senior than she is?",
		"which is stronger, her or the one I dropped",
		"is the one I dropped better than her?",
		"compare the one I dropped with her",
	} {
		r := Resolve(q, prev, true, Question{OnPage: mei}, false)
		assert.True(t, r.OnPage, "the one open is read: %s", q)
		assert.Equal(t, mei, r.Primary, q)
		assert.Equal(t, dana, r.Dropped, q)
	}
}

func TestResolveKeepsRoomForHerAmongThem(t *testing.T) {
	r := Resolve("compare her with them", Focus{Candidates: []string{arif, dana, cara}}, true, Question{OnPage: mei}, false)
	assert.Equal(t, mei, r.Primary)
	assert.True(t, r.OnPage)
	assert.Equal(t, []string{arif, dana}, r.IDs, "the Reader reads at most 3, the one open last: two remembered")
	assert.Equal(t, []string{mei, arif, dana}, r.Plural)
}
