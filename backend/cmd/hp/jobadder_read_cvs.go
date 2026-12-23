package main

// hp jobadder-read-cvs -company tnt_... [-limit N] [-again] [-ai N] [-dry-run] [-wait 10m]
//
// The archive's CV check (1.206.0): reads each archive person's newest
// résumé with HyPlug's CV reader, in the background (the AI worker: the
// free rules), before anyone is brought in, and sorts each field against
// JobAdder's. Nobody becomes a candidate. The paid AI is not asked, unless
// -ai says how many of them it reads too (1.254.15: the most recently active
// first, within a budget it prints; the rest by the rules). Someone read
// already is left unless -again. -limit reads that many at most (try 200
// first), -dry-run only counts, -wait waits that long for the readings and
// prints the groups (counts only, never a value); the review is in HyPlug
// (the archive's CV check page).

import (
	"context"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
)

func runJobAdderReadCVs(ctx context.Context, args []string) error {
	c := command{name: "jobadder-read-cvs", synopsis: "-company tnt_... [-limit N] [-again] [-ai N] [-dry-run] [-wait 10m]"}
	fs := c.flags()
	company := fs.String("company", "", "the company whose archive to read (its tnt_ id)")
	limit := fs.Int("limit", 0, "read at most this many people (all when 0)")
	again := fs.Bool("again", false, "read again people read before")
	ai := fs.Int("ai", 0, "have the paid AI read this many of them too, the most recently active first (none when 0)")
	dry := fs.Bool("dry-run", false, "count who would be read; queue nothing")
	wait := fs.Duration("wait", 0, "wait this long for the readings, then print what they sorted")
	if _, err := c.parse(fs, args); err != nil {
		return err
	}
	if !strings.HasPrefix(*company, "tnt_") {
		return fmt.Errorf("-company is required: the company's tnt_ id; usage: hp %s %s", c.name, c.synopsis)
	}
	if *limit < 0 {
		return fmt.Errorf("-limit cannot be below 0")
	}
	if *ai < 0 || *ai > 100_000 {
		return fmt.Errorf("-ai must be between 0 and 100,000")
	}
	counts, summary, err := app.ReadJobAdderCVs(ctx, os.Getenv, os.Stderr, *company,
		jobadder.ReadOptions{Limit: *limit, Again: *again, DryRun: *dry, AICVs: *ai}, *wait)
	if err != nil {
		return err
	}
	printReadCVs(os.Stdout, *dry, counts, summary)
	return nil
}

// printReadCVs says what a run queued (or, dry, would) and how far the
// check is: counts only.
func printReadCVs(w io.Writer, dry bool, c jobadder.ReadCounts, s jobadder.CheckSummary) {
	verb := "queued to be read"
	if dry {
		verb = "dry run: would be read (nothing was queued)"
	}
	_, _ = fmt.Fprintf(w, "%-18s %d\n", verb, c.Queued)
	_, _ = fmt.Fprintf(w, "%-18s %d read before (left; -again reads them again), %d with no résumé, %d too large to read\n",
		"left", c.AlreadyRead, c.NoResume, c.TooLarge)
	if c.WithAI == 0 {
		_, _ = fmt.Fprintf(w, "%-18s not used: the free rules read them (-ai N has it read N of them too)\n", "paid AI")
	} else {
		_, _ = fmt.Fprintf(w, "%-18s %d of them, about %d tokens (it stops at %d), of %d left this month; the rest by the free rules\n",
			"paid AI", c.WithAI, c.AITokens, c.AIMost, c.AILeft)
	}
	_, _ = fmt.Fprintf(w, "\narchive           %d people, %d with files of their own; résumés %d read, %d being read, %d could not be read\n",
		s.People, s.WithResume, s.Read, s.Reading, s.Failed)
	if s.Reading > 0 && !dry {
		_, _ = fmt.Fprintln(w, "                  (still being read: is the AI worker running? run again with -wait 10m, or see the archive's CV check page)")
	}
	for _, g := range s.Groups {
		_, _ = fmt.Fprintf(w, "%18s %d %s\n", "", g.Count, groupLabel(g))
	}
}

// groupLabel names a group as the review page does (web/src/components/jobadder/cvCheck.ts).
func groupLabel(g jobadder.CheckGroup) string {
	fields := map[string]string{"name": "names", "title": "job titles", "employer": "employers", "location": "locations",
		"email": "emails", "phone": "phone numbers"}
	what := fields[g.Field]
	switch {
	case g.Kind == jobadder.KindConflict && g.State == jobadder.StatePending:
		return what + " that don't match their CV"
	case g.Kind == jobadder.KindConflict && g.State == jobadder.StateAccepted:
		return what + " that didn't match: the CV's taken"
	case g.Kind == jobadder.KindConflict:
		return what + " that didn't match: JobAdder's kept"
	case g.State == jobadder.StateAccepted:
		return what + " fixed from the CV"
	}
	return what + " fixes undone: JobAdder's kept"
}
