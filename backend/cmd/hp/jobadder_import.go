package main

// hp jobadder-import -company tnt_... [-dry-run] [-archive-only] manifest.zip part.zip...
//
// Brings an agency's JobAdder history into its archive (1.196.0) from
// MigratorX's export: the manifest ZIP and every object part ZIP, in any
// order. The export is checked first as MigratorX checks it (every part
// there once, every object's size and SHA-256); a part missing, a stranger
// or a changed file refuses the whole run. Records are kept exactly as
// extracted, keyed by JobAdder's ids: run it again with a newer export and
// it adds what is new and updates what changed, leaving people already
// brought into HyPlug as they are. Companies and contacts are found in
// HyPlug by the duplicate rules' exact keys, else made; jobs, placements
// (their fees in the placement tables) and invoices follow. -dry-run checks
// and counts, and writes nothing. Counts are printed, and the fees and
// amounts invoiced per year: never a record's other values. -archive-only
// (1.205.0) keeps the companies, contacts, jobs, placements and invoices in
// the archive, none made live, until hp jobadder-release; the company's
// hold is remembered, so a later run without it holds too.

import (
	"context"
	"fmt"
	"io"
	"math/big"
	"os"
	"sort"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
)

func runJobAdderImport(ctx context.Context, args []string) error {
	c := command{name: "jobadder-import", synopsis: "-company tnt_... [-dry-run] [-archive-only] manifest.zip part.zip...", min: 2, max: 100000}
	fs := c.flags()
	company := fs.String("company", "", "the company the archive is for (its tnt_ id)")
	dry := fs.Bool("dry-run", false, "check the export and count what would be imported; write nothing")
	hold := fs.Bool("archive-only", false, "keep companies, contacts, jobs, placements and invoices in the archive (none made live) until hp jobadder-release")
	names, err := c.parse(fs, args)
	if err != nil {
		return err
	}
	if !strings.HasPrefix(*company, "tnt_") {
		return fmt.Errorf("-company is required: the company's tnt_ id; usage: hp %s %s", c.name, c.synopsis)
	}
	counts, err := app.ImportJobAdder(ctx, os.Getenv, os.Stderr, jobadder.ImportOptions{
		Tenant: *company, DryRun: *dry, ArchiveOnly: *hold, Manifest: names[0], Parts: names[1:], Progress: os.Stdout,
	})
	if err != nil {
		return err
	}
	printJobAdderCounts(os.Stdout, *dry, counts)
	printJobAdderHeld(os.Stdout, *company, counts)
	return nil
}

// printJobAdderHeld says what a held run kept in the archive, and how to
// make it live.
func printJobAdderHeld(w io.Writer, company string, c jobadder.ImportCounts) {
	if !c.Holding {
		return
	}
	since := ""
	if c.HeldSince != nil {
		since = " (since " + c.HeldSince.UTC().Format("2 Jan 2006 15:04 UTC") + ")"
	}
	did := "nothing was made or changed in HyPlug"
	if d, g := c.Detailed, c.Given; d.Filled+d.Files+g.Contacts+g.Jobs+g.Placements > 0 {
		did = "nothing was made in HyPlug, and only those live already were given their files, and companies what was empty in them"
	}
	_, _ = fmt.Fprintf(w, "\nheld in the archive%s: %s\n", since, did)
	_, _ = fmt.Fprintf(w, "held              %d companies, %d contacts, %d jobs, %d placements, %d invoices of jobs held\n",
		c.Companies.Held, c.Contacts.Held, c.Jobs.Held, c.Placements.Held, c.Invoices.Held)
	_, _ = fmt.Fprintf(w, "                  (a job or placement already in HyPlug is left as it is; a run after the release brings its newer extraction)\n")
	_, _ = fmt.Fprintf(w, "                  later runs hold too; make them live with: hp jobadder-release -company %s\n", company)
}

