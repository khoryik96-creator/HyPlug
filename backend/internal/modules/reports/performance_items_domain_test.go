package reports

import (
	"math/big"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// perfFixture is two months of what two people (and the app) did.
func perfFixture() PerfFacts {
	at := func(s string) time.Time { return date(s).Add(9 * time.Hour) }
	a, b := "usr_a", "usr_b"
	money := func(amount, currency string) (*string, *string) { return &amount, &currency }
	myr, myrC := money("15000", "MYR")
	usd, usdC := money("2500.50", "USD")
	note := "n_screen"
	return PerfFacts{
		Activity: Facts{
			ScreeningCalls: []ScreeningCall{{ID: "sc1", Kind: KindScreening, CandidateID: "c1", By: a, Day: date("2026-01-12"), NoteID: &note}},
			CallNotes: []CallNote{
				{ID: note, Kind: "screening", By: a, At: at("2026-01-12"), SubjectType: "candidate", SubjectID: "c1"}, // the call's own note
				{ID: "n2", Kind: "bd_call", By: b, At: at("2026-02-03"), SubjectType: "contact", SubjectID: "k1"},
				{ID: "n3", Kind: KindClientMeeting, By: a, At: at("2026-02-04"), SubjectType: "contact", SubjectID: "k1"},
				{ID: "n4", Kind: KindInternalInterview, By: b, At: at("2026-01-20"), SubjectType: "candidate", SubjectID: "c2"},
			},
			ScreeningNotes: map[string]bool{note: true},
			Submitted:      []CVSent{{By: a, CandidateID: "c1", At: at("2026-01-13"), ApplicationID: "app1", JobID: "j1"}},
			Emailed:        []CVSent{{By: a, CandidateID: "c1", At: at("2026-01-13")}, {By: b, CandidateID: "c2", At: at("2026-02-10")}},
		},
		Moves: []CategoryMove{
			{By: a, ApplicationID: "app1", CandidateID: "c1", Category: "interview", At: at("2026-01-15")},
			{By: a, ApplicationID: "app1", CandidateID: "c1", Category: "interview", At: at("2026-02-15")}, // again, in February
			{By: b, ApplicationID: "app2", CandidateID: "c2", Category: "offer", At: at("2026-02-16")},
			{By: "wrk_ai", ApplicationID: "app3", CandidateID: "c3", Category: "interview", At: at("2026-02-16")}, // the app's own
		},
		Placements: []Placement{
			{ApplicationID: "app1", RecruiterID: &a, Status: "active", FeeAmount: myr, FeeCurrency: myrC, StartDate: date("2026-01-25"), RecordedAt: at("2026-01-10")},
			{ApplicationID: "app2", RecruiterID: &b, Status: "active", FeeAmount: usd, FeeCurrency: usdC, StartDate: date("2026-02-20"), RecordedAt: at("2026-01-11")},
			{ApplicationID: "app4", RecruiterID: &a, Status: "cancelled", FeeAmount: myr, FeeCurrency: myrC, StartDate: date("2026-02-02")},
			{ApplicationID: "app5", RecruiterID: &b, Status: "fell_through", FeeAmount: myr, FeeCurrency: myrC, StartDate: date("2026-02-03")},
			{ApplicationID: "app6", RecruiterID: &a, Status: "active", FeeAmount: myr, FeeCurrency: myrC, StartDate: date("2026-03-02")}, // after the range
			{ApplicationID: "app7", RecruiterID: &a, Status: "active", StartDate: date("2026-02-05"), RecordedAt: at("2026-02-01")},      // no fee
			{ApplicationID: "app8", Status: "active", FeeAmount: usd, FeeCurrency: usdC, StartDate: date("2026-02-06")},                  // no one credited
		},
	}
}

var perfMetrics = []string{ActCalls, ActClientCalls, ActClientMeetings, ActInternalInterviews, ActCVsSent, ActPlacements}

func countOf(r PerfRow, metric string) int {
	switch metric {
	case ActCalls:
		return r.Calls
	case ActClientCalls:
		return r.Clients
	case ActClientMeetings:
		return r.Meetings
	case ActInternalInterviews:
		return r.Internal
	case ActCVsSent:
		return r.CVsSent
	case ActPlacements:
		return r.Placements
	}
	return r.Categories[metric[len(categoryPrefix):]]
}

func only(items []Item, metric string) []Item {
	var out []Item
	for _, it := range items {
		if it.Activity == metric {
			out = append(out, it)
		}
	}
	return out
}

func feesOf(items []Item) []MoneyTotal {
	sums := map[string]*big.Rat{}
	for _, it := range items {
		if it.Fee != nil {
			v, _ := new(big.Rat).SetString(it.Fee.Amount)
			if sums[it.Fee.Currency] == nil {
				sums[it.Fee.Currency] = new(big.Rat)
			}
			sums[it.Fee.Currency].Add(sums[it.Fee.Currency], v)
		}
	}
	return moneyTotals(sums)
}

func TestPerfItemsAreWhatPerformanceCounts(t *testing.T) {
	f := perfFixture()
	day := func(t time.Time) time.Time { return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC) }
	buckets, errs := Buckets(Month, date("2026-01-01"), date("2026-02-28"))
	require.Empty(t, errs)
	metrics := append(append([]string{}, perfMetrics...), categoryPrefix+"interview", categoryPrefix+"offer")
	for name, chosen := range map[string]func(string) bool{
		"everyone": func(string) bool { return true },
		"only b":   func(id string) bool { return id == "usr_b" },
	} {
		t.Run(name, func(t *testing.T) {
			rows, total := Performance(f, buckets, day, chosen)
			parts := splitFacts(f, buckets, day)
			for i, r := range append(append([]PerfRow{}, rows...), total) {
				items := PerfItems(f, r.From, r.To, day, chosen)
				if i < len(rows) {
					assert.Equal(t, items, PerfItems(parts[i], r.From, r.To, day, chosen), "row %d: split first, the same", i)
				}
				for _, m := range metrics {
					assert.Len(t, only(items, m), countOf(r, m), "row %d (%s): %s", i, r.From.Format(time.DateOnly), m)
				}
				assert.Equal(t, r.Fees, feesOf(items), "row %d: the fees are those of the placements listed", i)
			}
		})
	}

	rows, total := Performance(f, buckets, day, func(string) bool { return true })
	assert.Equal(t, [2]int{1, 1}, [2]int{rows[0].Categories["interview"], rows[1].Categories["interview"]}, "moved in again in February")
	assert.Equal(t, 1, total.Categories["interview"], "but once over the range; the app's own left out")
	assert.Equal(t, 1, total.Calls, "a screening call and its note: one call")
	cvs := only(PerfItems(f, total.From, total.To, day, func(string) bool { return true }), ActCVsSent)
	require.Len(t, cvs, 2)
	assert.Equal(t, "both", cvs[0].Kind, "moved to Submitted and emailed the same day: once")
	assert.Equal(t, 4, total.Placements, "those that stand in the range, with or without a fee or anyone credited")
	assert.Equal(t, []MoneyTotal{{Currency: "MYR", Amount: "15000.00"}, {Currency: "USD", Amount: "5001.00"}}, total.Fees)
	_, onlyB := Performance(f, buckets, day, func(id string) bool { return id == "usr_b" })
	assert.Equal(t, 1, onlyB.Placements, "a placement credited to no one is the whole team's only")
}

