package companion

// Healing by itself (1.264.0): when a read keeps failing HyPlug asks for a
// fix, tries a sure one with the agency's companions, keeps it when the read
// works again and takes it back when it does not. These are the rules, on
// plain values; heal.go carries them out.

import (
	"slices"
	"time"
)

// What HyPlug does by itself (CompanionSelfHealMode).
const (
	HealOff     = "off"
	HealSuggest = "suggest"
	HealTrial   = "trial"
)

// How sure a fix is (CompanionFixConfidence).
const (
	ConfidenceHigh   = "high"
	ConfidenceMedium = "medium"
)

// The limits of healing by itself.
const (
	healFailures   = 3                  // a read failed this often today and yesterday,
	healShare      = 5                  // at least one read in so many (LinkedIn often changes a page for some people first),
	healUnsure     = 3                  // or it failed, was rescued or doubted this often, and mostly,
	healRecent     = 2 * time.Hour      // the last time within this,
	healPages      = 2                  // and this many different pages show it (kept in the last day)
	healAskEvery   = 24 * time.Hour     // one ask a day for a read, and none within a day of one taken back
	healAsksADay   = 3                  // for the whole agency
	healPause      = 7 * 24 * time.Hour // two taken back within this: a pause; an owner's no counts this long too
	healPauseAfter = 2
	trialPlaces    = 6 // a fix changing more is never tried by itself
	trialAtLeast   = time.Hour
	trialAtMost    = 48 * time.Hour
	watchWindow    = 24 * time.Hour // an applied fix's reads are looked at a day at a time
)

// Why a ready fix waits for an owner or admin, in plain words.
const (
	NoteOwnerPlace = "This place decides who or what is read: apply it yourself."
	NoteManyPlaces = "It changes many places at once: apply it yourself."
	NoteOnePage    = "Checked on one page only."
	NoteOneDay     = "One person saw this on one day only."
	NoteNoWorking  = "No page where this read worked was there to check it on."
	NoteUnsure     = "Not sure enough to try by itself."
	NoteRefused    = "An owner or admin said no to this same fix before: apply it yourself or dismiss it."
	NoteOther      = "Another fix is being tried."
	NoteCompanion  = "Update the companion to 1.26.0 to let HyPlug try fixes."
	NoteSuggest    = "HyPlug is set not to try fixes by itself."
	NoteNoReads    = "Not enough LinkedIn reads to tell: apply it yourself or dismiss it."
)

// SentPage is a page sample a fix was made from: By is a number standing for
// who reported it (never who), Day the day it was kept.
type SentPage struct {
	ID   string `json:"id"`
	Kind string `json:"kind"`
	By   int    `json:"by"`
	Day  string `json:"day"`
}

// ReadRate is how a read went over some days.
type ReadRate struct {
	Worked int `json:"worked"`
	Failed int `json:"failed"`
}

// Evidence is what a fix was made from and checked on (companion_fix.evidence).
type Evidence struct {
	Pages        []SentPage          `json:"pages,omitempty"`
	FailingPages int                 `json:"failingPages"`
	RescuedPages int                 `json:"rescuedPages"`
	WorkingPages int                 `json:"workingPages"`
	Reporters    int                 `json:"reporters"`
	Baseline     map[string]ReadRate `json:"baseline,omitempty"` // how the reads went in the 7 days before a trial
}

// EvidenceOf counts the pages of an ask.
func EvidenceOf(pages []SentPage) Evidence {
	e := Evidence{Pages: pages}
	var by []int
	for _, p := range pages {
		switch p.Kind {
		case SampleFailed:
			e.FailingPages++
		case SampleRescued:
			e.RescuedPages++
		default:
			e.WorkingPages++
			continue
		}
		if !slices.Contains(by, p.By) {
			by = append(by, p.By)
		}
	}
	e.Reporters = len(by)
	return e
}

func (e Evidence) sent() []string {
	out := make([]string, len(e.Pages))
	for i, p := range e.Pages {
		out[i] = p.ID
	}
	return out
}

