package main

// hp jobadder-contacts -company tnt_... [-recent 3] [-dead 5] [-no-dns] [-dry-run] (1.226.0)
//
// Scores every JobAdder contact in the company's archive that is not live
// (health rules: when they were last active, the jobs they gave and the
// placements on them, their email, their name, their company's website,
// duplicates; no AI, no email sent) and puts each in a bucket: keep, check,
// moved or dead. hp jobadder-release -contacts keep,check then makes live
// only those buckets. Prints counts, the reasons most often given and the
// companies with the most contacts moved or dead; never a person's name.

import (
	"context"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
)

func runJobAdderContacts(ctx context.Context, args []string) error {
	c := command{name: "jobadder-contacts", synopsis: "-company tnt_... [-recent 3] [-dead 5] [-no-dns] [-dry-run]", min: 0, max: 0}
	fs := c.flags()
	company := fs.String("company", "", "the company whose archive holds the contacts (its tnt_ id)")
	recent := fs.Int("recent", 3, "active in this many years counts as recent")
	dead := fs.Int("dead", 5, "nothing for this many years counts as old")
	noDNS := fs.Bool("no-dns", false, "do not ask email domains whether they receive mail (emails are then 'not checked')")
	dry := fs.Bool("dry-run", false, "score and report; keep nothing")
	if _, err := c.parse(fs, args); err != nil {
		return err
	}
	if !strings.HasPrefix(*company, "tnt_") {
		return fmt.Errorf("-company is required: the company's tnt_ id; usage: hp %s %s", c.name, c.synopsis)
	}
	if *recent < 1 || *dead <= *recent {
		return fmt.Errorf("-recent must be at least 1 and -dead more than -recent")
	}
	rules := jobadder.HealthRules{RecentYears: *recent, DeadYears: *dead, Now: time.Now()}
	out, err := app.ScoreJobAdderContacts(ctx, os.Getenv, os.Stderr, jobadder.HealthOptions{Tenant: *company, Rules: rules,
		NoDNS: *noDNS, DryRun: *dry, Progress: os.Stdout})
	if err != nil {
		return err
	}
	printJobAdderHealth(os.Stdout, *dry, rules, out)
	return nil
}

// printJobAdderHealth is the health report: counts only, and company names.
func printJobAdderHealth(w io.Writer, dry bool, rules jobadder.HealthRules, r jobadder.HealthReport) {
	verb := "scored (kept for hp jobadder-release -contacts keep,check)"
	if dry {
		verb = "dry run: scored, nothing kept"
	}
	_, _ = fmt.Fprintf(w, "\n%s: %d contacts not live in HyPlug (recent: %d years; old: %d years; %d email domains asked)\n",
		verb, r.Scored, rules.RecentYears, rules.DeadYears, r.Domains)
	for _, b := range []struct{ id, words string }{
		{jobadder.BucketKeep, "keep    recent, a good email at their company: made live"},
		{jobadder.BucketCheck, "check   something to look at (a shared or personal mailbox, an odd name, a duplicate): made live"},
		{jobadder.BucketMoved, "moved?  gave jobs or placements, but their email or company changed or they went quiet: kept back to follow"},
		{jobadder.BucketDead, "dead    no history, and old or no usable email: archive only"},
	} {
		_, _ = fmt.Fprintf(w, "  %6d  %s\n", r.Buckets[b.id], b.words)
	}
	if len(r.Reasons) > 0 {
		_, _ = fmt.Fprintf(w, "\nthe reasons most often given\n")
		for _, c := range r.Reasons {
			_, _ = fmt.Fprintf(w, "  %6d  %s\n", c.Count, c.What)
		}
	}
	if len(r.Companies) > 0 {
		_, _ = fmt.Fprintf(w, "\nthe companies with the most contacts moved or dead\n")
		for _, c := range r.Companies {
			_, _ = fmt.Fprintf(w, "  %6d  %s\n", c.Count, c.What)
		}
	}
}
