package reports

// What is behind each performance number: the calls, CVs sent, candidates
// moved into a category and placements themselves over some days. Performance
// counts these, so a list always holds as many as its number says.

import (
	"math/big"
	"sort"
	"strings"
	"time"
)

// PerfItems lists what is behind the performance numbers over the days
// first..last (the company's, inclusive) for the people chosen counts: each
// item is counted once (a meeting or interview several of them joined too). Calls and CVs as ItemsOf lists them; a candidate
// moved into a category once per person and category over these days;
// placements that stand by start day, with their fee. The app's own work is
// no one's. Performance counts these, so a list is its number.
func PerfItems(f PerfFacts, first, last time.Time, day func(time.Time) time.Time, chosen func(string) bool) []Item {
	in := func(d time.Time) bool { return !d.Before(first) && !d.After(last) }
	var out []Item
	acts := Facts{ScreeningCalls: f.Activity.ScreeningCalls, CallNotes: f.Activity.CallNotes, ScreeningNotes: f.Activity.ScreeningNotes,
		Submitted: f.Activity.Submitted, Emailed: f.Activity.Emailed}
	for _, it := range ItemsOf(acts, day) {
		d := it.At
		if !it.DayOnly {
			d = day(it.At)
		}
		if chosen(it.By) && in(d) {
			out = append(out, it)
		}
	}
	out = OncePerNote(out) // a meeting several of them joined counts once for them together
	moved := map[string]bool{}
	for _, m := range f.Moves { // in the order they were made: the first is listed
		key := m.By + "|" + m.CandidateID + "|" + m.Category
		if !isPerson(m.By) || !chosen(m.By) || !in(day(m.At)) || moved[key] {
			continue
		}
		moved[key] = true
		out = append(out, Item{Activity: categoryPrefix + m.Category, By: m.By, At: m.At, Subject: Ref{"candidate", m.CandidateID},
			ApplicationID: m.ApplicationID, JobID: m.JobID})
	}
	for _, p := range f.Placements {
		if p.Status != "active" || !chosen(idOf(p.RecruiterID)) || !in(p.StartDate) {
			continue
		}
		start := p.StartDate
		it := Item{Activity: ActPlacements, At: p.RecordedAt, ApplicationID: p.ApplicationID, When: &start}
		if p.RecruiterID != nil {
			it.By = *p.RecruiterID
		}
		if p.FeeAmount != nil && p.FeeCurrency != nil {
			if amount, ok := new(big.Rat).SetString(*p.FeeAmount); ok {
				it.Fee = &MoneyTotal{Currency: *p.FeeCurrency, Amount: amount.FloatString(2)}
			}
		}
		out = append(out, it)
	}
	return out
}

// bucketOf is the index of the bucket day d is in; -1 when none.
func bucketOf(buckets []Bucket, d time.Time) int {
	i := sort.Search(len(buckets), func(i int) bool { return !buckets[i].To.Before(d) })
	if i < len(buckets) && !d.Before(buckets[i].From) {
		return i
	}
	return -1
}

// splitFacts puts each fact in the bucket of its day, in one pass: what falls
// in none is left out. Every part keeps all the screening notes written with
// a call, so a call's note written in another period is still the call.
func splitFacts(f PerfFacts, buckets []Bucket, day func(time.Time) time.Time) []PerfFacts {
	parts := make([]PerfFacts, len(buckets))
	for i := range parts {
		parts[i].Activity.ScreeningNotes = f.Activity.ScreeningNotes
	}
	put := func(d time.Time, add func(p *PerfFacts)) {
		if i := bucketOf(buckets, d); i >= 0 {
			add(&parts[i])
		}
	}
	for _, c := range f.Activity.ScreeningCalls {
		put(c.Day, func(p *PerfFacts) { p.Activity.ScreeningCalls = append(p.Activity.ScreeningCalls, c) })
	}
	for _, n := range f.Activity.CallNotes {
		put(day(n.At), func(p *PerfFacts) { p.Activity.CallNotes = append(p.Activity.CallNotes, n) })
	}
	for _, cv := range f.Activity.Submitted {
		put(day(cv.At), func(p *PerfFacts) { p.Activity.Submitted = append(p.Activity.Submitted, cv) })
	}
	for _, cv := range f.Activity.Emailed {
		put(day(cv.At), func(p *PerfFacts) { p.Activity.Emailed = append(p.Activity.Emailed, cv) })
	}
	for _, m := range f.Moves {
		put(day(m.At), func(p *PerfFacts) { p.Moves = append(p.Moves, m) })
	}
	for _, pl := range f.Placements {
		put(pl.StartDate, func(p *PerfFacts) { p.Placements = append(p.Placements, pl) })
	}
	return parts
}

// tally counts the items of one period (or the range), and adds up the fees
// of its placements per currency.
func tally(items []Item, from, to time.Time) PerfRow {
	r := PerfRow{From: from, To: to, Categories: map[string]int{}}
	fees := map[string]*big.Rat{}
	for _, it := range items {
		switch it.Activity {
		case ActCalls:
			r.Calls++
		case ActClientCalls:
			r.Clients++
		case ActClientMeetings:
			r.Meetings++
		case ActInternalInterviews:
			r.Internal++
		case ActCVsSent:
			r.CVsSent++
		case ActPlacements:
			r.Placements++
			if it.Fee == nil {
				continue
			}
			amount, ok := new(big.Rat).SetString(it.Fee.Amount)
			if !ok {
				continue
			}
			if fees[it.Fee.Currency] == nil {
				fees[it.Fee.Currency] = new(big.Rat)
			}
			fees[it.Fee.Currency].Add(fees[it.Fee.Currency], amount)
		default:
			r.Categories[strings.TrimPrefix(it.Activity, categoryPrefix)]++
		}
	}
	r.Fees = moneyTotals(fees)
	return r
}