// sure reports whether a change was checked widely enough to be tried by
// itself, or why not: right on two or more pages the read failed (or was
// rescued) on, seen by two people or on two days, and reading a page that
// worked as it was read.
func (e Evidence) sure(c FixChange) string {
	pages, kept := 0, false
	var by []int
	var days []string
	for _, r := range c.Results {
		i := slices.IndexFunc(e.Pages, func(p SentPage) bool { return p.ID == r.Sample })
		if i < 0 || !r.Passed {
			continue
		}
		p := e.Pages[i]
		if p.Kind == SampleWorked {
			kept = true
			continue
		}
		pages++
		if !slices.Contains(by, p.By) {
			by = append(by, p.By)
		}
		if !slices.Contains(days, p.Day) {
			days = append(days, p.Day)
		}
	}
	switch {
	case pages < 2:
		return NoteOnePage
	case !kept:
		return NoteNoWorking
	case len(by) < 2 && len(days) < 2:
		return NoteOneDay
	case c.Confidence != ConfidenceHigh:
		return NoteUnsure
	}
	return ""
}

// Settle sets how sure each change is (medium when it was not checked widely
// enough), and returns the least sure and why.
func (e Evidence) Settle(changes []FixChange) (string, string) {
	least, note := ConfidenceHigh, ""
	for i := range changes {
		if why := e.sure(changes[i]); why != "" {
			changes[i].Confidence = ConfidenceMedium
			least = ConfidenceMedium
			if note == "" {
				note = why
			}
		}
	}
	return least, note
}

// WaitsFor is why a ready fix is not tried by itself ("": it is): a place
// only an owner may change, not checked widely enough, HyPlug set to suggest
// only, no companion that can try it, or another being tried.
func WaitsFor(file PageLocations, changes []FixChange, unsure, mode string, capable, trying bool) string {
	for _, c := range changes {
		if file.Places[c.Key].Class != classAuto {
			return NoteOwnerPlace
		}
	}
	switch {
	case unsure != "":
		return unsure
	case len(changes) > trialPlaces:
		return NoteManyPlaces
	case mode != HealTrial:
		return NoteSuggest
	case !capable:
		return NoteCompanion
	case trying:
		return NoteOther
	}
	return ""
}

// SaidNoTo reports whether a fix gives a place exactly what one an owner or
// admin dismissed, stopped or undid gave it.
func SaidNoTo(changes, refused []FixChange) bool {
	return slices.ContainsFunc(changes, func(c FixChange) bool {
		return slices.ContainsFunc(refused, func(r FixChange) bool { return r.Key == c.Key && r.Value().Same(c.Value()) })
	})
}

// FailingRead is a read that failed lately, or was not sure: today's and
// yesterday's counts (Unsure: of those that worked, how many only by the
// companion's own fallback or with a value that did not look right), when
// last, and how many different pages show it.
type FailingRead struct {
	Read, Version  string // Version: of the companions that say so
	Worked, Failed int
	Unsure         int
	LastAt         time.Time
	Pages          int
}

func (r FailingRead) failing() bool {
	return r.Failed >= healFailures && r.Failed*healShare >= r.Worked+r.Failed
}

// unsure reports whether most reads needed the companion's own fallback, or
// gave a value that did not look right: LinkedIn changed the page, though they
// still work.
func (r FailingRead) unsure() bool {
	wrong := r.Failed + r.Unsure
	return wrong >= healUnsure && wrong*2 > r.Worked+r.Failed
}

// FixBrief is what the rules need of a fix.
type FixBrief struct {
	Read, Origin, Status string
	Version, Reason      string // of the companion it was asked for, and why there is none
	AskedAt              time.Time
	DecidedAt            *time.Time
	ByOwner              bool // an owner or admin said no to it (SaidNo)
}

// SaidNo reports whether what an owner or admin decided of a fix is a no to
// it: one a newer fix they applied replaced is none, nor is putting away the
// card that says no fix could be made (nothing to say no to).
func SaidNo(status, reason string, places int) bool {
	return reason != ReasonReplaced && (status != FixDismissed || places > 0)
}

