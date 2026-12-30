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

func TestJobAdderRunsSayWhatWasLeftOutOfMakeLive(t *testing.T) {
	var c jobadder.ImportCounts
	var out bytes.Buffer
	printJobAdderCounts(&out, true, c)
	assert.NotContains(t, out.String(), "left out  ", "said only when some are")
	c.Companies.LeftOut, c.Contacts.LeftOut, c.Jobs.LeftOut, c.Placements.LeftOut = 1, 2, 3, 4
	printJobAdderCounts(&out, true, c)
	assert.Contains(t, out.String(), "left out          1 companies, 2 contacts, 3 jobs, 4 placements by someone on the Waiting list\n"+
		"                  (archive only: put them back in Settings > JobAdder import, then make live again)\n")
	assert.NotContains(t, out.String(), "waiting with", "said only when some are")

	out.Reset()
	c = jobadder.ImportCounts{}
	c.Contacts.LeftOutWith, c.Jobs.LeftOutWith, c.Placements.LeftOutWith = 2, 3, 4
	printJobAdderReleased(&out, false, false, jobadder.Released{LeftOut: [4]int{1, 0, 0, 0}, Counts: c})
	assert.Contains(t, out.String(), "left out          1 companies, 0 contacts, 0 jobs, 0 placements by someone on the Waiting list\n")
	assert.Contains(t, out.String(), "left out          0 companies, 2 contacts, 3 jobs, 4 placements waiting with the company or job left out\n")
}

func TestJobAdderHeldRunSaysHowToReleaseIt(t *testing.T) {
	var c jobadder.ImportCounts
	var out bytes.Buffer
	printJobAdderHeld(&out, "tnt_x", c)
	assert.Empty(t, out.String(), "said only when the company's records are held")
	c.Holding = true
	c.Companies.Held, c.Contacts.Held, c.Jobs.Held, c.Placements.Held, c.Invoices.Held = 1, 2, 3, 4, 5
	printJobAdderHeld(&out, "tnt_x", c)
	assert.Contains(t, out.String(), "held              1 companies, 2 contacts, 3 jobs, 4 placements, 5 invoices of jobs held\n")
	assert.Contains(t, out.String(), "hp jobadder-release -company tnt_x")
}

func TestJobAdderReleaseAndClearSayWhatTheyDid(t *testing.T) {
	var r jobadder.Released
	r.Holding, r.Companies, r.Jobs = true, 3, 4
	r.Counts.Companies.Added, r.Counts.Companies.Matched, r.Counts.Invoices.Updated = 2, 1, 6
	var out bytes.Buffer
	printJobAdderReleased(&out, true, false, r)
	s := out.String()
	assert.Contains(t, s, "held              3 companies, 0 contacts, 4 jobs, 0 placements, 0 invoices on no job")
	assert.Contains(t, s, "dry run: would release (nothing was written; still held)")
	assert.Contains(t, s, "companies         2 added, 1 already in HyPlug")
	assert.Contains(t, s, "invoices          6 put on their jobs")

	out.Reset()
	printJobAdderCleared(&out, false, jobadder.Cleared{People: 5, Notes: 2, Files: 3, Jobs: 1, Invoices: 4})
	s = out.String()
	assert.Contains(t, s, "removed from the archive (nothing in HyPlug was touched)")
	assert.Contains(t, s, "people            5 never brought into HyPlug, with 2 notes about no one kept and 3 files")
	assert.Contains(t, s, "records           0 companies, 0 contacts, 1 jobs, 0 placements not made live")
}

func TestJobAdderRunsSayWhatFilesOfRecordsCame(t *testing.T) {
	var c jobadder.ImportCounts
	var out bytes.Buffer
	printJobAdderCounts(&out, false, c)
	assert.NotContains(t, out.String(), "their files", "said only when there are some")
	c.RecordFiles = jobadder.FileCounts{Added: 5, Unchanged: 1, NoOwner: 2, NotKept: []string{"/jobs/7/attachments/9"}}
	c.Given.Contacts, c.Given.Jobs, c.Given.Placements, c.Given.NotPlaced = 2, 1, 1, 1
	c.CompanyFiles.Added = 3
	printJobAdderCounts(&out, false, c)
	assert.Contains(t, out.String(), "their files       5 added to the archive, 1 unchanged, 2 of no contact, job or placement in the archive, 1 not kept\n"+
		"  not kept (too large, or a virus found): /jobs/7/attachments/9\n"+
		"                  2 put with their contact in HyPlug, 1 with their job, 1 with their placement\n"+
		"                  1 files could not go with them (empty, or a virus found): they stay in the archive\n")
	assert.Contains(t, out.String(), "                  their files: 3 added to the archive, 0 unchanged, 0 of no company in the archive, 0 not kept\n")

	out.Reset() // Make live reads no export: only what it gave
	c.RecordFiles, c.CompanyFiles = jobadder.FileCounts{}, jobadder.FileCounts{}
	printJobAdderReleased(&out, false, false, jobadder.Released{Counts: c})
	assert.Contains(t, out.String(), "\ntheir files       2 put with their contact in HyPlug, 1 with their job, 1 with their placement\n")
	out.Reset()
	c.Holding = true
	printJobAdderHeld(&out, "tnt_x", c)
	assert.Contains(t, out.String(), "only those live already were given their files", "a held import gives those live already theirs")
}
