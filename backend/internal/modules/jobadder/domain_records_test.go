package jobadder

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestJobStatusReadsJobAdderStatusesIntoHyPlugs(t *testing.T) {
	yes, no := true, false
	s := func(v string) *string { return &v }
	for _, c := range []struct {
		name   *string
		active *bool
		want   string
	}{
		{s("Closed - Filled"), &no, "filled"},
		{s("Placed"), nil, "filled"},
		{s("Unfilled"), &yes, "open"}, // one word, not "filled": by the flag
		{s("Open"), &no, "open"},
		{s("Cancelled by client"), &yes, "closed"},
		{s("Lost"), nil, "closed"},
		{s("On Hold"), &yes, "on_hold"}, // HyPlug's own on hold, in any case or spacing
		{s("On Hold"), &no, "on_hold"},
		{s("on hold"), nil, "on_hold"},
		{s("OnHold"), nil, "on_hold"},
		{s("ONHOLD"), nil, "on_hold"},
		{s("Open - On Hold"), &yes, "on_hold"},
		{s("Holding pattern"), &yes, "open"}, // not on hold: by the flag
		{s("Inactive"), &yes, "closed"},
		{nil, nil, "closed"}, // an old job with no status is not worked on
	} {
		assert.Equal(t, c.want, JobStatus(c.name, c.active), "%v %v", c.name, c.active)
	}
}

func TestReadMoneyKeepsOnlyWhatHyPlugCanHoldAsWritten(t *testing.T) {
	m := ReadMoney([]byte(`{"salary":{"ratePer":"Year","rate":120000,"currency":"MYR"},"fee":{"amount":18765.43,"percent":15.64,"currency":"MYR"}}`))
	assert.Equal(t, "120000", *m.SalaryAmount)
	assert.Equal(t, "year", *m.SalaryPeriod)
	assert.Equal(t, "18765.43", *m.FeeAmount)
	assert.Equal(t, "15.64", *m.FeePercent)
	assert.False(t, m.Unread)

	m = ReadMoney([]byte(`{"fee":{"amount":5000,"percent":15,"currency":"MYR"}}`))
	assert.Equal(t, "5000", *m.FeeAmount)
	assert.Nil(t, m.FeePercent, "a percentage with no salary: HyPlug keeps one only beside both")
	assert.True(t, m.Unread)

	m = ReadMoney([]byte(`{"salary":{"ratePer":"Hour","rate":"55.5","currency":"SGD"},"feeAmount":1200}`))
	assert.Equal(t, "55.5", *m.SalaryAmount)
	assert.Equal(t, "hour", *m.SalaryPeriod)
	assert.Equal(t, "SGD", *m.FeeCurrency, "a fee with no currency is in the salary's")
	assert.False(t, m.Unread)

	for _, record := range []string{
		`{"fee":{"amount":1234.567,"currency":"MYR"}}`, // three decimals: not as written
		`{"fee":{"amount":"RM 5,000","currency":"MYR"}}`,
		`{"fee":{"amount":5000,"currency":"myr"}}`,
		`{"fee":{"amount":1e4,"currency":"MYR"}}`,
		`{"salary":{"ratePer":"Fortnight","rate":5000,"currency":"MYR"}}`,
		`{"fee":{"percent":20}}`,
	} {
		m := ReadMoney([]byte(record))
		assert.True(t, m.Unread, record)
		assert.Nil(t, m.FeeAmount, record)
		assert.Nil(t, m.SalaryAmount, record)
	}
	assert.Equal(t, Money{}, ReadMoney([]byte(`{"placementId":1}`)), "none given: nothing unread")
}

