package reports

// Performance over time, as plain functions on plain values: a range of days
// split into weeks, months, quarters or years; in each, the CVs sent, the
// candidates moved into each stage category, the placements and their fees;
// how many candidates at each category went on to the next; and how long jobs
// took to their first CV and to their first placement.

import (
	"math"
	"math/big"
	"sort"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// Grains the performance report splits a range into (also Week and Month).
const (
	Quarter = "quarter"
	Year    = "year"
)

// isPerson is whether an actor is a person (a user), not the app's own work.
func isPerson(id string) bool { return strings.HasPrefix(id, "usr_") }

// MaxBuckets is the most periods one performance report has.
const MaxBuckets = 160

// Bucket is one period of a performance report (days, inclusive).
type Bucket struct{ From, To time.Time }

// bucketStart is the first day of the week, month, quarter or year day is in.
func bucketStart(grain string, day time.Time) time.Time {
	switch grain {
	case Week:
		first, _ := PeriodOf(Week, day)
		return first
	case Quarter:
		return time.Date(day.Year(), (day.Month()-1)/3*3+1, 1, 0, 0, 0, 0, time.UTC)
	case Year:
		return time.Date(day.Year(), 1, 1, 0, 0, 0, 0, time.UTC)
	default:
		return time.Date(day.Year(), day.Month(), 1, 0, 0, 0, 0, time.UTC)
	}
}

func bucketEnd(grain string, start time.Time) time.Time {
	switch grain {
	case Week:
		return start.AddDate(0, 0, 6)
	case Quarter:
		return start.AddDate(0, 3, -1)
	case Year:
		return start.AddDate(1, 0, -1)
	default:
		return start.AddDate(0, 1, -1)
	}
}

// Buckets splits first..last into the grain's periods, the first and last
// cut to the range.
func Buckets(grain string, first, last time.Time) ([]Bucket, apperr.FieldErrors) {
	var errs apperr.FieldErrors
	if grain != Week && grain != Month && grain != Quarter && grain != Year {
		errs.Add("grain", "must be week, month, quarter or year")
		return nil, errs
	}
	if first.After(last) {
		errs.Add("from", "is after the end of the period")
		return nil, errs
	}
	var out []Bucket
	for start := bucketStart(grain, first); !start.After(last); start = bucketEnd(grain, start).AddDate(0, 0, 1) {
		if len(out) == MaxBuckets {
			errs.Add("grain", "too many periods: choose a longer one or a shorter range")
			return nil, errs
		}
		b := Bucket{From: start, To: bucketEnd(grain, start)}
		if b.From.Before(first) {
			b.From = first
		}
		if b.To.After(last) {
			b.To = last
		}
		out = append(out, b)
	}
	return out, errs
}

// PerfFacts are what happened in a range: calls, client meetings, internal
// interviews and CVs sent (Activity: its screening calls, call notes,
// screening notes, submitted and emailed; the rest left empty), moves into
// categories (apart: a stage counts once per period, and conversions use
// them), and placements starting.
type PerfFacts struct {
	Activity   Facts
	Moves      []CategoryMove
	Placements []Placement
}

// PerfRow is one period's figures (or the whole range's).
type PerfRow struct {
	From, To   time.Time
	Calls      int // with candidates
	Clients    int // calls with clients
	Meetings   int // client meetings
	Internal   int // internal interviews
	CVsSent    int
	Categories map[string]int
	Placements int
	Fees       []MoneyTotal
}

// Performance counts each period's figures and the whole range's, for the
// people chosen (by user id; "~" is no one credited). A CV counts once per
// person, candidate and day; a candidate once per person and category in a
// period (and in the range), on however many jobs. Placements that stand
// count, with their fees. The app's own work (a worker, an automation) is no
// one's: its CVs and moves are left out, as in the activity. Each number is
// the length of PerfItems' list over the period's days (or the range's).
func Performance(f PerfFacts, buckets []Bucket, day func(time.Time) time.Time, chosen func(string) bool) ([]PerfRow, PerfRow) {
	rows := make([]PerfRow, len(buckets))
	if len(buckets) == 0 {
		return rows, PerfRow{Categories: map[string]int{}, Fees: []MoneyTotal{}}
	}
	parts := splitFacts(f, buckets, day)
	for i, b := range buckets {
		rows[i] = tally(PerfItems(parts[i], b.From, b.To, day, chosen), b.From, b.To)
	}
	first, last := buckets[0].From, buckets[len(buckets)-1].To
	return rows, tally(PerfItems(f, first, last, day, chosen), first, last)
}

func moneyTotals(sums map[string]*big.Rat) []MoneyTotal {
	out := []MoneyTotal{}
	for currency, sum := range sums {
		out = append(out, MoneyTotal{Currency: currency, Amount: sum.FloatString(2)})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Currency < out[j].Currency })
	return out
}

// Conversion is, of the candidates moved into one category in the range, how
// many reached the next (or went further) by now.
type Conversion struct {
	From, To         string
	Entered, Reached int
}

// Reach is an application getting to a category at a time.
type Reach struct {
	Category string
	At       time.Time
}

// Conversions works out, for each category after the first (in the company's
// order), how many candidates moved into the one before it in the range went
// on to reach it or further afterwards: what they had reached before (a
// candidate moved back for another round) does not count. reached gives
// every category each application got to, and when.
func Conversions(cohort []CategoryMove, reached map[string][]Reach, order []string) []Conversion {
	pos := map[string]int{}
	for i, key := range order {
		pos[key] = i
	}
	entered := map[string]map[string]time.Time{} // category -> application -> first entered in the range
	for _, m := range cohort {
		if entered[m.Category] == nil {
			entered[m.Category] = map[string]time.Time{}
		}
		if at, ok := entered[m.Category][m.ApplicationID]; !ok || m.At.Before(at) {
			entered[m.Category][m.ApplicationID] = m.At
		}
	}
	var out []Conversion
	for i := 1; i < len(order); i++ {
		c := Conversion{From: order[i-1], To: order[i]}
		for app, at := range entered[order[i-1]] {
			c.Entered++
			for _, r := range reached[app] {
				if p, ok := pos[r.Category]; ok && p >= i && !r.At.Before(at) {
					c.Reached++
					break
				}
			}
		}
		out = append(out, c)
	}
	return out
}

// Span is a job's time from being opened to something (its first CV sent,
// or its first placement).
type Span struct {
	JobID           string
	Opened, Reached time.Time
}

// AverageDays is the average of the spans in days (one decimal), and how many
// jobs it is over; nil when there are none.
func AverageDays(spans []Span) (*float64, int) {
	if len(spans) == 0 {
		return nil, 0
	}
	sum := 0.0
	for _, s := range spans {
		sum += math.Max(0, s.Reached.Sub(s.Opened).Hours()/24)
	}
	avg := math.Round(sum/float64(len(spans))*10) / 10
	return &avg, len(spans)
}

// FirstOf is each job's first time among some (moves and emails alike), but
// for jobs that had one before (earlier), in job order. Pure: unit tested.
func FirstOf(a, b []JobFirst, earlier map[string]bool) []JobFirst {
	first := map[string]time.Time{}
	for _, f := range append(append([]JobFirst{}, a...), b...) {
		if at, ok := first[f.JobID]; !earlier[f.JobID] && (!ok || f.At.Before(at)) {
			first[f.JobID] = f.At
		}
	}
	out := make([]JobFirst, 0, len(first))
	for id, at := range first {
		out = append(out, JobFirst{JobID: id, At: at})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].JobID < out[j].JobID })
	return out
}
