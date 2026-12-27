package matching

// A job's key requirements: what the AI lists as telling a fit for the job
// apart ("month-end closing", "SAP FICO", "ACCA"), once for each version of
// the job's text, in its first answers about it (sendScope). Every CV is then
// compared with the list at no AI use, by its words and by meaning: two of
// the numbers people are compared by (learned.go), and what an expected
// score's reasons name.

import (
	"context"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

const (
	maxKeyRequirements = 12
	keyExamples        = 2    // of those a CV names, given in its reason
	keyFarther         = -0.5 // spreads less near than those listed usually come: with none of its words either, a CV does not have it
)

// KeyRequirements is the AI's list as it is kept: each thing once, and none
// about who a person is.
func KeyRequirements(listed []string) []string {
	out, had := []string{}, map[string]bool{}
	for _, item := range cleanList(listed) {
		if key := strings.ToLower(item); !had[key] && !personal.MatchString(item) && len(out) < maxKeyRequirements {
			had[key], out = true, append(out, item)
		}
	}
	return out
}

// inKey is a job's key requirements (none: the AI has not listed them), and
// what each candidate's CV has of them.
type inKey struct {
	list []string
	said map[string]float64   // the share of each one's words it has, on average (none: left out)
	near map[string][]float64 // how near it comes to each by meaning (not read: left out)
}

// of is a candidate's two numbers (they have a CV).
func (k inKey) of(id string) (said, near float64) {
	each, read := k.near[id]
	if len(k.list) == 0 || !read {
		return math.NaN(), math.NaN()
	}
	for _, one := range each {
		near += one / float64(len(each))
	}
	return k.said[id], near
}

// keyIn compares these candidates' CVs with what the AI listed the job asks
// for, as the job's text is now. While the list is being read by meaning
// (reading) it counts for nothing yet: the next look compares with it.
func (s *Service) keyIn(ctx context.Context, tx pgx.Tx, p authz.Principal, j Job, ids []string) (key inKey, reading bool, err error) {
	if j.ID == "" { // a lead's ad: the AI read nobody for it
		return key, false, nil
	}
	version := JobVersion(j)
	rows, err := store.New(tx).JobKeyRequirements(ctx, store.JobKeyRequirementsParams{JobID: &j.ID, JobHash: &version})
	if err != nil || len(rows) == 0 {
		return key, false, err
	}
	near, reading, err := s.deps.Meaning.Each(ctx, tx, p, rows[0], ids)
	if err != nil || len(near) == 0 {
		return key, reading, err
	}
	said, err := s.deps.CVs.LineShares(ctx, tx, rows[0], ids)
	return inKey{list: rows[0], said: said, near: near}, false, err
}

// oneOf parts what the AI lists as one of several ("SAP or Oracle ERP"),
// likeIt is a last of them that names none ("or equivalent"), and before is
// what stands before the first of them for all ("degree in").
var (
	oneOf  = regexp.MustCompile(`(?i),?\s+(?:and/)?or\s+`)
	likeIt = regexp.MustCompile(`(?i)^(?:(?:an?|any|its|the|some)\s+)?(?:equivalents?|similar|related|relevant|comparable|others?|higher|above|better)\b`)
	before = regexp.MustCompile(`(?i)^.*\s(?:in|of|with|for|on)\s`)
)

// waysToName are the ways a CV may name one of the list: any of "C++ or C#"
// is enough. What they share belongs to each: "SAP or Oracle ERP" is SAP ERP
// or Oracle ERP, "degree in law or finance" a degree in one of them. alike:
// it takes others like them too ("ACCA or equivalent"), so that no CV can be
// said to lack it by its words.
func waysToName(item string) (ways []string, alike bool) {
	parts := oneOf.Split(item, -1)
	if len(parts) == 1 {
		return parts, false
	}
	shared := strings.Fields(parts[len(parts)-1])
	if alike = likeIt.MatchString(parts[len(parts)-1]); alike {
		parts, shared = parts[:len(parts)-1], nil
	}
	first := before.FindString(parts[0])
	for i, part := range append(strings.Split(parts[0], ","), parts[1:]...) {
		words := strings.Fields(part)
		if len(words) < len(shared) {
			words = slices.Concat(words, shared[len(words):])
		}
		way := strings.Join(words, " ")
		if i > 0 && !before.MatchString(way) {
			way = first + way
		}
		ways = append(ways, way)
	}
	return ways, alike
}

// keyNamed is what a CV has of a job's key requirements: the ones it names
// in so many words, of how many (0: none are listed), and one it lacks.
type keyNamed struct {
	named   []string
	of      int
	lacking string
}

// namedKey says that of each of these candidates, beside each other.
func (s *Service) namedKey(ctx context.Context, tx pgx.Tx, key inKey, ids []string) (map[string]keyNamed, error) {
	var ways []string
	var of []int // which of the list each is a way to name
	for i, item := range key.list {
		each, _ := waysToName(item)
		for _, way := range each {
			ways, of = append(ways, way), append(of, i)
		}
	}
	each, err := s.deps.CVs.LinesSaid(ctx, tx, ways, ids)
	if err != nil {
		return nil, err
	}
	said := make(map[string]map[int]LineSaid, len(each))
	for id, has := range each {
		best := make(map[int]LineSaid, len(key.list))
		for way, one := range has {
			i := of[way]
			best[i] = LineSaid{Anywhere: max(best[i].Anywhere, one.Anywhere), Together: max(best[i].Together, one.Together)}
		}
		said[id] = best
	}
	return nameKey(key, said, ids), nil
}

func nameKey(key inKey, said map[string]map[int]LineSaid, ids []string) map[string]keyNamed {
	out := make(map[string]keyNamed, len(ids))
	for _, id := range ids {
		out[id] = keyNamed{of: len(key.list)}
	}
	for i, item := range key.list { // the most telling first
		usual, spread := nearness(key, i, ids)
		_, alike := waysToName(item)
		for _, id := range ids {
			one := out[id]
			switch has := said[id][i]; {
			case has.Together >= 1:
				one.named = append(one.named, item)
			case has.Anywhere == 0 && !alike && one.lacking == "" && len(key.near[id]) > i && scaledSignal(key.near[id][i], usual, spread) <= keyFarther:
				one.lacking = item
			}
			out[id] = one
		}
	}
	return out
}

// nearness is how near these candidates come to one of the list: usually, and how far they are spread around that.
func nearness(key inKey, item int, ids []string) (usual, spread float64) {
	n := 0.0
	for _, id := range ids {
		if near := key.near[id]; len(near) > item {
			usual, spread, n = usual+near[item], spread+near[item]*near[item], n+1
		}
	}
	if n == 0 {
		return 0, 0
	}
	usual /= n
	return usual, math.Sqrt(max(0, spread/n-usual*usual))
}

// speaksFor and speaksAgainst are what it says of them as a reason, for and
// against ("": nothing it can say).
func (k keyNamed) speaksFor() string {
	if len(k.named) == 0 {
		return ""
	}
	examples := make([]string, 0, keyExamples)
	for _, item := range k.named[:min(keyExamples, len(k.named))] {
		examples = append(examples, "“"+item+"”")
	}
	return fmt.Sprintf("CV names %s (%d of %d key requirements)", strings.Join(examples, " and "), len(k.named), k.of)
}

func (k keyNamed) speaksAgainst() string {
	switch named := len(k.named); {
	case named == 0:
		return fmt.Sprintf("CV names none of the %d key requirements", k.of)
	case 2*named <= k.of:
		return fmt.Sprintf("CV names only %d of %d key requirements", named, k.of)
	}
	return "" // most of them: that is not what counts against them
}
