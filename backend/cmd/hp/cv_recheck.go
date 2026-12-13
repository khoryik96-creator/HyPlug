package main

// hp cv-recheck [-company tnt_...] [-wait 10m] [-batch ID]
//
// Reads again, on the server, every CV recruiters corrected or flagged
// ("CV readings corrected" in Settings › System), with the current rules
// (the AI worker's, never the AI; nothing on the CVs or candidates
// changes), and prints per field how many readings now match what the
// recruiter set and how many changed: a new rules version checked on real
// CVs without them leaving the server. Counts and document ids only, never
// values. The AI worker must be running; what it has not read when -wait
// runs out is counted by hp cv-recheck -batch ID later.

import (
	"context"
	"fmt"
	"io"
	"os"
	"strings"
	"text/tabwriter"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
)

func runCVRecheck(ctx context.Context, args []string) error {
	c := command{name: "cv-recheck", synopsis: "[-company tnt_...] [-wait 10m] [-batch ID]"}
	fs := c.flags()
	company := fs.String("company", "", "one company's CVs (its tnt_ id); every company's when left out")
	wait := fs.Duration("wait", 10*time.Minute, "how long to wait for the AI worker to read them all")
	batch := fs.String("batch", "", "count what an earlier run read (its batch, as it printed), queueing nothing")
	if _, err := c.parse(fs, args); err != nil {
		return err
	}
	admin, err := adminPool(ctx)
	if err != nil {
		return err
	}
	defer admin.Close()
	queued := -1 // an earlier run's: how many it queued is not known here
	if *batch == "" {
		if *batch, queued, err = app.QueueCVRecheck(ctx, admin, *company); err != nil {
			return err
		}
		if queued == 0 {
			fmt.Println("no CV readings corrected or flagged yet: nothing to read again")
			return nil
		}
		fmt.Printf("%d CVs queued to be read again with the current rules (batch %s); waiting up to %s\n", queued, *batch, *wait)
		if err := waitForRecheck(ctx, func() (int, error) { return app.CVRecheckRead(ctx, admin, *company, *batch) }, queued, *wait); err != nil {
			return err
		}
	}
	report, err := app.CVRecheck(ctx, admin, *company, *batch)
	if err != nil {
		return err
	}
	return printRecheck(os.Stdout, *batch, queued, report)
}

// waitForRecheck checks every 2 seconds how many are read, until all
// queued are or wait runs out.
func waitForRecheck(ctx context.Context, read func() (int, error), queued int, wait time.Duration) error {
	deadline := time.Now().Add(wait)
	for {
		n, err := read()
		if err != nil || n >= queued || time.Now().After(deadline) {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(2 * time.Second):
		}
	}
}

// printRecheck writes what a re-check found: counts per field and document
// ids, never a value (queued -1: not known).
func printRecheck(w io.Writer, batch string, queued int, r app.CVRecheckReport) error {
	readers := strings.Join(r.Readers, ", ")
	if readers == "" {
		readers = "none yet"
	}
	of := ""
	if queued >= 0 {
		of = fmt.Sprintf(" of %d", queued)
	}
	_, _ = fmt.Fprintf(w, "Read again: %d%s CVs, by %s (batch %s)\n", r.Read, of, readers, batch)
	if queued > r.Read {
		_, _ = fmt.Fprintf(w, "%d not read yet: is the AI worker running? Count them later with hp cv-recheck -batch %s\n", queued-r.Read, batch)
	}
	if unread := r.CVs - r.Read; unread > 0 {
		_, _ = fmt.Fprintf(w, "%d the rules could not read\n", unread)
	}
	if len(r.Fields) > 0 {
		tw := tabwriter.NewWriter(w, 0, 0, 2, ' ', 0)
		_, _ = fmt.Fprintln(tw, "FIELD\tCORRECTED\tNOW MATCH\tCHANGED")
		for _, f := range r.Fields {
			_, _ = fmt.Fprintf(tw, "%s\t%d\t%d\t%d\n", f.Field, f.Corrected, f.NowMatch, f.Changed)
		}
		if err := tw.Flush(); err != nil {
			return err
		}
		_, _ = fmt.Fprintln(w, "NOW MATCH: the reading now is what the recruiter set; CHANGED: it differs from the reading before.")
	}
	if r.ReadWrong > 0 {
		_, _ = fmt.Fprintf(w, "Flagged \"This was read wrong\": %d CVs, %d read differently now\n", r.ReadWrong, r.WrongNowNew)
	}
	for _, f := range r.Fields {
		if docs := r.StillOff[f.Field]; len(docs) > 0 {
			_, _ = fmt.Fprintf(w, "Still not what the recruiter set, %s: %s\n", f.Field, strings.Join(docs, " "))
		}
	}
	return nil
}