func TestReadPlacement(t *testing.T) {
	p := ReadPlacement([]byte(`{"placementId":801,"job":{"jobId":701,"jobTitle":"Finance Manager","company":{"companyId":501,"name":"Contoh"}},` +
		`"candidate":{"candidateId":7,"firstName":"Aina","lastName":"Rahman"},"status":{"name":"Approved"},"workType":{"name":"Temp"},` +
		`"startDate":"2022-05-02","guaranteeEndDate":"2022-07-31T00:00:00"}`))
	assert.Equal(t, "701", p.Job.ID)
	assert.Equal(t, "7", p.Person.ID)
	assert.Equal(t, "Aina Rahman", *p.PersonName)
	assert.Equal(t, "Contoh", *p.CompanyName)
	assert.Equal(t, "Finance Manager", *p.JobTitle)
	assert.True(t, p.Contract)
	assert.False(t, p.Cancelled)
	assert.Equal(t, 90, p.GuaranteeDays, "the guarantee's end less the start")

	p = ReadPlacement([]byte(`{"job":{"jobId":"9"},"status":"Cancelled","startDate":"2023-01-01","guaranteeDays":900}`))
	assert.True(t, p.Cancelled)
	assert.Equal(t, 365, p.GuaranteeDays, "HyPlug's longest")
	assert.Equal(t, 0, ReadPlacement([]byte(`{"startDate":"2023-01-01"}`)).GuaranteeDays)
}

func TestReadClientsAndJobs(t *testing.T) {
	c := ReadCompany([]byte(`{"companyId":501,"name":"Contoh Foods","primaryAddress":{"url":"contoh.example","phone":"03-1"}}`))
	assert.Equal(t, "contoh.example", *c.Website)
	assert.Equal(t, "03-1", *c.Phone)
	ct := ReadContact([]byte(`{"contactId":601,"firstName":"Mei","lastName":"Tan","position":"HR","company":{"companyId":501,"name":"Contoh"}}`))
	assert.Equal(t, "501", ct.Company.ID)
	assert.Equal(t, "HR", *ct.Title)
	j := ReadJob([]byte(`{"jobId":701,"title":"Driver","company":{"companyId":5},"contact":{"contactId":6,"firstName":"Mei"},` +
		`"status":{"name":"Open","active":true},"location":{"name":"Shah Alam"}}`))
	assert.Equal(t, "Driver", *j.Title)
	assert.Equal(t, "6", j.Contact.ID)
	assert.Equal(t, "Mei", *j.Contact.Name)
	assert.Equal(t, "Shah Alam", *j.Location)
	require.NotNil(t, j.Active)
	assert.True(t, *j.Active)
}

func TestInvoices(t *testing.T) {
	list := InvoiceItems([]byte(`{"items":[{"invoiceId":1,"amount":100.5},{"invoiceId":2}]}`), false)
	require.Len(t, list, 2)
	inv := ReadInvoice(list[0])
	assert.Equal(t, "1", inv.ID)
	assert.Equal(t, "100.5", *inv.Amount)
	assert.Len(t, InvoiceItems([]byte(`[{"invoiceId":3}]`), false), 1)
	assert.Len(t, InvoiceItems([]byte(`{"invoiceId":4,"number":"INV-4"}`), true), 1)
	assert.True(t, Exact("-120.50"), "a credit")
	assert.False(t, Exact("1,200"))
}

func TestDatesAreTheDaysAsWrittenWhateverTheirZone(t *testing.T) {
	p := ReadPlacement([]byte(`{"startDate":"2022-05-02T00:00:00+08:00","endDate":"2022-11-01T00:00:00+08:00",` +
		`"guaranteeEndDate":"2022-07-31T00:00:00+08:00"}`))
	require.NotNil(t, p.StartDate)
	require.NotNil(t, p.EndDate)
	assert.Equal(t, "2022-05-02", p.StartDate.Format("2006-01-02"), "midnight in Kuala Lumpur is still 2 May, not 1 May in UTC")
	assert.Equal(t, "2022-11-01", p.EndDate.Format("2006-01-02"))
	assert.Equal(t, 90, p.GuaranteeDays)

	inv := ReadInvoice([]byte(`{"invoiceId":1,"invoiceDate":"2023-01-01T00:00:00+08:00"}`))
	require.NotNil(t, inv.On)
	assert.Equal(t, 2023, inv.On.Year(), "an invoice of New Year's Day counts in its own year")
	assert.Equal(t, "2023-01-01", inv.On.Format("2006-01-02"))

	p = ReadPlacement([]byte(`{"startDate":"2022-05-02"}`))
	assert.Equal(t, "2022-05-02", p.StartDate.Format("2006-01-02"))
}
