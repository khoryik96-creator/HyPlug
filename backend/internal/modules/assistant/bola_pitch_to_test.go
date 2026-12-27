package assistant

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

func TestBolaKnowsAQuestionAskingWhomToPitchACandidateTo(t *testing.T) {
	for _, q := range []string{
		"who can I pitch Dana to?", "Who can I pitch Dana Lim to", "which clients could I pitch her to this week?", "where can I pitch him?",
		"pitch her to clients who are hiring", "who is hiring someone like her?", "which companies need somebody like Dana?", "any leads for this candidate?",
		"who did I pitch Dana to?", "find companies to pitch Dana to", "anyone hiring people like Candidate 2?", "who should I send her CV to?",
		"Which client is looking for a candidate like this?", "can you find clients to pitch this candidate to please",
	} {
		assert.True(t, AsksPitchTo(q), q)
	}
	for _, q := range []string{
		"who can I pitch to Northwind?", "find candidates to pitch to Northwind", "which candidates can I pitch to clients?", "write a pitch for this candidate",
		"she leads a team for 5 years", "who is hiring for finance roles?", "which of my jobs suit her?", "find me someone like Dana", "who fits the auditor job?",
		"send her CV to the client", "what is her notice period?", "how many leads came in today?",
	} {
		assert.False(t, AsksPitchTo(q), q)
	}
}

func TestBolaKnowsWhomThePitchQuestionCallsByName(t *testing.T) {
	for q, want := range map[string][]string{
		"who can I pitch Dana to?":                     {"Dana"},
		"who can I pitch dana to":                      {"dana"},
		"Which clients could I pitch our Dana to?":     {"Dana"},
		"which companies need somebody like Dana?":     {"Dana"},
		"any leads for Dana?":                          {"Dana"},
		"who should I send Dana's CV to?":              {"Dana"},
		"where can I pitch Dana?":                      {"Dana"},
		"who can I pitch Tan Mei Ling to?":             {"Tan Mei Ling", "Mei Ling Tan", "Ling Tan Mei"},
		"who can I pitch her to?":                      nil,
		"who can I pitch this candidate to?":           nil,
		"who can I pitch Candidate 3 to?":              nil,
		"who is hiring someone like her?":              nil,
		"which clients can I pitch the lady above to?": nil,
		"which of my jobs suit Dana?":                  nil,
	} {
		got := CalledIn(q)
		if len(want) < 2 {
			assert.Equal(t, want, got, q)
			continue
		}
		require.NotEmpty(t, got, q)
		assert.Equal(t, want[0], got[0], "as written first: "+q)
		assert.Contains(t, got[1:], want[1], "then with the surname moved: "+q)
	}
}

func onlyText(t *testing.T, s []Section) string {
	t.Helper()
	require.Len(t, s, 1)
	return s[0].Title + "\n" + s[0].Text
}

// What the AI is told of whom to pitch: the companies and their ads with no
// pay or contact details, whom not to suggest again, and plainly why there
// are none.
func TestBolaWritesTheCompaniesToPitchACandidateTo(t *testing.T) {
	two, zero := 2, 0
	labels := Labels{"cand_a", "cand_b"}
	day := func(at time.Time) string { return at.Format("2 Jan 2006") }
	pt := &PitchTo{
		CandidateID: "cand_b",
		Hiring: []HiringNow{
			{LeadID: "lead_1", Title: "Senior Auditor", Company: "Northwind Trading", Place: "Shah Alam", Client: true, PostedDays: &two,
				Ad: "Lead statutory audits.\nSalary RM 9,000 - RM 12,000. Send CVs to hr@northwind.example or +60 12-345 6789." + strings.Repeat(" Plan the audit.", 60)},
			{LeadID: "lead_2", Title: "Audit Lead", Company: "Maju Foods Bhd", PostedDays: &zero},
		},
		Pitched: []PitchedThen{{Title: "Internal Auditor", Company: "Bluewater Logistics", At: time.Date(2026, 12, 3, 4, 0, 0, 0, time.UTC)}},
	}
	got := onlyText(t, pitchToSection(pt, labels, day))
	assert.Contains(t, got, "Companies hiring someone like Candidate 2\n")
	assert.Contains(t, got, "1. Northwind Trading: Senior Auditor (Shah Alam · a client of the agency · posted 2 days ago)\n   The ad: Lead statutory audits.")
	assert.Contains(t, got, "2. Maju Foods Bhd: Audit Lead (posted today)\n")
	assert.Contains(t, got, "do not suggest these companies again):\n- Bluewater Logistics, for its Internal Auditor ad, on 3 Dec 2026")
	for _, no := range []string{"RM", "9,000", "12,000", "hr@", "345 6789", "cand_", "lead_", "still reading"} {
		assert.NotContains(t, got, no)
	}
	assert.Less(t, len([]rune(got)), 1500, "an ad is cut short")
	pt.Reading = 3
	assert.Contains(t, onlyText(t, pitchToSection(pt, labels, day)), "still reading 3 open ads more: other companies may turn up in a minute")

	of := func(p PitchTo) string {
		p.CandidateID = "cand_a"
		return onlyText(t, pitchToSection(&p, labels, day))
	}
	assert.Contains(t, of(PitchTo{}), "None now: no open ad in the agency's Leads fits Candidate 1 well")
	assert.Contains(t, of(PitchTo{Reading: 1}), "None so far: HyPlug is still reading 1 open ad in")
	assert.Contains(t, of(PitchTo{Unread: true}), "Not known yet: HyPlug has not compared Candidate 1 with the open ads")
	assert.Contains(t, of(PitchTo{Off: "the recruiter's role may not write to companies from Leads"}), "None: the recruiter's role may not write to companies from Leads. Say so")
	unknown := onlyText(t, pitchToSection(&PitchTo{}, labels, day))
	assert.Contains(t, unknown, "Companies to pitch a candidate to\nNot read: HyPlug could not tell which one candidate is meant")
	assert.Nil(t, pitchToSection(nil, labels, day), "not asked")
}

// Each company is offered under the answer by HyPlug itself, for its button
// to open the lead with the email drafted; none when nobody can be pitched.
func TestBolaOffersEachCompanyToPitchTo(t *testing.T) {
	two := 2
	labels := Labels{"cand_a"}
	pt := &PitchTo{CandidateID: "cand_a", Hiring: []HiringNow{{LeadID: "lead_1", Title: "Senior Auditor", Company: "Northwind Trading", Place: "Shah Alam", Client: true, PostedDays: &two, Ad: "Lead audits."}}}
	got := pitchOffers(pt, labels)
	require.Len(t, got, 1)
	assert.Equal(t, api.AssistantActionKindPitch, got[0].Kind)
	assert.Equal(t, "Candidate 1", got[0].Label)
	assert.Equal(t, "cand_a", got[0].CandidateId)
	assert.Equal(t, "Senior Auditor", *got[0].Job)
	assert.Equal(t, "Northwind Trading", *got[0].Company)
	assert.Equal(t, "lead_1", *got[0].LeadId)
	assert.Equal(t, "Shah Alam · your client · posted 2 days ago", got[0].Text)
	assert.Nil(t, got[0].Done)
	for _, none := range []*PitchTo{nil, {}, {CandidateID: "cand_a"}, {CandidateID: "cand_a", Off: "no", Hiring: pt.Hiring}, {CandidateID: "cand_gone", Hiring: pt.Hiring}} {
		assert.Empty(t, pitchOffers(none, labels))
	}
}
