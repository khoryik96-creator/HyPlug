package reports

// The forecast board, as plain functions on plain values: a month's
// candidates behind the forecast and pipeline, per recruiter, each with its
// value and forecast, and the totals that follow them.

import (
	"math/big"
	"sort"
	"strings"
)

// HideMoney takes every amount off lines (and what would tell one), for
// someone who may not see fees.
func HideMoney(lines []Line) {
	for i := range lines {
		l := &lines[i]
		l.Fee, l.Worked, l.Expected, l.Currency, l.FromPlacement, l.Typed, l.Gap = nil, nil, nil, "", false, false, ""
	}
}

// CreditedTo keeps the lines credited to a recruiter.
func CreditedTo(lines []Line, recruiterID string) []Line {
	var out []Line
	for _, l := range lines {
		if l.RecruiterID != nil && *l.RecruiterID == recruiterID {
			out = append(out, l)
		}
	}
	return out
}

// BoardMonths are this month and every later month with a line, in order.
func BoardMonths(lines []Line, this string) []string {
	seen := map[string]bool{this: true}
	out := []string{this}
	for _, l := range lines {
		if !seen[l.Month] && l.Month > this {
			seen[l.Month] = true
			out = append(out, l.Month)
		}
	}
	sort.Strings(out)
	return out
}

// BoardGroup is a recruiter's candidates in a month (Key "" for those with
// no recruiter), with the totals of those counted.
type BoardGroup struct {
	Key    string
	Totals []Total
	Rows   []Line
}

// stageOrder puts the candidates nearest a fee first.
var stageOrder = map[string]int{"placed": 0, "offer": 1, "interview": 2, "submitted": 3}

// BoardGroups are the lines of month per recruiter: the rows placed first,
// then offer, interview and submitted, the most forecast first; the
// recruiters by their forecast in the main currency (the one most lines are
// in), then by name, those with no recruiter last.
func BoardGroups(lines []Line, month string, names map[string]string) []BoardGroup {
	index := map[string]int{}
	var groups []BoardGroup
	var inMonth []Line
	for _, l := range lines {
		if l.Month != month {
			continue
		}
		inMonth = append(inMonth, l)
		k := ""
		if l.RecruiterID != nil {
			k = *l.RecruiterID
		}
		i, ok := index[k]
		if !ok {
			i, index[k] = len(groups), len(groups)
			groups = append(groups, BoardGroup{Key: k})
		}
		groups[i].Rows = append(groups[i].Rows, l)
		if l.Expected != nil {
			groups[i].Totals = add(groups[i].Totals, l)
		}
	}
	main := mainCurrency(counted(inMonth))
	for i := range groups {
		sortTotals(groups[i].Totals)
		sortRows(groups[i].Rows)
	}
	sort.SliceStable(groups, func(i, j int) bool {
		a, b := groups[i], groups[j]
		if (a.Key == "") != (b.Key == "") {
			return b.Key == ""
		}
		x, y := expectedIn(a.Totals, main), expectedIn(b.Totals, main)
		if c := x.Cmp(y); c != 0 {
			return c > 0
		}
		return strings.ToLower(names[a.Key]) < strings.ToLower(names[b.Key])
	})
	return groups
}

func counted(lines []Line) []Line {
	var out []Line
	for _, l := range lines {
		if l.Expected != nil {
			out = append(out, l)
		}
	}
	return out
}

// expectedIn is what totals expect in a currency (zero when none).
func expectedIn(totals []Total, currency string) *big.Rat {
	for _, t := range totals {
		if t.Currency == currency {
			return t.Expected
		}
	}
	return new(big.Rat)
}

func sortRows(rows []Line) {
	sort.SliceStable(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]
		if stageOrder[a.Stage] != stageOrder[b.Stage] {
			return stageOrder[a.Stage] < stageOrder[b.Stage]
		}
		if (a.Expected == nil) != (b.Expected == nil) {
			return b.Expected == nil
		}
		if a.Expected != nil {
			if c := a.Expected.Cmp(b.Expected); c != 0 {
				return c > 0
			}
		}
		return a.CandidateName < b.CandidateName
	})
}
