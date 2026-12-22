package jobadder

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPayWordsAreReadFromCamelAndSnakeCase(t *testing.T) {
	for name, want := range map[string]bool{
		"salary": true, "expectedSalaryPer": true, "base_pay": true, "currentRate": true, "OTE": true, "feePercent": true,
		"position": false, "rating": false, "payee": false, "employer": false, "status": false, "paymentTerms": false,
		// What a client is charged, and what a label adds (1.254.0).
		"charge": true, "chargeAmount": true, "clientCharge": true, "Billing amount": true, "markup": true, "Mark up (%)": true, "onCosts": true,
		"superannuation": true, "invoiceAmount": true, "payment": true, "costToClient": true, "Placement charge": true, "Retainer": true,
		"Basic (RM)": true, "Last drawn": true, "Deal value": true, "Budget": true,
		"Basic": true, "Person in charge": false, "Cost centre": false, "Basic information": false, "personInCharge": false, "invoiceNumber": false, "billTo": false, "value": false, "jobTitle": false,
	} {
		assert.Equal(t, want, isPay(name), name)
	}
}

// A custom field that holds pay is taken out whatever shape it comes in.
func TestSplitPayTakesOutACustomFieldInAnyShape(t *testing.T) {
	for _, c := range []struct{ name, record, kept string }{
		{"a label on the field's own definition", `{"custom":[{"field":{"name":"Placement fee"},"value":17.35},{"field":{"name":"Source"},"value":"LinkedIn"}]}`,
			`{"custom":[{"field":{"name":"Source"},"value":"LinkedIn"}]}`},
		{"a key and a value", `{"custom":[{"key":"Salary","value":98765},{"key":"Shift","value":"Night"}]}`, `{"custom":[{"key":"Shift","value":"Night"}]}`},
		{"one custom field, not a list", `{"id":1,"customField":{"name":"Commission","value":24680.13}}`, `{"id":1}`},
		{"a label under another name", `{"custom":[{"fieldId":3,"fieldLabel":"Retainer","answer":"5k"}]}`, `{"custom":[]}`},
		{"the amount of a placement's billing, not who is billed", `{"billing":{"contact":{"firstName":"Mei"},"amount":70003,"terms":"30 days"}}`,
			`{"billing":{"contact":{"firstName":"Mei"},"terms":"30 days"}}`},
		{"a name beside its amount", `{"extras":[{"name":"Retainer","monthly":5000}]}`, `{"extras":[]}`},
	} {
		kept, pay, err := SplitPay([]byte(c.record))
		require.NoError(t, err, c.name)
		assert.Equal(t, c.kept, string(kept), c.name)
		assert.Len(t, pay, 1, c.name)
	}
	for _, same := range []string{ // a name that sounds like pay, holding none
		`{"industries":[{"industryId":3,"name":"Payments"}],"category":{"categoryId":2,"name":"Pricing"}}`,
		`{"job":{"jobId":4,"jobTitle":"Cost Accountant","title":"Pricing Manager"}}`,
	} {
		kept, pay, err := SplitPay([]byte(same))
		require.NoError(t, err)
		assert.Empty(t, pay)
		assert.Equal(t, same, string(kept))
	}
}
