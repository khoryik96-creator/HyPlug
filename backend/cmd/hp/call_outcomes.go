package main

// hp call-outcomes [learn] [-wait 10m]
//
// Says how the call outcome model stands (1.195.0): how many calls saved
// with an outcome the server has counted across its companies, whether it
// suggests outcomes yet, and how it did on the calls held out. "learn"
// gathers the calls now and has the AI worker learn from them (as the weekly
// gather does), waiting for the model up to -wait. Counts and numbers only,
// never a call's words.

import (
	"context"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes"
)

func runCallOutcomes(ctx context.Context, args []string) error {
	c := command{name: "call-outcomes", synopsis: "[learn] [-wait 10m]", max: 1}
	fs := c.flags()
	wait := fs.Duration("wait", 10*time.Minute, "with learn: how long to wait for the AI worker to learn from the calls")
	names, err := c.parse(fs, args)
	if err != nil {
		return err
	}
	learn := len(names) == 1
	if learn && names[0] != "learn" {
		return fmt.Errorf("hp call-outcomes takes only learn, not %q", names[0])
	}
	admin, err := adminPool(ctx)
	if err != nil {
		return err
	}
	defer admin.Close()
	if learn {
		since := time.Now()
		if _, err := app.LearnCallOutcomes(ctx, admin); err != nil {
			return err
		}
		fmt.Printf("calls with an outcome are being gathered from every company; waiting up to %s for the model\n", *wait)
		deadline := time.Now().Add(*wait)
		for time.Now().Before(deadline) {
			s, err := app.CallOutcomeStatus(ctx, admin)
			if err != nil {
				return err
			}
			if (s.TrainedAt != nil && s.TrainedAt.After(since)) || (s.GatheredAt != nil && s.GatheredAt.After(since) && s.Examples < notes.MinOutcomeExamples) {
				break
			}
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(2 * time.Second):
			}
		}
	}
	s, err := app.CallOutcomeStatus(ctx, admin)
	if err != nil {
		return err
	}
	return printCallOutcomes(os.Stdout, s)
}

// printCallOutcomes writes how the model stands: counts and numbers only.
func printCallOutcomes(w io.Writer, s notes.OutcomeStatus) error {
	if s.GatheredAt == nil {
		_, err := fmt.Fprintln(w, "no calls gathered yet: the worker gathers them weekly, or run hp call-outcomes learn")
		return err
	}
	_, _ = fmt.Fprintf(w, "Calls saved with an outcome (usable to learn from): %d, gathered %s (at least %d are needed)\n",
		s.Examples, s.GatheredAt.Format(time.DateTime), notes.MinOutcomeExamples)
	if s.TrainedAt == nil {
		_, _ = fmt.Fprintln(w, "No model learned yet.")
	} else {
		_, _ = fmt.Fprintf(w, "Learned %s from %d calls (%d held out to check it): right on %.0f%% of those, against %.0f%% always naming the most common outcome\n",
			s.TrainedAt.Format(time.DateTime), s.Learned, s.HeldOut, pct(s.Accuracy), pct(s.Baseline))
		if len(s.Labels) > 0 {
			_, _ = fmt.Fprintf(w, "Outcomes it tells apart: %s\n", strings.Join(s.Labels, ", "))
		}
	}
	state := "no: too few calls, or it did not do better than always naming the most common outcome"
	if s.Active {
		state = "yes"
	}
	_, err := fmt.Fprintf(w, "Suggests outcomes when calls are saved: %s\n", state)
	return err
}

func pct(v *float32) float64 {
	if v == nil {
		return 0
	}
	return float64(*v) * 100
}
