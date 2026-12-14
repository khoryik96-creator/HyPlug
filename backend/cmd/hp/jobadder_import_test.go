package main

import (
	"bytes"
	"math/big"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
)

func TestJobAdderDryRunPrintsTheTotalsPerYear(t *testing.T) {
	var c jobadder.ImportCounts
	c.Jobs.Added, c.Placements.Added, c.Placements.FeesUnread, c.Invoices.Added = 3, 2, 1, 2
	c.Years = map[int]*jobadder.Year{
		2023: {Jobs: 2, Placements: 1, Invoices: 2, Fees: map[string]*big.Rat{"MYR": big.NewRat(500000, 100)},
			Invoiced: map[string]*big.Rat{"MYR": big.NewRat(193450, 100), "SGD": big.NewRat(70, 1)}},
		2022: {Jobs: 1, Placements: 1, Fees: map[string]*big.Rat{}, Invoiced: map[string]*big.Rat{}},
		0:    {Placements: 1, Fees: map[string]*big.Rat{}, Invoiced: map[string]*big.Rat{}},
	}
	var out bytes.Buffer
	printJobAdderCounts(&out, true, c)
	s := out.String()
	assert.Contains(t, s, "dry run: would import (nothing was written)")
	assert.Contains(t, s, "jobs              3 added")
	assert.Contains(t, s, "1 with a salary or fee HyPlug cannot hold as written")
	assert.Regexp(t, `(?s)no date .*2022 .*2023 `, s, "years in order, those with no date first")
	assert.Contains(t, s, "2023          2          1        2  fees MYR 5000.00 / invoiced MYR 1934.50, SGD 70.00")
	assert.Contains(t, s, "2022          1          1        0  fees none / invoiced none")
	assert.NotContains(t, s, "in HyPlug's Bin", "said only when some are")
}

func TestJobAdderRunSaysWhatIsLeftOutForHyPlugsBin(t *testing.T) {
	var c jobadder.ImportCounts
	c.Companies.InBin, c.Contacts.InBin, c.Jobs.InBin, c.Placements.InBin, c.Invoices.InBin = 1, 2, 3, 4, 5
	var out bytes.Buffer
	printJobAdderCounts(&out, true, c)
	assert.Contains(t, out.String(),
		"in HyPlug's Bin   1 companies, 2 contacts (or their company is), 3 jobs, 4 placements and 5 invoices whose company or contact is\n"+
			"                  (archive only: restore it from the Bin and run the import again to bring them in)\n")
}