func (f FixBrief) decidedWithin(d time.Duration, now time.Time) bool {
	return f.DecidedAt != nil && now.Sub(*f.DecidedAt) < d
}

// HealDue reports whether HyPlug asks for a fix of a failing read by itself:
// it keeps failing (or mostly works only by the companion's own
// fallback, or doubtfully), on more than one page, and nothing is being done about
// it, was just tried, or was said no to. The agency's choice is checked first.
func HealDue(r FailingRead, fixes []FixBrief, now time.Time) bool {
	if (!r.failing() && !r.unsure()) || now.Sub(r.LastAt) > healRecent || r.Pages < healPages {
		return false
	}
	every := healAskEvery
	if !r.failing() {
		every = healPause // it still works: no hurry
	}
	asked := 0
	for _, f := range fixes {
		if f.Origin == OriginAuto && now.Sub(f.AskedAt) < healAskEvery && !f.idle() {
			asked++
		}
		if f.Read != r.Read || f.ofOlderOnly(r.Version) {
			continue
		}
		switch {
		case f.Origin == OriginAuto && now.Sub(f.AskedAt) < every, f.Status == FixSuggesting, f.Status == FixTrial, f.Status == FixReady:
			return false
		case f.Status == FixRolledBack && f.decidedWithin(healAskEvery, now):
			return false
		case f.ByOwner && (f.Status == FixDismissed || f.Status == FixUndone || f.Status == FixRolledBack) && f.decidedWithin(healPause, now):
			return false
		}
	}
	return asked < healAsksADay && !Paused(r.Read, fixes, now)
}

// Paused reports whether two fixes of a read were taken back lately: HyPlug
// stops trying for a while, and says a developer should look.
func Paused(read string, fixes []FixBrief, now time.Time) bool {
	n := 0
	for _, f := range fixes {
		if f.Read == read && f.Status == FixRolledBack && f.decidedWithin(healPause, now) {
			n++
		}
	}
	return n >= healPauseAfter
}

// ReadOutcome is how a read went with a fix: worked with it, failed, or fell
// back to the companion's own way (wrong with the fix, right without it). A
// page that did not need the fix counts in none of them.
type ReadOutcome struct {
	Worked   int `json:"worked"`
	Failed   int `json:"failed"`
	FellBack int `json:"fellBack"`
}

func (o ReadOutcome) total() int { return o.Worked + o.Failed + o.FellBack }

// percent is how much of the reads went wrong.
func (o ReadOutcome) percent() int {
	if o.total() == 0 {
		return 0
	}
	return (o.Failed + o.FellBack) * 100 / o.total()
}

func (o ReadOutcome) wrong(atLeast, percent int) bool {
	return o.Failed+o.FellBack >= atLeast && o.percent() >= percent
}

// Outcome is how a fix's reads went, over all companions (companion_fix.outcome).
type Outcome struct {
	Since   time.Time              `json:"since"`
	Reports int                    `json:"reports"`
	Dropped int                    `json:"dropped"` // companions that stopped trying it
	Reads   map[string]ReadOutcome `json:"reads"`
}

// FixReport is what one companion says of a fix it used.
type FixReport struct {
	Fix     string
	Reads   map[string]ReadOutcome
	Dropped bool
}

// The most a fix's counts reach, and reads kept.
const (
	maxOutcome      = 1_000_000_000
	maxOutcomeReads = 40
)

// Add adds a companion's report. window: how long the counts gather before
// they start again (0: never, a trial's).
func (o Outcome) Add(r FixReport, now time.Time, window time.Duration) Outcome {
	if o.Since.IsZero() || (window > 0 && now.Sub(o.Since) > window) {
		o = Outcome{Since: now}
	}
	reads := map[string]ReadOutcome{}
	for k, v := range o.Reads {
		reads[k] = v
	}
	for k, v := range r.Reads {
		have, ok := reads[k]
		if !readName.MatchString(k) || (!ok && len(reads) >= maxOutcomeReads) {
			continue
		}
		reads[k] = ReadOutcome{Worked: min(have.Worked+max(v.Worked, 0), maxOutcome), Failed: min(have.Failed+max(v.Failed, 0), maxOutcome),
			FellBack: min(have.FellBack+max(v.FellBack, 0), maxOutcome)}
	}
	o.Reads = reads
	o.Reports = min(o.Reports+1, maxOutcome)
	if r.Dropped {
		o.Dropped = min(o.Dropped+1, maxOutcome)
	}
	return o
}

