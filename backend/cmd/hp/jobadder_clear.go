package main

// hp jobadder-clear -company tnt_... -dry-run|-yes (1.205.0)
//
// Removes the company's JobAdder archive records never brought into or made
// live in HyPlug, and their stored files, so that a trial can be wiped and
// run again: the people never brought in (nor deleted for good in HyPlug,
// nor named by a placement made live), their notes and files, the
// companies, contacts, jobs and placements not made live, and the invoices
// on no job. Nothing live is touched, nor any archive row linked to it.
// -dry-run counts what would go; the real run needs -yes. Counts only.

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
)

func runJobAdderClear(ctx context.Context, args []string) error {
	c := command{name: "jobadder-clear", synopsis: "-company tnt_... -dry-run|-yes", min: 0, max: 0}
	fs := c.flags()
	company := fs.String("company", "", "the company whose archive to clear (its tnt_ id)")
	dry := fs.Bool("dry-run", false, "count what would be removed; remove nothing")
	yes := fs.Bool("yes", false, "remove them (cannot be undone: the export must be imported again)")
	if _, err := c.parse(fs, args); err != nil {
		return err
	}
	if !strings.HasPrefix(*company, "tnt_") {
		return fmt.Errorf("-company is required: the company's tnt_ id; usage: hp %s %s", c.name, c.synopsis)
	}
	if *dry == *yes {
		return errors.New("say -dry-run to count what would be removed, or -yes to remove it (it cannot be undone)")
	}
	out, err := app.ClearJobAdder(ctx, os.Getenv, os.Stderr, jobadder.ClearOptions{Tenant: *company, DryRun: *dry, Log: os.Stderr})
	if err != nil {
		return err
	}
	printJobAdderCleared(os.Stdout, *dry, out)
	return nil
}

func printJobAdderCleared(w io.Writer, dry bool, c jobadder.Cleared) {
	verb := "removed from the archive (nothing in HyPlug was touched)"
	if dry {
		verb = "dry run: would remove from the archive (nothing was removed)"
	}
	_, _ = fmt.Fprintf(w, "%s\n", verb)
	_, _ = fmt.Fprintf(w, "people            %d never brought into HyPlug, with %d notes about no one kept and %d files\n", c.People, c.Notes, c.Files)
	_, _ = fmt.Fprintf(w, "records           %d companies, %d contacts, %d jobs, %d placements not made live\n", c.Companies, c.Contacts, c.Jobs, c.Placements)
	_, _ = fmt.Fprintf(w, "invoices          %d on no job\n", c.Invoices)
	_, _ = fmt.Fprintf(w, "job applications  %d of the people removed\n", c.Applications)
	_, _ = fmt.Fprintf(w, "import runs       %d nothing kept comes from any more\n", c.Runs)
	if c.FilesNotRemoved > 0 {
		_, _ = fmt.Fprintf(w, "                  %d stored files could not be removed from the file store (named above; only space)\n", c.FilesNotRemoved)
	}
}
