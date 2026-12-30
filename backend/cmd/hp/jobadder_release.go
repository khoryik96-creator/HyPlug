package main

// hp jobadder-release -company tnt_... [-dry-run] (1.205.0)
//
// Makes live what hp jobadder-import -archive-only held in the company's
// JobAdder archive: its companies and contacts found in HyPlug by the
// duplicate rules' exact keys or made, then its jobs and placements, and
// its invoices put on their jobs, and the people brought into HyPlug on the
// jobs they were on, through the same import functions and
// rules as a plain run (each found or made once, HyPlug's Bin respected,
// nothing fires). The hold then ends: later runs make records live again.
// -dry-run prints what is held and what the release would do, and writes
// nothing. Counts only.

import (
	"context"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
)

func runJobAdderRelease(ctx context.Context, args []string) error {
	c := command{name: "jobadder-release", synopsis: "-company tnt_... [-dry-run] [-contacts keep,check|all]", min: 0, max: 0}
	fs := c.flags()
	company := fs.String("company", "", "the company whose archive holds the records (its tnt_ id)")
	dry := fs.Bool("dry-run", false, "print what is held and what the release would make live; write nothing")
	which := fs.String("contacts", "keep,check", "the contacts' health buckets made live (keep, check, moved, dead; all: every contact); "+
		"contacts never scored (hp jobadder-contacts) are made live as before")
	if _, err := c.parse(fs, args); err != nil {
		return err
	}
	if !strings.HasPrefix(*company, "tnt_") {
		return fmt.Errorf("-company is required: the company's tnt_ id; usage: hp %s %s", c.name, c.synopsis)
	}
	buckets, err := releaseBuckets(*which)
	if err != nil {
		return err
	}
	out, err := app.ReleaseJobAdder(ctx, os.Getenv, os.Stderr, jobadder.ReleaseOptions{Tenant: *company, DryRun: *dry, Progress: os.Stdout,
		Buckets: buckets})
	if err != nil {
		return err
	}
	printJobAdderReleased(os.Stdout, *dry, buckets != nil, out)
	return nil
}

// printJobAdderReleased says what was held and what the release did (or,
// dry, would do).
func printJobAdderReleased(w io.Writer, dry, triage bool, r jobadder.Released) {
	if !r.Holding {
		_, _ = fmt.Fprintf(w, "\nthis company's JobAdder records were not held (no -archive-only run since the last release)\n")
	}
	_, _ = fmt.Fprintf(w, "held              %d companies, %d contacts, %d jobs, %d placements, %d invoices on no job\n",
		r.Companies, r.Contacts, r.Jobs, r.Placements, r.InvoicesHeld)
	verb := "released (the hold has ended: later runs make records live)"
	if dry {
		verb = "dry run: would release (nothing was written; still held)"
	}
	c := r.Counts
	co, ct, j, pl := c.Companies, c.Contacts, c.Jobs, c.Placements
	_, _ = fmt.Fprintf(w, "\n%s\n", verb)
	_, _ = fmt.Fprintf(w, "companies         %d added, %d already in HyPlug (matched: only what is empty in them is filled)\n", co.Added, co.Matched)
	printJobAdderCompanyDetails(w, c)
	_, _ = fmt.Fprintf(w, "contacts          %d added, %d already in HyPlug (matched, left as they are), %d with no company (archive only)\n",
		ct.Added, ct.Matched, ct.NoCompany)
	if ct.Triaged > 0 {
		_, _ = fmt.Fprintf(w, "                  %d kept in the archive by their health bucket (moved or dead: release them with -contacts)\n", ct.Triaged)
	}
	if triage && r.ContactsScored == 0 && r.Contacts > 0 {
		_, _ = fmt.Fprintf(w, "                  no contact was scored (hp jobadder-contacts), so every one was taken\n")
	}
	_, _ = fmt.Fprintf(w, "jobs              %d added, %d with no company (archive only)\n", j.Added, j.NoCompany)
	if j.Relinked > 0 {
		_, _ = fmt.Fprintf(w, "                  %d already in HyPlug given their contact, released now\n", j.Relinked)
	}
	_, _ = fmt.Fprintf(w, "placements        %d added, %d with no job, %d with no start date (archive only)\n", pl.Added, pl.NoJob, pl.NoStartDate)
	printJobAdderRecordFiles(w, c)
	_, _ = fmt.Fprintf(w, "invoices          %d put on their jobs\n", c.Invoices.Updated)
	_, _ = fmt.Fprintf(w, "job applications\n")
	printJobAdderPut(w, c.Applications)
	if n := co.InBin + ct.InBin + j.InBin + pl.InBin; n > 0 {
		_, _ = fmt.Fprintf(w, "in HyPlug's Bin   %d companies, %d contacts (or their company is), %d jobs, %d placements whose company or contact is\n",
			co.InBin, ct.InBin, j.InBin, pl.InBin)
		_, _ = fmt.Fprintf(w, "                  (archive only: restore it from the Bin and run the import again to bring them in)\n")
	}
	printJobAdderLeftOut(w, "by someone on the Waiting list", r.LeftOut)
	printJobAdderLeftOut(w, "waiting with the company or job left out", [4]int{0, ct.LeftOutWith, j.LeftOutWith, pl.LeftOutWith})
	if pl.FeesUnread > 0 {
		_, _ = fmt.Fprintf(w, "                  %d with a salary or fee HyPlug cannot hold as written (kept in the archive, not counted)\n", pl.FeesUnread)
	}
}

// releaseBuckets reads -contacts: a list of buckets, or all (nil: every contact).
func releaseBuckets(value string) ([]string, error) {
	if strings.TrimSpace(value) == "all" {
		return nil, nil
	}
	out := []string{}
	for _, b := range strings.Split(value, ",") {
		b = strings.TrimSpace(strings.TrimSuffix(b, "?"))
		switch b {
		case jobadder.BucketKeep, jobadder.BucketCheck, jobadder.BucketMoved, jobadder.BucketDead:
			out = append(out, b)
		case "":
		default:
			return nil, fmt.Errorf("-contacts: %q is no bucket (keep, check, moved, dead, or all)", b)
		}
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("-contacts: name a bucket (keep, check, moved, dead) or all")
	}
	return out, nil
}
