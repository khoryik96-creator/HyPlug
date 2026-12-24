package companion

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

var healNow = time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC)

func ago(d time.Duration) *time.Time { t := healNow.Add(-d); return &t }

func TestAFixIsAskedForOnlyWhenAReadKeepsFailingOnMoreThanOnePage(t *testing.T) {
	failing := FailingRead{Read: "company_about", Worked: 1, Failed: 4, LastAt: healNow.Add(-time.Minute), Pages: 2}
	assert.True(t, HealDue(failing, nil, healNow))
	assert.True(t, HealDue(FailingRead{Read: "company_about", Worked: 16, Failed: 4, LastAt: healNow, Pages: 2}, nil, healNow), "LinkedIn changed it for one in five")
	for name, change := range map[string]func(r *FailingRead){
		"twice only":                        func(r *FailingRead) { r.Failed = 2 },
		"fewer than one in five":            func(r *FailingRead) { r.Worked = 17 },
		"not lately":                        func(r *FailingRead) { r.LastAt = healNow.Add(-3 * time.Hour) },
		"one page shows it":                 func(r *FailingRead) { r.Pages = 1 },
		"twice, and rescued less than half": func(r *FailingRead) { r.Failed, r.Worked, r.Unsure = 2, 6, 2 },
		"no page of it at all":              func(r *FailingRead) { r.Pages = 0 },
	} {
		r := failing
		change(&r)
		assert.False(t, HealDue(r, nil, healNow), name)
	}
	coping := FailingRead{Read: "company_about", Worked: 10, Unsure: 10, LastAt: healNow, Pages: 2}
	assert.True(t, HealDue(coping, nil, healNow), "it works by the companion's own fallback only: one more change and it fails")
	assert.False(t, HealDue(FailingRead{Read: "company_about", Worked: 10, Unsure: 5, LastAt: healNow, Pages: 2}, nil, healNow), "most reads did not need it")
	assert.False(t, HealDue(coping, []FixBrief{{Read: "company_about", Origin: OriginAuto, Status: FixNone, AskedAt: *ago(2 * healAskEvery)}}, healNow),
		"it still works: once a week is enough")
	const read = "company_about"
	day, week := 25*time.Hour, 8*24*time.Hour
	for name, c := range map[string]struct {
		fix FixBrief
		due bool
	}{
		"one being made":                     {FixBrief{Read: read, Origin: OriginOwner, Status: FixSuggesting, AskedAt: healNow}, false},
		"one being tried":                    {FixBrief{Read: read, Origin: OriginAuto, Status: FixTrial, AskedAt: *ago(day)}, false},
		"one waiting":                        {FixBrief{Read: read, Origin: OriginOwner, Status: FixReady, AskedAt: *ago(day)}, false},
		"asked by itself today":              {FixBrief{Read: read, Origin: OriginAuto, Status: FixNone, AskedAt: *ago(time.Hour)}, false},
		"asked by itself yesterday":          {FixBrief{Read: read, Origin: OriginAuto, Status: FixNone, AskedAt: *ago(day)}, true},
		"taken back today":                   {FixBrief{Read: read, Origin: OriginAuto, Status: FixRolledBack, AskedAt: *ago(day), DecidedAt: ago(time.Hour)}, false},
		"taken back yesterday":               {FixBrief{Read: read, Origin: OriginAuto, Status: FixRolledBack, AskedAt: *ago(day), DecidedAt: ago(day)}, true},
		"an owner said no this week":         {FixBrief{Read: read, Origin: OriginAuto, Status: FixDismissed, AskedAt: *ago(day), DecidedAt: ago(day), ByOwner: true}, false},
		"an owner said no the week before":   {FixBrief{Read: read, Origin: OriginAuto, Status: FixDismissed, AskedAt: *ago(week), DecidedAt: ago(week), ByOwner: true}, true},
		"an applied fix that does not do it": {FixBrief{Read: read, Origin: OriginOwner, Status: FixApplied, AskedAt: *ago(day), DecidedAt: ago(day), ByOwner: true}, true},
		"another read's":                     {FixBrief{Read: "profile", Origin: OriginAuto, Status: FixTrial, AskedAt: *ago(time.Hour)}, true},
	} {
		assert.Equal(t, c.due, HealDue(failing, []FixBrief{c.fix}, healNow), name)
	}
	three := []FixBrief{{Read: "a_a", Origin: OriginAuto, AskedAt: healNow}, {Read: "b_b", Origin: OriginAuto, AskedAt: healNow}, {Read: "c_c", Origin: OriginAuto, AskedAt: healNow}}
	assert.False(t, HealDue(failing, three, healNow), "3 a day for the agency")
	assert.True(t, HealDue(failing, three[:2], healNow))
	three[0].Reason, three[1].Reason = ReasonCompanion, ReasonDeveloper
	assert.True(t, HealDue(failing, append(three, FixBrief{Read: "d_d", Origin: OriginAuto, AskedAt: healNow}), healNow), "those answered at once took none")
	newer := failing
	newer.Version = "1.26.0"
	for version, due := range map[string]bool{"1.25.4": true, "1.26.0": false, "1.26.1": false} {
		nothing := FixBrief{Read: read, Version: version, Origin: OriginAuto, Status: FixNone, AskedAt: *ago(time.Hour)}
		assert.Equal(t, due, HealDue(newer, []FixBrief{nothing}, healNow), "nothing was found for %s an hour ago", version)
		nothing.Status = FixSuggesting
		assert.False(t, HealDue(newer, []FixBrief{nothing}, healNow), "one is being made for %s", version)
	}
	back := []FixBrief{{Read: read, Status: FixRolledBack, DecidedAt: ago(day)}, {Read: read, Status: FixRolledBack, DecidedAt: ago(3 * day)}}
	assert.False(t, HealDue(failing, back, healNow), "two taken back in a week: a pause")
	assert.True(t, Paused(read, back, healNow))
	assert.False(t, Paused("profile", back, healNow))
}