// printJobAdderCounts says what a run did, or (dry) would do: counts, and
// where JobAdder served the files not kept.
func printJobAdderCounts(w io.Writer, dry bool, c jobadder.ImportCounts) {
	verb := "imported"
	if dry {
		verb = "dry run: would import (nothing was written)"
	}
	p, n, f := c.People, c.Notes, c.Files
	_, _ = fmt.Fprintf(w, "\n%s\n", verb)
	_, _ = fmt.Fprintf(w, "objects checked   %d\n", c.Objects)
	_, _ = fmt.Fprintf(w, "people            %d added, %d updated, %d unchanged, %d kept as brought into HyPlug, %d with pay fields (kept apart)\n",
		p.Added, p.Updated, p.Unchanged, p.Kept, p.WithPay)
	_, _ = fmt.Fprintf(w, "                  %d only referred to (no profile in the export)\n", p.NoProfile)
	if p.Erased > 0 {
		_, _ = fmt.Fprintf(w, "                  %d deleted for good in HyPlug (left out)\n", p.Erased)
	}
	_, _ = fmt.Fprintf(w, "notes             %d added, %d updated, %d unchanged, %d about no one in the archive (not kept)\n",
		n.Added, n.Updated, n.Unchanged, n.NotAboutPeople)
	_, _ = fmt.Fprintf(w, "files             %d added, %d unchanged, %d of no one in the archive, %d not kept\n",
		f.Added, f.Unchanged, f.NoOwner, len(f.NotKept))
	for _, key := range f.NotKept {
		_, _ = fmt.Fprintf(w, "  not kept (too large, or a virus found): %s\n", key)
	}
	if l := c.Later; l != (jobadder.LaterCounts{}) {
		_, _ = fmt.Fprintf(w, "in HyPlug already %d people given %d new notes and %d new CVs, %d CVs left on their JobAdder page (no room, or not taken)\n",
			l.People, l.Notes, l.CVs, l.CVsLeft)
		_, _ = fmt.Fprintf(w, "                  %d in HyPlug's Bin (given theirs by the import after they are restored), %d not given theirs (the next import tries again)\n",
			l.InBin, l.Failed)
	}
	co, ct, j, pl, inv := c.Companies, c.Contacts, c.Jobs, c.Placements, c.Invoices
	_, _ = fmt.Fprintf(w, "companies         %d added, %d already in HyPlug (matched: only what is empty in them is filled), %d unchanged\n", co.Added, co.Matched, co.Unchanged)
	printJobAdderCompanyDetails(w, c)
	_, _ = fmt.Fprintf(w, "contacts          %d added, %d already in HyPlug (matched, left as they are), %d unchanged, %d with no company (archive only)\n",
		ct.Added, ct.Matched, ct.Unchanged, ct.NoCompany)
	if ct.Triaged > 0 {
		_, _ = fmt.Fprintf(w, "                  %d kept in the archive by their health bucket (a release with -contacts brings them in)\n", ct.Triaged)
	}
	_, _ = fmt.Fprintf(w, "jobs              %d added, %d updated, %d unchanged, %d changed in HyPlug since (left as they are), %d with no company (archive only)\n",
		j.Added, j.Updated, j.Unchanged, j.Kept, j.NoCompany)
	_, _ = fmt.Fprintf(w, "placements        %d added, %d updated, %d unchanged, %d with no job, %d with no start date (archive only)\n",
		pl.Added, pl.Updated, pl.Unchanged, pl.NoJob, pl.NoStartDate)
	if n := co.InBin + ct.InBin + j.InBin + pl.InBin + inv.InBin; n > 0 {
		_, _ = fmt.Fprintf(w, "in HyPlug's Bin   %d companies, %d contacts (or their company is), %d jobs, %d placements and %d invoices whose company or contact is\n",
			co.InBin, ct.InBin, j.InBin, pl.InBin, inv.InBin)
		_, _ = fmt.Fprintf(w, "                  (archive only: restore it from the Bin and run the import again to bring them in)\n")
	}
	printJobAdderLeftOut(w, "by someone on the Waiting list", [4]int{co.LeftOut, ct.LeftOut, j.LeftOut, pl.LeftOut})
	printJobAdderLeftOut(w, "waiting with the company or job left out", [4]int{0, ct.LeftOutWith, j.LeftOutWith, pl.LeftOutWith})
	if pl.FeesUnread > 0 {
		_, _ = fmt.Fprintf(w, "                  %d with a salary or fee HyPlug cannot hold as written (kept in the archive, not counted)\n", pl.FeesUnread)
	}
	printJobAdderRecordFiles(w, c)
	_, _ = fmt.Fprintf(w, "invoices          %d added, %d updated, %d unchanged, %d of a job not in HyPlug\n", inv.Added, inv.Updated, inv.Unchanged, inv.NoJob)
	if inv.AmountsUnread > 0 {
		_, _ = fmt.Fprintf(w, "                  %d with no amount and currency to add up (not counted)\n", inv.AmountsUnread)
	}
	a := c.Applications
	_, _ = fmt.Fprintf(w, "job applications  %d added, %d updated, %d unchanged, %d on no job there, %d of someone not in the archive (not kept)\n",
		a.Added, a.Updated, a.Unchanged, a.NoJob, a.NoPerson)
	printJobAdderPut(w, a)
	printJobAdderYears(w, c.Years)
}

// printJobAdderPut says what became of the applications on HyPlug's jobs.
func printJobAdderPut(w io.Writer, a jobadder.ApplicationCounts) {
	_, _ = fmt.Fprintf(w, "                  %d put on their live job in HyPlug, as they stood in JobAdder, %d moved on as they have there since\n", a.Put, a.Moved)
	if a.Held > 0 {
		_, _ = fmt.Fprintf(w, "                  %d in HyPlug that moved on in JobAdder (held: a run after the release brings that)\n", a.Held)
	}
	if a.InBin > 0 {
		_, _ = fmt.Fprintf(w, "                  %d in HyPlug's Bin that moved on in JobAdder (once restored, the next import brings that)\n", a.InBin)
	}
	if a.Failed > 0 {
		_, _ = fmt.Fprintf(w, "                  %d people could not be put on theirs (the next import tries again)\n", a.Failed)
	}
}

