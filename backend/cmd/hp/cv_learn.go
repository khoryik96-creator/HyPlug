package main

// hp cv-learn [-min 200] [-wait 10m]
//
// Trains the CV reader's learned scorer now, from every company's CV
// corrections (the worker's upkeep also does it once a week), and prints
// how each field's weights did on the CVs held out. Readings use the
// scorer only when it was trained on at least -min corrections and reads
// the held-out CVs better than the fixed rules. Counts only.
//
// hp cv-accuracy [-company tnt_...]
//
// Counts, over the CVs a person reviewed, how often each field's reading
// says what the candidate holds now, and how often the paid AI's reading
// was the one kept. Counts only, never values.

import (
	"context"
	"fmt"
	"io"
	"os"
	"text/tabwriter"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
)

func runCVLearn(ctx context.Context, args []string) error {
	c := command{name: "cv-learn", synopsis: "[-min 200] [-wait 10m]"}
	fs := c.flags()
	minimum := fs.Int("min", documents.LearnMinCorrections, "corrections the scorer must be trained on before readings use it")
	wait := fs.Duration("wait", 10*time.Minute, "how long to wait for the AI worker to train it")
	if _, err := c.parse(fs, args); err != nil {
		return err
	}
	admin, err := adminPool(ctx)
	if err != nil {
		return err
	}
	defer admin.Close()
	queued, err := app.QueueCVLearning(ctx, admin, app.CVLearnOptions{By: documents.LearnByHand, MinCorrections: *minimum})
	if err != nil {
		return err
	}
	if queued.Run == "" {
		fmt.Println("no CV readings corrected yet: nothing to learn from")
		return nil
	}
	fmt.Printf("Training run %s: %d CVs with %d corrections queued in %d batches; waiting up to %s\n",
		queued.Run, queued.CVs, queued.Corrections, queued.Batches, *wait)
	state, err := waitForLearning(ctx, func() (documents.LearningRun, error) { return app.CVLearnState(ctx, admin, queued.Run) }, *wait)
	if err != nil {
		return err
	}
	return printLearned(os.Stdout, queued.Run, state)
}

// waitForLearning checks every 2 seconds until the run is finished or wait runs out.
func waitForLearning(ctx context.Context, state func() (documents.LearningRun, error), wait time.Duration) (documents.LearningRun, error) {
	deadline := time.Now().Add(wait)
	for {
		s, err := state()
		if err != nil || s.Finished || time.Now().After(deadline) {
			return s, err
		}
		select {
		case <-ctx.Done():
			return s, ctx.Err()
		case <-time.After(2 * time.Second):
		}
	}
}

// printLearned writes how a training run went: counts, never values.
func printLearned(w io.Writer, run string, s documents.LearningRun) error {
	switch {
	case !s.Finished:
		_, _ = fmt.Fprintf(w, "Not trained yet (%d of %d batches read): is the AI worker running? Readings keep the scorer they use now.\n", s.BatchesIn, s.Batches)
		return nil
	case s.Version == 0:
		_, _ = fmt.Fprintf(w, "Run %s ended without a scorer (none of its CVs could be read): readings keep the scorer they use now.\n", run)
		return nil
	}
	name := fmt.Sprintf("learned@%d", s.Version)
	switch {
	case s.Active:
		_, _ = fmt.Fprintf(w, "%s: in use for CV readings (trained on %d corrections in %d CVs)\n", name, s.Corrections, s.Examples)
	case s.Corrections < s.MinCorrections:
		_, _ = fmt.Fprintf(w, "%s: kept, not used: trained on %d corrections, readings need %d\n", name, s.Corrections, s.MinCorrections)
	default:
		_, _ = fmt.Fprintf(w, "%s: kept, not used: it did not read the held-out CVs better than the fixed rules\n", name)
	}
	if len(s.Fields) == 0 {
		return nil
	}
	tw := tabwriter.NewWriter(w, 0, 0, 2, ' ', 0)
	_, _ = fmt.Fprintln(tw, "FIELD\tEXAMPLES\tHELD OUT\tLEARNED RIGHT\tFIXED RIGHT\tUSED")
	for _, f := range s.Fields {
		used := "no"
		if f.Use && s.Active {
			used = "yes"
		}
		_, _ = fmt.Fprintf(tw, "%s\t%d\t%d\t%d\t%d\t%s\n", f.Field, f.Examples, f.HeldOut, f.LearnedRight, f.FixedRight, used)
	}
	if err := tw.Flush(); err != nil {
		return err
	}
	_, _ = fmt.Fprintln(w, "HELD OUT: CVs kept out of training to check it; LEARNED/FIXED RIGHT: of them, read right with the weights and with the fixed rules.")
	return nil
}

func runCVAccuracy(ctx context.Context, args []string) error {
	c := command{name: "cv-accuracy", synopsis: "[-company tnt_...]"}
	fs := c.flags()
	company := fs.String("company", "", "one company's CVs (its tnt_ id); every company's when left out")
	if _, err := c.parse(fs, args); err != nil {
		return err
	}
	admin, err := adminPool(ctx)
	if err != nil {
		return err
	}
	defer admin.Close()
	report, err := app.CVAccuracy(ctx, admin, *company)
	if err != nil {
		return err
	}
	return printAccuracy(os.Stdout, report)
}

// percent is n of all as a whole percentage ("-" of none).
func percent(n, all int) string {
	if all == 0 {
		return "-"
	}
	return fmt.Sprintf("%d%%", (n*100+all/2)/all)
}

// printAccuracy writes how often readings say what candidates hold now: counts, never values.
func printAccuracy(w io.Writer, r documents.AccuracyReport) error {
	if r.CVs == 0 {
		_, _ = fmt.Fprintln(w, "no CV a person reviewed yet: nothing to count")
		return nil
	}
	_, _ = fmt.Fprintf(w, "CVs a person reviewed: %d\n", r.CVs)
	tw := tabwriter.NewWriter(w, 0, 0, 2, ' ', 0)
	_, _ = fmt.Fprintln(tw, "FIELD\tCHECKED\tRIGHT\tREAD TWO WAYS\tAI'S KEPT")
	for _, f := range r.Fields {
		_, _ = fmt.Fprintf(tw, "%s\t%d\t%s\t%d\t%s\n", f.Field, f.Checked, percent(f.Right, f.Checked), f.TwoWays, percent(f.OtherChosen, f.TwoWays))
	}
	if err := tw.Flush(); err != nil {
		return err
	}
	_, _ = fmt.Fprintln(w, "CHECKED: readings of a value a person set or kept; RIGHT: the reading says the same; "+
		"READ TWO WAYS: the rules and the paid AI read it differently; AI'S KEPT: of them, the AI's was right.")
	tw = tabwriter.NewWriter(w, 0, 0, 2, ' ', 0)
	_, _ = fmt.Fprintln(tw, "READER\tCHECKED\tRIGHT")
	for _, x := range r.Readers {
		_, _ = fmt.Fprintf(tw, "%s\t%d\t%s\n", x.Reader, x.Checked, percent(x.Right, x.Checked))
	}
	return tw.Flush()
}