func TestOnlyANoToAFixIsANo(t *testing.T) {
	assert.True(t, SaidNo(FixDismissed, "", 1))
	assert.True(t, SaidNo(FixUndone, "", 0))
	assert.True(t, SaidNo(FixRolledBack, RolledBackReason(WhyOwner, ""), 1))
	assert.False(t, SaidNo(FixDismissed, ReasonNoSafeFix, 0), "putting away the card that says there is none")
	assert.False(t, SaidNo(FixUndone, ReasonReplaced, 1), "they took a newer one")
}

func TestATrialIsKeptTakenBackOrLeftByHowTheReadsGo(t *testing.T) {
	base := map[string]ReadRate{"profile": {Worked: 20}, "recruiter": {Worked: 5, Failed: 5}}
	reads := func(m map[string]ReadOutcome, dropped int) Outcome { return Outcome{Reads: m, Dropped: dropped} }
	target := func(w, f, b int) map[string]ReadOutcome { return map[string]ReadOutcome{"company_about": {w, f, b}} }
	with := func(m map[string]ReadOutcome, read string, o ReadOutcome) map[string]ReadOutcome {
		m[read] = o
		return m
	}
	for name, c := range map[string]struct {
		out          Outcome
		after        time.Duration
		verdict, why string
		other        string
	}{
		"works, but not for an hour yet":        {reads(target(9, 0, 0), 0), 10 * time.Minute, VerdictWait, "", ""},
		"works for an hour":                     {reads(target(9, 1, 0), 0), time.Hour, VerdictKeep, "", ""},
		"too few reads to tell":                 {reads(target(2, 0, 0), 0), 3 * time.Hour, VerdictWait, "", ""},
		"still fails":                           {reads(target(2, 3, 0), 0), time.Minute, VerdictRollBack, WhyTarget, ""},
		"the companion's own way worked better": {reads(target(1, 0, 3), 0), time.Minute, VerdictRollBack, WhyTarget, ""},
		"fails too often to keep":               {reads(target(7, 2, 1), 0), 2 * time.Hour, VerdictWait, "", ""},
		// A value that does not look right is told as failed (testdata/healcases.json): a wrong fix is never kept.
		"every value looks wrong":         {reads(target(0, 3, 0), 0), time.Hour, VerdictRollBack, WhyTarget, ""},
		"some of its values look wrong":   {reads(target(9, 3, 0), 0), time.Hour, VerdictWait, "", ""},
		"another read goes wrong with it": {reads(with(target(9, 0, 0), "profile", ReadOutcome{1, 3, 0}), 0), time.Minute, VerdictRollBack, WhyCollateral, "profile"},
		"one that failed before as often": {reads(with(target(9, 0, 0), "recruiter", ReadOutcome{3, 3, 0}), 0), time.Hour, VerdictKeep, "", ""},
		"another got somewhat worse":      {reads(with(target(9, 0, 0), "profile", ReadOutcome{5, 3, 0}), 0), time.Hour, VerdictWait, "", ""},
		"two companions dropped it":       {reads(target(5, 1, 0), 2), time.Minute, VerdictRollBack, WhyDropped, ""},
		"one dropped it":                  {reads(target(9, 0, 0), 1), time.Hour, VerdictWait, "", ""},
		"two days without enough reads":   {reads(target(1, 0, 0), 0), 48 * time.Hour, VerdictExpired, "", ""},
	} {
		started := healNow.Add(-c.after)
		verdict, why, other := TrialVerdict("company_about", c.out, base, started, started.Add(trialAtMost), healNow)
		assert.Equal(t, []string{c.verdict, c.why, c.other}, []string{verdict, why, other}, name)
	}
	assert.Contains(t, RolledBackReason(WhyCollateral, "job_ad"), "job ad")
}

