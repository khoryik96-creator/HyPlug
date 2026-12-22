package redact

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestACVShowsASalaryOnlyWithTheirPayBesideAWordForIt(t *testing.T) {
	for _, in := range []string{
		"Expected Salary: MYR 6,500",
		"Expected Salary\nMYR 6500 per month",
		"Current salary | RM5k",
		"Gaji diharapkan: 4500",
		"Gaji terakhir RM3,200 sebulan",
		"Last drawn pay RM8.5k",
		"Expected package (monthly): 9,000",
		"Expected salary: 2000", // looks like a year
		"Expected Salary\n4500\nNotice period: 1 month",
		"Salary (RM): 5000",
		"Salary: 5500 per month",
		"Salary expectation: RM6000",
		"Expected Salary : RM 5,000 - RM 6,000",
		"Expected salary: negotiable from RM 5,000",
		"Looking for an expected salary of RM 7,000",
		"Current basic salary is RM 4,300 plus allowance",
		"Expected Salary – 5.5k",
		"Expected Salary:\u00a0RM\u00a05,000",
		"Current Salary: SGD 4,800 | Expected Salary: SGD 5,500",
		"Expected salary: JPY 500,000",
		"Expected salary: CHF 9,000",
		"Current salary: 9,000 swiss francs",
		"Expected salary (AED): 25,000 a month",
		"Salary benchmarking for 300 staff\nExpected salary: RM 7,000",
	} {
		assert.True(t, ShowsSalary(in), in)
	}
	for _, in := range []string{
		"Salary administration for 300 staff",
		"Salary administration for 3000 staff",
		"Process monthly salary for 1,500 employees",
		"Payroll & salary processing (1,200 headcount)",
		"Salary (1,200 headcount)",
		"Reduced salary cost by RM 20,000",
		"Processed salary of RM 450,000 a month",
		"Salary: RM 1.2 million a month",
		"Processed salary for staff, cut errors since 2019",
		"Payroll and salary, 2019 - 2021",
		"Managed compensation and benefits for 3000 staff",
		"Salary: negotiable",
		"Expected Salary : Negotiable\nPhone: 0123456789",
		"Expected Salary : Negotiable\n0123456789",
		"Expected Salary: Negotiable\n50250 Kuala Lumpur",
		"Expected Salary:\n\n50250 Kuala Lumpur",
		"Current salary\n0123456789",
		"Current salary\n60123456789",
		"Saved RM 1.2 million on audit fees",
		"Salary benchmarking. Cut costs by RM 20,000",
		"Annual salary increments of 5% for 2,000 staff",
	} {
		assert.False(t, ShowsSalary(in), in)
	}
}