// What a trial comes to.
const (
	VerdictWait     = ""
	VerdictKeep     = "keep"
	VerdictRollBack = "roll_back"
	VerdictExpired  = "expired"
)

// Why a trial was stopped (the audit log's why).
const (
	WhyTarget     = "target"
	WhyCollateral = "collateral"
	WhyDropped    = "dropped"
	WhyOwner      = "owner"
)

// TrialVerdict is what a trial of a fix for read comes to now: kept once the
// read works with it for an hour and nothing else got worse; taken back when
// the read still fails, another read that was fine goes wrong with it, or
// companions stop trying it; over after two days without enough reads.
func TrialVerdict(read string, out Outcome, base map[string]ReadRate, started, ends, now time.Time) (verdict, why, other string) {
	target := out.Reads[read]
	if target.wrong(3, 50) {
		return VerdictRollBack, WhyTarget, ""
	}
	worse := false
	for _, k := range sortedReads(out.Reads) {
		if k == read {
			continue
		}
		had := base[k]
		known := had.Worked+had.Failed >= 5
		before := 0
		if known {
			before = had.Failed * 100 / (had.Worked + had.Failed)
		}
		if before < 20 && out.Reads[k].wrong(3, 50) {
			return VerdictRollBack, WhyCollateral, k
		}
		if out.Reads[k].total() >= 3 && out.Reads[k].percent() > max(before+20, 30) {
			worse = true
		}
	}
	if out.Dropped >= 2 {
		return VerdictRollBack, WhyDropped, ""
	}
	if now.Sub(started) >= trialAtLeast && target.Worked >= 3 && target.percent() <= 20 && !worse && out.Dropped == 0 {
		return VerdictKeep, "", ""
	}
	if !now.Before(ends) {
		return VerdictExpired, "", ""
	}
	return VerdictWait, "", ""
}

func sortedReads(m map[string]ReadOutcome) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	slices.Sort(out)
	return out
}

// RolledBackReason says why a trial was stopped, in plain words.
func RolledBackReason(why, other string) string {
	switch why {
	case WhyCollateral:
		return "The " + ReadText(other) + " read went wrong while it was tried."
	case WhyDropped:
		return "Companions stopped trying it: their reads kept going wrong."
	case WhyOwner:
		return "Stopped by an owner or admin."
	}
	return "The read did not work again while it was tried."
}

// StoppedWorking reports whether an applied fix should be undone: the
// companions kept falling back to their own way, which worked, more often
// than the fix did, and more than one report says so.
func StoppedWorking(out Outcome) bool {
	worked, fell := 0, 0
	for _, r := range out.Reads {
		worked += r.Worked
		fell += r.FellBack
	}
	return fell >= 3 && out.Reports >= 2 && fell > worked
}

// What became of a fix HyPlug made by itself (the bell and the alert email).
const (
	FixKept      = "kept"
	FixStopped   = "stopped"
	FixWaits     = "waits"
	FixDeveloper = "developer"
)

// HealedText is the alert email's line on the fixes of a read HyPlug made by
// itself (companion_heal_outcomes' outcomes). One it kept is no problem: only
// the bell says so.
func HealedText(read, outcome string, agencies int) string {
	at := companiesText(agencies)
	if outcome == FixStopped {
		return "LinkedIn companion: an automatic fix of the " + ReadText(read) + " read did not work and was taken back at " + at + "."
	}
	return "LinkedIn companion: no fix could be made of the " + ReadText(read) + " read at " + at + ": a developer should look at its page sample."
}
