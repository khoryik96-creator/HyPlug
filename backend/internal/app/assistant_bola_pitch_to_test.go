package app_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

var bolaOn = map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"}

const hiringLike = "Companies hiring someone like "

// whomTo asks Bola a question about pitching (body: what is on screen, say)
// and returns what it read of it, the section on whom to pitch to alone.
func (d pitchDesk) whomTo(conn *pgx.Conn, token, question string, body map[string]any) (bolaSeen, string) {
	d.t.Helper()
	if body == nil {
		body = map[string]any{}
	}
	body["question"] = question
	s := bolaAsk(d.t, d.testApp, conn, token, body)
	for _, title := range []string{hiringLike, "Companies to pitch a candidate to\n"} {
		if at := strings.Index(s.all, title); at >= 0 {
			return s, s.all[at:]
		}
	}
	return s, ""
}

// pitchCards are the companies offered under the newest answer.
func (d pitchDesk) pitchCards(token string) []api.AssistantAction {
	d.t.Helper()
	out := []api.AssistantAction{}
	for _, a := range d.answers(token, "chat", "me")[0].Actions {
		if a.Kind == api.AssistantActionKindPitch {
			out = append(out, a)
		}
	}
	return out
}

// readPeople has meaning read the candidates added since it last did.
func (d pitchDesk) readPeople(conn *pgx.Conn) {
	d.t.Helper()
	d.exec(`UPDATE meaning_sweep SET due_at = now() - interval '1 day' WHERE tenant_id = $1`, d.tenant.ID)
	d.request(http.MethodGet, "/v1/meaning/status", d.owner.Token, nil)
	require.NotZero(d.t, readByMeaning(d.t, d.testApp, conn, d.tenant.ID))
}

// Asked whom to pitch a candidate to, Bola reads the companies with an open
// ad they fit, the agency's clients first, never their own employer or
// another agency; the AI sees the candidate as a label only; HyPlug offers
// each company under the answer, for the email it drafts. One they were
// pitched to is named as such, and not offered again.
func TestBolaSaysWhichClientsToPitchACandidateTo(t *testing.T) {
	t.Parallel()
	d := newPitchDesk(t, bolaOn)
	conn, rec, owner := aiConnFor(t), d.rec.Token, d.owner.Token
	d.createCompany(rec, map[string]any{"name": "Northwind Trading Sdn Bhd", "category": "signed_client"})
	d.person(owner, "Ravi", "Kumar", "Accountant", "Maju Foods Bhd")
	d.readPeople(conn)
	aina := d.person(rec, "Aina", "Yusof", "Senior Recruiter", "Contoh Berhad")
	maju := d.lead("Maju Foods Bhd", "Recruiter")
	d.lead("Maju Foods", "Senior Recruiter") // a company is given once
	northwind := d.lead("Northwind Trading", "Talent Acquisition Lead")
	d.exec(`UPDATE job_lead SET posted_at = now() - interval '2 days' WHERE id = $1`, northwind.Id)
	d.lead("Contoh Berhad", "Recruiter")                    // where she works
	d.lead("Agensi Pekerjaan Bintang Sdn Bhd", "Recruiter") // another agency
	d.lead("Bluewater Logistics", "Fleet Mechanic")         // another job altogether
	old := d.lead("Contoh Logistik", "Recruiter")
	d.exec(`UPDATE job_lead SET first_seen_at = now() - interval '40 days' WHERE id = $1`, old.Id)

	// Nothing is read yet: the question has the ads read, and says so.
	const question = "Who can I pitch Aina to?"
	first, section := d.whomTo(conn, rec, question, nil)
	label := first.label(aina.Id)
	require.NotEmpty(t, label, "found by her first name alone")
	assert.Contains(t, section, hiringLike+label+"\nNone so far: HyPlug is still reading")
	assert.Empty(t, d.pitchCards(rec))
	assert.NotZero(t, d.readAds())
	_, section = d.whomTo(conn, rec, question, nil)
	assert.Contains(t, section, "Not known yet: HyPlug has not compared "+label, "her profile is not read yet: never \"none\"")

	d.readPeople(conn)
	seen, section := d.whomTo(conn, rec, question, nil)
	assert.Contains(t, section, "1. Northwind Trading: Talent Acquisition Lead (Shah Alam · a client of the agency · posted 2 days ago)\n   The ad: "+talentAd)
	assert.Contains(t, section, "2. Maju Foods")
	assert.NotContains(t, section, "3. ")
	for _, never := range []string{"Contoh Berhad", "Agensi", "Bluewater", "Contoh Logistik", "still reading", maju.Id, northwind.Id} {
		assert.NotContains(t, section, never)
	}
	for _, never := range []string{"Aina", "Yusof", "aina.yusof@example.com"} {
		assert.NotContains(t, seen.all+seen.question, never, "a label only")
	}
	assert.NotContains(t, seen.all, "Possible candidates from HyPlug's own database", "no search for others")
	cards := d.pitchCards(rec)
	require.Len(t, cards, 2)
	assert.Equal(t, []string{"Northwind Trading", "Talent Acquisition Lead", northwind.Id, aina.Id, "Shah Alam · your client · posted 2 days ago"},
		[]string{*cards[0].Company, *cards[0].Job, *cards[0].LeadId, cards[0].CandidateId, cards[0].Text})
	assert.Contains(t, *cards[1].Company, "Maju Foods")

	// The AI's own offers come first, marked done by their place; a pitch it makes up is dropped.
	res := d.ask(rec, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "who can I pitch her to, and note that I asked", "candidateId": aina.Id})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var asked api.AssistantAnswer
	res.JSON(&asked)
	aiAnswers(t, d.testApp, conn, asked.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Northwind Trading first."), Model: nullable.NewNullableWithValue("m"),
		Actions: &[]api.AssistantProposal{{Kind: "pitch", Label: label, Text: "Made Up Bhd"}, {Kind: "note", Label: label, Text: "Asked whom to pitch her to."}}})
	var kinds []string
	for _, a := range d.answers(rec, "chat", "me")[0].Actions {
		kinds = append(kinds, string(a.Kind))
		assert.NotContains(t, a.Text, "Made Up")
	}
	assert.Equal(t, []string{"note", "pitch", "pitch"}, kinds)

	// Pitched there: named as such, and not offered again.
	require.Equal(t, http.StatusOK, d.pitched(rec, northwind.Id, aina.Id).Status)
	_, section = d.whomTo(conn, rec, question, nil)
	assert.Contains(t, section, "1. Maju Foods")
	assert.Contains(t, section, "Pitched already in the last 90 days (do not suggest these companies again):\n- Northwind Trading, for its Talent Acquisition Lead ad, on ")
	cards = d.pitchCards(rec)
	require.Len(t, cards, 1)
	assert.Contains(t, *cards[0].Company, "Maju Foods")

	// A role that may not write to companies is told so, and offered none.
	perms := without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionLeadsManage)
	d.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": perms, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	_, section = d.whomTo(conn, rec, question, nil)
	assert.Contains(t, section, "None: the recruiter's role may not write to companies from Leads.")
	assert.NotContains(t, section, "Maju Foods")
	assert.Empty(t, d.pitchCards(rec))
}

