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
	assert.Equal(t, [3]string{"7", "1401", "1002"}, [3]string{pl.personRef, pl.jobRef, pl.companyRef})
}

func TestWaitingFieldsLeaveOutPay(t *testing.T) {
	fields, err := WaitingFields([]byte(`{"placementId":1501,"salary":{"rate":98765},"fee":{"amount":24680.13},"startDate":"2016-05-02"}`))
	require.NoError(t, err)
	var all []string
	for _, f := range fields {
		all = append(all, strings.Join(f.Path, ".")+"="+f.Value)
	}
	assert.Equal(t, []string{"placementId=1501", "startDate=2016-05-02"}, all)
}

func TestWaitingWordsTakeLikeCharactersAsWritten(t *testing.T) {
	assert.Equal(t, []string{"dana\\_lim", "50\\%"}, WaitingWords("  dana_lim 50% "))
	assert.Equal(t, []string{}, WaitingWords(" "))
}
