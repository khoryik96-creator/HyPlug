package main

// hp jobadder-import -company tnt_... [-dry-run] manifest.zip part.zip...
//
// Brings an agency's JobAdder history into its archive (1.193.0) from
// MigratorX's export: the manifest ZIP and every object part ZIP, in any
// order. The export is checked first as MigratorX checks it (every part
// there once, every object's size and SHA-256); a part missing, a stranger
// or a changed file refuses the whole run. Records are kept exactly as
// extracted, keyed by JobAdder's ids: run it again with a newer export and
// it adds what is new and updates what changed, leaving people already
// brought into HyPlug as they are. -dry-run checks and counts, and writes
// nothing. Counts only are printed, never a value.

import (
	"context"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
)

func runJobAdderImport(ctx context.Context, args []string) error {
	c := command{name: "jobadder-import", synopsis: "-company tnt_... [-dry-run] manifest.zip part.zip...", min: 2, max: 100000}
	fs := c.flags()
	company := fs.String("company", "", "the company the archive is for (its tnt_ id)")
	dry := fs.Bool("dry-run", false, "check the export and count what would be imported; write nothing")
	names, err := c.parse(fs, args)
	if err != nil {
		return err
	}
	if !strings.HasPrefix(*company, "tnt_") {
		return fmt.Errorf("-company is required: the company's tnt_ id; usage: hp %s %s", c.name, c.synopsis)
	}
	counts, err := app.ImportJobAdder(ctx, os.Getenv, os.Stderr, jobadder.ImportOptions{
		Tenant: *company, DryRun: *dry, Manifest: names[0], Parts: names[1:], Progress: os.Stdout,
	})
	if err != nil {
		return err
	}
	printJobAdderCounts(os.Stdout, *dry, counts)
	return nil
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
	_, _ = fmt.Fprintf(w, "notes             %d added, %d updated, %d unchanged, %d about no one in the archive (not kept)\n",
		n.Added, n.Updated, n.Unchanged, n.NotAboutPeople)
	_, _ = fmt.Fprintf(w, "files             %d added, %d unchanged, %d of no one in the archive, %d not kept\n",
		f.Added, f.Unchanged, f.NoOwner, len(f.NotKept))
	for _, key := range f.NotKept {
		_, _ = fmt.Fprintf(w, "  not kept (too large, or a virus found): %s\n", key)
	}
}