// Whom a question means: a first name alone is enough when one candidate has
// it, or one of them is on screen; else Bola asks, and never pitches a wrong
// one. Someone who withdrew consent is pitched to nobody.
func TestBolaPitchesOnlyTheCandidateMeant(t *testing.T) {
	t.Parallel()
	d := newPitchDesk(t, bolaOn)
	conn, rec := aiConnFor(t), d.rec.Token
	mei := d.person(rec, "Mei", "Tan", "Recruiter", "Contoh Berhad")
	other := d.person(rec, "Mei", "Wong", "Accountant", "Contoh Berhad")
	d.readPeople(conn)
	d.lead("Maju Foods Bhd", "Recruiter")
	const which = "Not read: HyPlug could not tell which one candidate is meant"

	_, section := d.whomTo(conn, rec, "who can I pitch Zahara to?", nil)
	assert.Contains(t, section, which, "nobody of that name")
	two, section := d.whomTo(conn, rec, "who can I pitch Mei to?", nil)
	assert.Contains(t, section, which, "two of that name")
	assert.NotEmpty(t, two.label(mei.Id), "both are read, to ask which")
	assert.NotEmpty(t, two.label(other.Id))
	assert.Empty(t, d.pitchCards(rec))

	one, section := d.whomTo(conn, rec, "who can I pitch Mei to?", map[string]any{"candidateId": mei.Id})
	assert.Contains(t, section, hiringLike+one.label(mei.Id)+"\n", "the one on screen")
	one, section = d.whomTo(conn, rec, "who can I pitch Tan Mei to?", nil)
	assert.Contains(t, section, hiringLike+one.label(mei.Id)+"\n", "by her whole name, its surname first")
	one, section = d.whomTo(conn, rec, "which clients are looking for someone like her?", map[string]any{"candidateId": other.Id})
	assert.Contains(t, section, hiringLike+one.label(other.Id)+"\n", "her: whose page is open")

	d.readAds()
	_, section = d.whomTo(conn, rec, "who can I pitch her to?", map[string]any{"candidateId": mei.Id})
	assert.Contains(t, section, "1. Maju Foods Bhd: Recruiter")
	_, section = d.whomTo(conn, rec, "who can I pitch her to?", map[string]any{"candidateId": other.Id})
	assert.Contains(t, section, "None now: no open ad in the agency's Leads fits", "an accountant")

	// Not looking: the reason given is that, not that no ad fits.
	d.exec(`UPDATE candidate SET availability = 'not_looking' WHERE id = $1`, mei.Id)
	_, section = d.whomTo(conn, rec, "who can I pitch her to?", map[string]any{"candidateId": mei.Id})
	assert.Contains(t, section, "None: this candidate is marked Not looking")
	assert.NotContains(t, section, "Maju Foods")
	assert.Empty(t, d.pitchCards(rec))

	d.setConsent(rec, mei.Id, map[string]any{"expectedVersion": 0, "status": "withdrawn", "method": "email", "day": klDay(t, 0)}, http.StatusOK)
	_, section = d.whomTo(conn, rec, "who can I pitch her to?", map[string]any{"candidateId": mei.Id})
	assert.Contains(t, section, "None: this candidate cannot be pitched to anyone (their consent was withdrawn)")
	assert.Empty(t, d.pitchCards(rec))
}