func TestAnAppliedFixIsUndoneOnceTheCompanionsKeepFallingBackFromIt(t *testing.T) {
	of := func(reports, worked, fell int) Outcome {
		return Outcome{Reports: reports, Reads: map[string]ReadOutcome{"company_about": {Worked: worked, FellBack: fell}}}
	}
	assert.True(t, StoppedWorking(of(2, 1, 3)))
	assert.False(t, StoppedWorking(of(1, 0, 9)), "one report is one person's page")
	assert.False(t, StoppedWorking(of(3, 9, 4)), "it still mostly works")
	assert.False(t, StoppedWorking(of(3, 0, 2)))
	assert.False(t, StoppedWorking(Outcome{Reports: 3, Reads: map[string]ReadOutcome{"company_about": {Failed: 9}}}), "its own way fails too: not the fix's doing")
}

func TestOutcomesAddUpAndAnAppliedFixsStartAgainAfterADay(t *testing.T) {
	report := FixReport{Reads: map[string]ReadOutcome{"company_about": {Worked: 2, Failed: -3, FellBack: 1}, "Not a read": {Worked: 1}}, Dropped: true}
	out := Outcome{}.Add(report, healNow, 0).Add(report, healNow.Add(30*time.Hour), 0)
	assert.Equal(t, map[string]ReadOutcome{"company_about": {Worked: 4, FellBack: 2}}, out.Reads)
	assert.Equal(t, []int{2, 2}, []int{out.Reports, out.Dropped}, "a trial's gather until it is over")
	out = Outcome{}.Add(report, healNow, watchWindow).Add(report, healNow.Add(30*time.Hour), watchWindow)
	assert.Equal(t, 2, out.Reads["company_about"].Worked)
	assert.Equal(t, 1, out.Reports)
}

