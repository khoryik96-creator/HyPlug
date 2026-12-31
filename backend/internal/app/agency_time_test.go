package app_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// farZone gives a test app a time zone where it is another day than in UTC,
// at whatever hour the test runs: a day taken from UTC's clock shows.
func farZone() map[string]string {
	if time.Now().UTC().Hour() < 10 {
		return map[string]string{"HP_TIME_ZONE": "Pacific/Pago_Pago"} // 11 hours behind: still yesterday
	}
	return map[string]string{"HP_TIME_ZONE": "Pacific/Kiritimati"} // 14 hours ahead: tomorrow already
}

// agencyDay is the test app's day now, as people read it.
func (a *testApp) agencyDay(layout string) string {
	return time.Now().In(a.deps.Config.TimeZone).Format(layout)
}

func TestAFormattedCVCarriesTheAgencysDay(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, farZone())
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	dana := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	res := a.uploadTemplate(token, "Dated", simpleDocx(t, "{{candidate.fullName}}, presented on {{date}}"))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var tpl api.CvTemplate
	res.JSON(&tpl)
	_, text := a.formatCv(token, dana.Id, map[string]any{"templateId": tpl.Id}, http.StatusCreated)
	assert.Equal(t, "Dana Lim, presented on "+a.agencyDay("2 January 2006"), text)
}

func TestANoteBroughtInFromJobAdderSaysTheAgencysDay(t *testing.T) {
	t.Parallel()
	a := newTestApp(t) // Asia/Kuala_Lumpur, UTC+8
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	e := people(dana)
	// Written at 7:30 in the morning of 1 February, Malaysian time.
	e.Note("n1", `{"noteId":"n1","type":"Phone call","text":"Early call.","createdAt":"2023-01-31T23:30:00Z","candidates":[{"candidateId":1}]}`, "1")
	noteAbout(e, 2, "At eleven the same morning.", "2023-02-01", "1")
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	notes := a.candidateNotes(token, a.bringIn(token, archivePerson(t, tenant.ID, "1")).CandidateId).Items
	require.Len(t, notes, 2)
	assert.Equal(t, "From JobAdder · Phone call · 1 Feb 2023\n\nAt eleven the same morning.", notes[0].Body)
	assert.Equal(t, "From JobAdder · Phone call · 1 Feb 2023\n\nEarly call.", notes[1].Body)
}
