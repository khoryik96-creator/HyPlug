package documents

// hp cv-accuracy (1.194.0): how often the CV reader reads right, across
// every company on the server. On the CVs a person reviewed (any
// correction or flag), each detail the candidate holds now is one a person
// set (corrected) or kept: per detail, how often the CV's reading (as it
// is now) says the same, and of the details the rules and the paid AI read
// two ways, how often the AI's reading was the one kept. Counts only:
// values are compared in memory, never printed or kept.

import (
	"context"
	"encoding/json"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
)

// accuracyPerCompany is how many reviewed CVs of a company are counted at most (the newest).
const accuracyPerCompany = 20000

// AccuracyField is one detail's count. WorkPass is the pass a work
// authorization rests on (checked against the one a person set).
type AccuracyField struct {
	Field       string
	Checked     int // readings where the candidate holds a value a person set or kept
	Right       int // of them, the reading says the same
	TwoWays     int // read two ways (the rules and the AI), the candidate holding one of them
	OtherChosen int // of them, the AI's reading is what the candidate holds
}

// AccuracyReader is how one reader did (its rules and learned scorer, the AI's part aside).
type AccuracyReader struct {
	Reader         string
	Checked, Right int
}

// AccuracyReport is what hp cv-accuracy prints: counts, never values.
type AccuracyReport struct {
	CVs     int
	Fields  []AccuracyField
	Readers []AccuracyReader
}

// AccuracyItem is one reviewed CV: its reading now and the candidate's values now (in memory only).
type AccuracyItem struct {
	CandidateID string
	Reader      string
	Reading     api.ParsedProfile
	Holds       map[string]string // by CV read field, and HoldsWorkAuthorization
}

// AccuracyItems are tx's company's reviewed CVs with their readings (Holds left to fill).
func AccuracyItems(ctx context.Context, tx pgx.Tx) ([]AccuracyItem, error) {
	rows, err := store.New(tx).AccuracyCVs(ctx, accuracyPerCompany)
	out := make([]AccuracyItem, 0, len(rows))
	for _, r := range rows {
		item := AccuracyItem{CandidateID: r.CandidateID, Reader: r.Parser}
		if json.Unmarshal(r.ParsedProfile, &item.Reading) != nil {
			continue
		}
		out = append(out, item)
	}
	return out, err
}

// readerFamily is a reader's own part: its rules and learned scorer, not what the AI added.
func readerFamily(reader string) string {
	var own []string
	for _, part := range strings.Split(reader, "+") {
		if !strings.HasPrefix(part, "ai") {
			own = append(own, part)
		}
	}
	if len(own) == 0 {
		return "unknown"
	}
	return strings.Join(own, "+")
}

// passRead is the pass a reading says the candidate holds ("none" for none
// of theirs; "" when its reader did not say).
func passRead(p api.ParsedProfile) string {
	if !p.WorkPass.IsSpecified() {
		return ""
	}
	if v, err := p.WorkPass.Get(); err == nil {
		return v.Value
	}
	return "none"
}

// CountAccuracy counts how often the readings say what the candidates hold now.
func CountAccuracy(items []AccuracyItem) AccuracyReport {
	out := AccuracyReport{CVs: len(items)}
	fields := append(slices.Clone(CVReadFields), "workPass")
	counts := map[string]*AccuracyField{}
	readers := map[string]*AccuracyReader{}
	var order []string
	for _, it := range items {
		family := readerFamily(it.Reader)
		r := readers[family]
		if r == nil {
			r = &AccuracyReader{Reader: family}
			readers[family] = r
			order = append(order, family)
		}
		for _, f := range fields {
			holds, read := it.Holds[f], readingOf(it.Reading, f)
			if f == "workPass" {
				holds, read = WorkPassOf(it.Holds[HoldsWorkAuthorization]), passRead(it.Reading)
				if read == "" {
					continue // read before readers said: not counted
				}
			}
			if holds == "" {
				continue
			}
			c := counts[f]
			if c == nil {
				c = &AccuracyField{Field: f}
				counts[f] = c
			}
			c.Checked++
			r.Checked++
			if SameReading(f, read, holds) {
				c.Right++
				r.Right++
			}
			if other := otherReadingOf(it.Reading, f); other != "" && (SameReading(f, other, holds) || SameReading(f, read, holds)) {
				c.TwoWays++
				if SameReading(f, other, holds) && !SameReading(f, read, holds) {
					c.OtherChosen++
				}
			}
		}
	}
	for _, f := range fields {
		if c := counts[f]; c != nil {
			out.Fields = append(out.Fields, *c)
		}
	}
	for _, name := range order {
		out.Readers = append(out.Readers, *readers[name])
	}
	return out
}
