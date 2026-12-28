package alerts

import (
	"context"
	"fmt"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/heartbeat"
)

// Process states.
const (
	Running    = "running"
	Stopped    = "stopped"     // it reported before, but not lately
	Replaced   = "replaced"    // stopped, and another of its kind started just after (a restart) or, for the reader of recorded calls, runs: not a problem
	OldVersion = "old_version" // running, on another version than the API's
	NeverSeen  = "never_seen"  // never reported (not set up on this server, or before 1.52.0)
)

// ReplacedWithin is how close to when an instance last reported another of
// its kind must have started (just before: an update starting the new one
// first; just after: a restart) for it to count as replaced, not stopped.
const ReplacedWithin = 10 * time.Minute

// ProcessState is an instance of a background process and how it is.
type ProcessState struct {
	heartbeat.Process
	State string
}

// processNames are the processes checked, in the order shown.
var processNames = []string{heartbeat.Worker, heartbeat.AIWorker, heartbeat.Speech}

// ProcessName is how a process is called in messages.
func ProcessName(name string) string {
	switch name {
	case heartbeat.AIWorker:
		return "The AI worker"
	case heartbeat.Speech:
		return "The reader of recorded calls"
	}
	return "The background worker"
}

// Processes returns how each instance of each background process is,
// against c.Version: every kind's instances, oldest started first, or the
// kind once (never seen) when none reported. The reader of recorded calls is
// left out until it has: on a laptop the AI worker reads them.
func (c Checks) Processes(ctx context.Context) ([]ProcessState, error) {
	now := time.Now
	if c.Now != nil {
		now = c.Now
	}
	seen, err := heartbeat.Read(ctx, c.DB)
	if err != nil {
		return nil, err
	}
	var out []ProcessState
	for _, name := range processNames {
		instances := seen[name]
		if len(instances) == 0 {
			if name == heartbeat.Speech {
				continue
			}
			out = append(out, ProcessState{Process: heartbeat.Process{Name: name}, State: NeverSeen})
			continue
		}
		for _, p := range instances {
			out = append(out, ProcessState{Process: p, State: stateOf(p, instances, now(), c.Version)})
		}
	}
	return out, nil
}

func stateOf(p heartbeat.Process, kind []heartbeat.Process, now time.Time, version string) string {
	if now.Sub(p.SeenAt) > heartbeat.Stale {
		for _, q := range kind {
			// There is one reader of recorded calls (two while an update starts
			// the new one first): one that is gone, also a new one that the
			// update took away again, is no problem while another reads.
			if p.Name == heartbeat.Speech && now.Sub(q.SeenAt) <= heartbeat.Stale {
				return Replaced
			}
			if q.Instance != p.Instance && q.StartedAt.After(p.StartedAt) && q.StartedAt.After(p.SeenAt.Add(-ReplacedWithin)) &&
				!q.StartedAt.After(p.SeenAt.Add(ReplacedWithin)) {
				return Replaced
			}
		}
		return Stopped
	}
	if known(version) && known(p.Version) && p.Version != version {
		return OldVersion
	}
	return Running
}

func known(v string) bool { return v != "" && v != "unknown" }

func processProblems(procs []ProcessState, version string) []Problem {
	many := map[string]int{}
	for _, p := range procs {
		many[p.Name]++
	}
	var out []Problem
	for _, p := range procs {
		who, key := ProcessName(p.Name), p.Name
		if many[p.Name] > 1 {
			who += " (" + p.Instance + ")"
		}
		if p.Instance != "" {
			key += "-" + p.Instance
		}
		switch p.State {
		case Stopped:
			meanwhile := "the work it does waits"
			if p.Name == heartbeat.Speech { // ai/src/hiringplug_ai/dictation_backup.py
				meanwhile = "the AI worker reads the calls meanwhile, fewer at the same time"
			}
			out = append(out, Problem{"process-stopped-" + key, fmt.Sprintf(
				"%s has not checked in since %s: %s (if it was removed for good, forget it in Settings > System).",
				who, p.SeenAt.Format(time.RFC1123), meanwhile)})
		case OldVersion:
			out = append(out, Problem{"process-version-" + key, fmt.Sprintf(
				"%s still runs version %s, the rest of HyPlug %s: restart it after the update.", who, p.Version, version)})
		}
	}
	return out
}
