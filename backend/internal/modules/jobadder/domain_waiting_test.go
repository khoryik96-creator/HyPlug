package jobadder

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestReadWaitingReadsEachKindAsWritten(t *testing.T) {
	c := ReadWaiting("companies", "1001", []byte(`{"companyId":1001,"name":"Northwind Trading Sdn Bhd","industries":[{"name":"Wholesale"},"Retail"],`+
		`"primaryAddress":{"city":"Petaling Jaya","state":"Selangor","country":{"name":"Malaysia"}},"status":{"name":"Client"}}`))
	assert.Equal(t, "Northwind Trading Sdn Bhd", c.Name)
	assert.Equal(t, "Wholesale, Retail", *c.Industry)
	assert.Equal(t, "Petaling Jaya, Selangor, Malaysia", *c.Location)
	assert.Equal(t, "Client", *c.Status)

	p := ReadWaiting("contacts", "1102", []byte(`{"contactId":1102,"phone":"03-5555 0000","createdAt":"2019-03-01T00:00:00Z"}`))
	assert.Equal(t, "JobAdder 1102", p.Name, "no name: its id")
	assert.Equal(t, "03-5555 0000", *p.Phone, "the phone when no mobile")
	assert.Equal(t, 2019, p.LastActive.Year(), "made, when never changed")

	pl := ReadWaiting("placements", "1501", []byte(`{"placementId":1501,"job":{"jobId":1401,"jobTitle":"Warehouse Manager","company":{"companyId":1002,"name":"Bluewater Logistics"}},`+
		`"candidate":{"candidateId":7,"firstName":"Dana","lastName":"Lim"},"startDate":"2016-05-02","fee":{"amount":24680.13,"currency":"MYR"}}`))
	assert.Equal(t, [3]string{"Dana Lim", "Warehouse Manager", "Bluewater Logistics"}, [3]string{pl.Name, *pl.Job, *pl.Company})
	assert.Equal(t, "2016-05-02", pl.Date.Format("2006-01-02"))
	assert.Equal(t, [3]string{"7", "1401", "1002"}, [3]string{pl.personRef.ID, pl.jobRef.ID, pl.companyRef.ID})
}

// The list says a chosen status as the form and the rest of HyPlug do
// (web/src/labels.ts: JOB_STATUS, PLACEMENT_STATUS), else JobAdder's own.
func TestAWaitingStatusThatWasChosenIsSaidInHyPlugsWords(t *testing.T) {
	for entity, words := range map[string]map[string]string{
		"jobs":       {"open": "Open", "on_hold": "On hold", "filled": "Filled", "closed": "Closed"},
		"placements": {"active": "Placed", "cancelled": "Did not start"},
	} {
		for status, word := range words {
			w := ReadWaiting(entity, "1501", applied(t, entity, `{"status":{"name":"Approved"}}`, Edits{"status": val(status)}))
			assert.Equal(t, word, *w.Status, "%s: %s", entity, status)
		}
		assert.Equal(t, "Approved", *ReadWaiting(entity, "1501", []byte(`{"status":{"name":"Approved"}}`)).Status, entity)
	}
}

// waitingValues are a record's fields in its details, as "path=value".
func waitingValues(t *testing.T, record string, forgotten bool) []string {
	t.Helper()
	fields, err := WaitingFields([]byte(record), forgotten)
	require.NoError(t, err)
	all := []string{}
	for _, f := range fields {
		all = append(all, strings.Join(f.Path, ".")+"="+f.Value)
	}
	return all
}

func TestWaitingFieldsLeaveOutPay(t *testing.T) {
	assert.Equal(t, []string{"placementId=1501", "startDate=2016-05-02"},
		waitingValues(t, `{"placementId":1501,"salary":{"rate":98765},"fee":{"amount":24680.13},"startDate":"2016-05-02"}`, false))
	assert.Equal(t, []string{"custom.0.name=Expected", "custom.0.value=[amount removed]", "summary=Agreed at [amount removed] a month, 12 staff"},
		waitingValues(t, `{"custom":[{"name":"Expected","value":"RM 9,000"}],"summary":"Agreed at RM 8,765 a month, 12 staff"}`, false),
		"an amount of money in a field of any name, or in a text")
}

func TestWaitingFieldsOfAPlacementOfSomeoneForgottenSayNothingAboutThem(t *testing.T) {
	assert.Equal(t, []string{"placementId=1501", "candidate.candidateId=7", "job.jobId=1401", "job.jobTitle=Warehouse Manager", "status.name=Approved",
		"startDate=2016-05-02"},
		waitingValues(t, `{"placementId":1501,"candidate":{"candidateId":7,"firstName":"Dana","email":"dana@mail.example"},`+
			`"job":{"jobId":1401,"jobTitle":"Warehouse Manager","contact":{"firstName":"Mei"}},"status":{"name":"Approved"},"startDate":"2016-05-02",`+
			`"summary":"left because of illness","custom":[{"name":"Mobile","value":"012-555 0007"}]}`, true))
}

func TestWaitingWordsTakeLikeCharactersAsWritten(t *testing.T) {
	assert.Equal(t, []string{"dana\\_lim", "50\\%"}, WaitingWords("  dana_lim 50% "))
	assert.Equal(t, []string{}, WaitingWords(" "))
}