func TestPerfItemsPlacementsGoByStartDayAndStand(t *testing.T) {
	f := perfFixture()
	day := func(t time.Time) time.Time { return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC) }
	all := func(string) bool { return true }
	feb := only(PerfItems(f, date("2026-02-01"), date("2026-02-28"), day, all), ActPlacements)
	var apps []string
	for _, it := range feb {
		apps = append(apps, it.ApplicationID)
	}
	assert.Equal(t, []string{"app2", "app7", "app8"}, apps, "by start day (app2 was recorded in January); cancelled and fallen through left out")
	assert.Equal(t, "usr_b", feb[0].By)
	assert.Equal(t, date("2026-01-11").Add(9*time.Hour), feb[0].At, "when it was recorded")
	assert.Equal(t, date("2026-02-20"), *feb[0].When, "its start day")
	assert.Equal(t, &MoneyTotal{Currency: "USD", Amount: "2500.50"}, feb[0].Fee)
	assert.Nil(t, feb[1].Fee, "no fee recorded")
	assert.Empty(t, feb[2].By, "no one credited")

	byStartDay(feb)
	assert.Equal(t, "app2", feb[0].ApplicationID, "the latest start first")
	assert.Equal(t, "app7", feb[2].ApplicationID)
}

func TestValidPerfMetric(t *testing.T) {
	cats := []string{"interview", "offer"}
	for _, m := range []string{"calls", "clientCalls", "clientMeetings", "internalInterviews", "cvsSent", "placements", "category:offer"} {
		assert.True(t, ValidPerfMetric(m, cats), m)
	}
	for _, m := range []string{"interviews", "category:nope", "category:", "billings", ""} {
		assert.False(t, ValidPerfMetric(m, cats), m)
	}
}
