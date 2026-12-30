package app_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The log of who was shown a salary counts the offers and placements that
// Bola is given, 25 at most, not all that were read to count them.
func TestBolaIsShownThePayOfTheRowsItIsGivenOnly(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	a := d.a
	a.sameSalaryDay()
	crew := a.createJob(d.token, map[string]any{"companyId": d.northwind.Id, "title": "Depot Crew", "openings": 40})
	pay := map[string]any{"amount": "3100.00", "currency": "MYR", "period": "month"}
	const made = 27
	later := d.day(40) // after the desk's own one, which starts on the first of next month: the list has the latest start first
	for i := range made {
		c := a.createCandidate(d.token, map[string]any{"firstName": "Crew" + string(rune('A'+i)), "lastName": "Contoh"})
		on := a.addToJob(d.token, crew.Id, c.Id)
		a.offer(http.MethodPost, "/v1/applications/"+on.Id+"/offers", d.token, map[string]any{"salary": pay, "startDate": later}, http.StatusCreated)
		a.placement(http.MethodPost, "/v1/applications/"+on.Id+"/placement", d.token, map[string]any{"startDate": later,
			"money": map[string]any{"salary": pay, "feePercent": "20"}}, http.StatusCreated)
	}

	found, _ := d.lookUp(t, d.owner.Token, "offers", "placements")
	counted := map[string]int{}
	for key := range a.seen(d.owner.Token, d.owner.ID) {
		kind, _, _ := strings.Cut(key, ":")
		counted[kind]++
	}
	for line, says := range map[string]string{"offers": "Offers: 28.", "placements": "Placements: 28."} { // the desk's own one too
		assert.Contains(t, found[line], says)
		assert.Equal(t, 25, strings.Count(found[line], "Pay: MYR 3,100 a month"), "%s", found[line])
		assert.Contains(t, found[line], "(the first 25 of 28; narrow the look-up to see others)")
		assert.Equal(t, 25, counted[strings.TrimSuffix(line, "s")], "%v", counted)
	}
}

// One list holds 500 placements: those of one client are found among more,
// each once, and those JobAdder had are counted but never named.
func TestAClientsPlacementsAreFoundAmongHundreds(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	older := d.a.createJob(d.token, map[string]any{"companyId": d.harmoni.Id, "title": "Ward Clerk"})
	_, err := testutil.Current.Admin.Exec(context.Background(), `INSERT INTO placement (id, tenant_id, job_order_id, imported_from, candidate_name, company_name, job_title, status, start_date, guarantee_days, created_by)
		SELECT 'plc_01jbz6w0m0k8q9x2r3s4t5' || lpad(n::text, 4, '0'), $1, $2, 'jobadder', 'Ravi Kumar', $3, 'Ward Clerk', 'active', $4::date + 30 + n % 300, 90, $5 FROM generate_series(1, 505) n`,
		d.tenant.ID, older.Id, d.harmoni.Name, d.day(0), d.owner.ID)
	require.NoError(t, err)

	const northwind, harmoni = "placements | company: Northwind Trading Sdn Bhd", "placements | company: Harmoni"
	found, all := d.lookUp(t, d.owner.Token, "placements", northwind, harmoni)
	assert.Contains(t, found["placements"], "Placements: 506.")
	assert.Contains(t, found[northwind], "Placements: 1.\n")
	assert.Contains(t, found[northwind], "Fee: MYR 30,000 (20%); Pay: MYR 12,500 a month")
	assert.Contains(t, found[harmoni], "Placements: 505.\n")
	assert.Contains(t, found[harmoni], "- a candidate of the JobAdder archive; As: Ward Clerk")
	assert.NotContains(t, all, "Ravi")
}