// printJobAdderCompanyDetails says what the companies made live were given
// besides their name, and what their files came to.
func printJobAdderCompanyDetails(w io.Writer, c jobadder.ImportCounts) {
	d := c.Detailed
	printJobAdderArchived(w, "                  their files:", "company", c.CompanyFiles)
	_, _ = fmt.Fprintf(w, "                  %d live given what else JobAdder has of them (%d a category), and %d files with their documents\n",
		d.Filled, d.Categories, d.Files)
	if d.FilesNotPlaced > 0 {
		_, _ = fmt.Fprintf(w, "                  %d files could not go with them (empty, or a virus found): they stay in the archive\n", d.FilesNotPlaced)
	}
}

// printJobAdderRecordFiles says what the files of contacts, jobs and
// placements came to (nothing when the export has none).
func printJobAdderRecordFiles(w io.Writer, c jobadder.ImportCounts) {
	head := "their files      "
	if printJobAdderArchived(w, head, "contact, job or placement", c.RecordFiles) {
		head = "                 "
	}
	g := c.Given
	if g.Contacts+g.Jobs+g.Placements+g.NotPlaced > 0 {
		_, _ = fmt.Fprintf(w, "%s %d put with their contact in HyPlug, %d with their job, %d with their placement\n", head, g.Contacts, g.Jobs, g.Placements)
	}
	if g.NotPlaced > 0 {
		_, _ = fmt.Fprintf(w, "                  %d files could not go with them (empty, or a virus found): they stay in the archive\n", g.NotPlaced)
	}
}

// printJobAdderArchived says how many files of some records the archive kept,
// and whether there were any to say it of.
func printJobAdderArchived(w io.Writer, head, of string, f jobadder.FileCounts) bool {
	some := f.Added+f.Unchanged+f.NoOwner+len(f.NotKept) > 0
	if some {
		_, _ = fmt.Fprintf(w, "%s %d added to the archive, %d unchanged, %d of no %s in the archive, %d not kept\n",
			head, f.Added, f.Unchanged, f.NoOwner, of, len(f.NotKept))
	}
	for _, key := range f.NotKept {
		_, _ = fmt.Fprintf(w, "  not kept (too large, or a virus found): %s\n", key)
	}
	return some
}

// printJobAdderLeftOut says how many companies, contacts, jobs and
// placements someone left out on the Waiting list, or wait for one that is
// (nothing when none).
func printJobAdderLeftOut(w io.Writer, what string, n [4]int) {
	if n == [4]int{} {
		return
	}
	_, _ = fmt.Fprintf(w, "left out          %d companies, %d contacts, %d jobs, %d placements %s\n", n[0], n[1], n[2], n[3], what)
	_, _ = fmt.Fprintf(w, "                  (archive only: put them back in Settings > JobAdder import, then make live again)\n")
}

// printJobAdderYears is the export's jobs, placements and invoices per
// year, with the fees (placements not cancelled) and the amounts invoiced
// per currency, to set beside JobAdder's own reports. Fees appear only
// here, in the command's output: never in a log or the audit trail.
func printJobAdderYears(w io.Writer, years map[int]*jobadder.Year) {
	if len(years) == 0 {
		return
	}
	order := make([]int, 0, len(years))
	for y := range years {
		order = append(order, y)
	}
	sort.Ints(order)
	_, _ = fmt.Fprintf(w, "\nper year (every record in the export)\n")
	_, _ = fmt.Fprintf(w, "%-8s %6s %10s %8s  %s\n", "year", "jobs", "placements", "invoices", "fees (not cancelled) / invoiced")
	for _, y := range order {
		t := years[y]
		label := fmt.Sprint(y)
		if y == 0 {
			label = "no date"
		}
		_, _ = fmt.Fprintf(w, "%-8s %6d %10d %8d  fees %s / invoiced %s\n", label, t.Jobs, t.Placements, t.Invoices, totals(t.Fees), totals(t.Invoiced))
	}
}

// totals is each currency's total ("none" when there is none).
func totals(byCurrency map[string]*big.Rat) string {
	if len(byCurrency) == 0 {
		return "none"
	}
	curs := make([]string, 0, len(byCurrency))
	for c := range byCurrency {
		curs = append(curs, c)
	}
	sort.Strings(curs)
	parts := make([]string, len(curs))
	for i, c := range curs {
		parts[i] = c + " " + byCurrency[c].FloatString(2)
	}
	return strings.Join(parts, ", ")
}