func TestAFixIsSureOnlyWhenCheckedOnSeveralPagesAndOneThatWorked(t *testing.T) {
	pages := []SentPage{{ID: "p1", Kind: SampleFailed, By: 1, Day: "2026-12-21"}, {ID: "p2", Kind: SampleRescued, By: 2, Day: "2026-12-21"},
		{ID: "p3", Kind: SampleWorked, By: 3, Day: "2026-12-10"}, {ID: "p4", Kind: SampleFailed, By: 1, Day: "2026-12-21"}, {ID: "p5", Kind: SampleFailed, By: 1, Day: "2026-12-22"}}
	e := EvidenceOf(pages)
	assert.Equal(t, []int{3, 1, 1, 2}, []int{e.FailingPages, e.RescuedPages, e.WorkingPages, e.Reporters})
	passed := func(ids ...string) FixChange {
		c := FixChange{Key: "hr.card", Confidence: ConfidenceHigh}
		for _, p := range ids {
			c.Results = append(c.Results, FixResult{Sample: p, Passed: true, Found: 1})
		}
		return c
	}
	for name, c := range map[string]struct {
		change FixChange
		note   string
	}{
		"two people's pages and a working one": {passed("p1", "p2", "p3"), ""},
		"one person on two days":               {passed("p1", "p5", "p3"), ""},
		"one person on one day":                {passed("p1", "p4", "p3"), NoteOneDay},
		"one page":                             {passed("p1", "p3"), NoteOnePage},
		"no working page":                      {passed("p1", "p2"), NoteNoWorking},
		"a page nobody sent":                   {passed("p1", "p9", "p3"), NoteOnePage},
	} {
		changes := []FixChange{c.change}
		sure, note := e.Settle(changes)
		assert.Equal(t, c.note, note, name)
		assert.Equal(t, c.note == "", sure == ConfidenceHigh, name)
		assert.Equal(t, sure, changes[0].Confidence, name)
	}
	unsure := passed("p1", "p2", "p3")
	unsure.Confidence = ConfidenceMedium
	_, note := e.Settle([]FixChange{passed("p1", "p2", "p3"), unsure})
	assert.Equal(t, NoteUnsure, note, "as sure as its least sure place")
}

func TestWhatAReadyFixWaitsFor(t *testing.T) {
	file := serversFile(t)
	auto := []FixChange{{Key: "about.name"}}
	assert.Empty(t, WaitsFor(file, auto, "", HealTrial, true, false))
	assert.Equal(t, NoteOwnerPlace, WaitsFor(file, append(auto, FixChange{Key: "hr.person.link"}), "", HealTrial, true, false), "who is read is never changed by itself")
	assert.Equal(t, NoteOnePage, WaitsFor(file, auto, NoteOnePage, HealTrial, true, false))
	assert.Equal(t, NoteManyPlaces, WaitsFor(file, make7(), "", HealTrial, true, false))
	assert.Equal(t, NoteSuggest, WaitsFor(file, auto, "", HealSuggest, true, false))
	assert.Equal(t, NoteCompanion, WaitsFor(file, auto, "", HealTrial, false, false))
	assert.Equal(t, NoteOther, WaitsFor(file, auto, "", HealTrial, true, true))
}

func TestAFixAnOwnerSaidNoToIsKnownByWhatItGivesAPlace(t *testing.T) {
	recipe := func(css string) []Recipe {
		return []Recipe{{"v": 1.0, "from": "main", "steps": []any{map[string]any{"find": css}}}}
	}
	fix := []FixChange{{Key: "about.name", RecipesAfter: recipe("strong")}, {Key: "about.facts", RecipesAfter: recipe("em")}}
	assert.True(t, SaidNoTo(fix, []FixChange{{Key: "about.facts", RecipesAfter: recipe("em")}}), "one of its places is enough")
	assert.False(t, SaidNoTo(fix, []FixChange{{Key: "about.name", RecipesAfter: recipe("b")}, {Key: "about.overview", RecipesAfter: recipe("em")}}))
	assert.False(t, SaidNoTo(fix, nil))
}

func make7() []FixChange {
	out := make([]FixChange, 7)
	for i := range out {
		out[i] = FixChange{Key: "about.name"}
	}
	return out
}

func TestTheAlertEmailSaysWhatBecameOfAFix(t *testing.T) {
	assert.Contains(t, HealedText("profile", FixStopped, 2), "taken back at 2 companies")
	assert.Contains(t, HealedText("profile_pdf", FixDeveloper, 1), "a developer should look")
}
