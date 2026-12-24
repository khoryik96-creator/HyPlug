package companion

// The pool of page samples a fix is made from and checked on (1.264.0): for
// each read a few pages it failed on, was rescued on by the companion's own
// fallback, and worked on, the same page once, for 14 days after it was last
// seen. One page is how the 19 December 2026 suggestion went wrong; several,
// and one that works, show what a fix would do.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"slices"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
)

// What one fix is made from, at most.
const (
	mostFailedSent  = 5 // with the one it was asked for
	mostRescuedSent = 2
	mostWorkedSent  = 3
	mostNodesSent   = 8000
	// Pages it failed on longer ago than this before the newest show another change of LinkedIn's, or none.
	failedTogether = 3 * 24 * time.Hour
)

// poolSample is a sample of the pool.
type poolSample struct {
	Sample
	ID, Version, By string
	KeptAt          time.Time
}

func pageHash(nodes []SampleNode) (string, []byte, error) {
	data, err := json.Marshal(nodes)
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:]), data, err
}

// keepPool adds a checked sample to its read's pool and trims the pool; a page
// kept already is kept from now on instead, as it was read this time.
func keepPool(ctx context.Context, tx pgx.Tx, version string, sample Sample) error {
	hash, nodes, err := pageHash(sample.Nodes)
	if err != nil {
		return err
	}
	found := sample.Found
	if found == nil {
		found = map[string][]int{}
	}
	where, err := json.Marshal(found)
	if err != nil {
		return err
	}
	q, keys := store.New(tx), append([]string{}, sample.Keys...)
	again, err := q.PoolSampleAgain(ctx, store.PoolSampleAgainParams{Read: sample.Read, CompanionVersion: version, Kind: sample.Kind,
		Keys: keys, Found: where, Cut: sample.Cut, PageHash: hash})
	if err != nil || again > 0 {
		return err
	}
	if err := q.PoolSample(ctx, store.PoolSampleParams{Read: sample.Read, CompanionVersion: version, Kind: sample.Kind, Nodes: nodes,
		Keys: keys, Found: where, Cut: sample.Cut, PageHash: hash}); err != nil {
		return err
	}
	if err := q.TrimPool(ctx, sample.Read); err != nil {
		return err
	}
	if sample.Kind == SampleFailed {
		return nil // audited as the newest of its read (keepSample)
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "companion_sample.kept", EntityType: "companion_read",
		EntityID: sample.Read + " " + version, Changes: map[string]any{"kind": sample.Kind, "elements": len(sample.Nodes), "places": len(sample.Keys), "cut": sample.Cut}})
}

func poolOf(ctx context.Context, tx pgx.Tx, read string) ([]poolSample, error) {
	rows, err := store.New(tx).PoolSamples(ctx, read)
	if err != nil {
		return nil, err
	}
	out := make([]poolSample, len(rows))
	for i, r := range rows {
		out[i] = poolSample{Sample: Sample{Read: read, Keys: r.Keys, Cut: r.Cut, Kind: r.Kind}, ID: "p" + strconv.FormatInt(r.ID, 10),
			Version: r.CompanionVersion, By: r.ReportedBy, KeptAt: r.KeptAt}
		if err := json.Unmarshal(r.Nodes, &out[i].Nodes); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(r.Found, &out[i].Found); err != nil {
			return nil, err
		}
	}
	return out, nil
}

// Sent are the samples a fix is made from: the one it was asked for first
// (primary; nil: the pool's newest failed one, or rescued one, of the version
// when it has one), pages it worked on, then others it failed on (of different people
// first) and was rescued on; at most 8, 8000 elements in all.
func Sent(primary *poolSample, pool []poolSample, version string) []poolSample {
	if primary == nil {
		for _, want := range []func(poolSample) bool{
			func(p poolSample) bool { return p.Kind == SampleFailed && p.Version == version },
			func(p poolSample) bool { return p.Kind == SampleRescued && p.Version == version },
			func(p poolSample) bool { return p.Kind == SampleFailed },
			func(p poolSample) bool { return p.Kind == SampleRescued },
		} {
			if i := slices.IndexFunc(pool, want); i >= 0 {
				primary = &pool[i]
				break
			}
		}
	}
	if primary == nil {
		return nil
	}
	out := []poolSample{*primary}
	nodes := len(primary.Nodes)
	has := func(p poolSample) bool {
		return slices.ContainsFunc(out, func(o poolSample) bool { return o.ID == p.ID })
	}
	add := func(kind string, most int, ok func(poolSample) bool) {
		n := 0
		for _, o := range out {
			if o.Kind == kind {
				n++
			}
		}
		for _, p := range pool {
			if n >= most || len(out) >= maxFixSamples {
				return
			}
			if p.Kind != kind || has(p) || nodes+len(p.Nodes) > mostNodesSent || !ok(p) {
				continue
			}
			out = append(out, p)
			nodes += len(p.Nodes)
			n++
		}
	}
	together := func(p poolSample) bool { return primary.KeptAt.Sub(p.KeptAt).Abs() <= failedTogether }
	someoneElse := func(p poolSample) bool {
		return together(p) && !slices.ContainsFunc(out, func(o poolSample) bool { return o.Kind != SampleWorked && o.By == p.By })
	}
	add(SampleWorked, mostWorkedSent-1, func(poolSample) bool { return true })
	add(SampleFailed, mostFailedSent, someoneElse)
	add(SampleRescued, 1, someoneElse)
	add(SampleFailed, mostFailedSent-1, together)
	add(SampleRescued, mostRescuedSent, together)
	add(SampleWorked, mostWorkedSent, func(poolSample) bool { return true })
	return out
}

// sentPages are the samples as the evidence keeps them: who reported each
// only as a number.
func sentPages(sent []poolSample) []SentPage {
	var by []string
	out := make([]SentPage, len(sent))
	for i, p := range sent {
		n := slices.Index(by, p.By)
		if n < 0 {
			by = append(by, p.By)
			n = len(by) - 1
		}
		out[i] = SentPage{ID: p.ID, Kind: p.Kind, By: n + 1, Day: p.KeptAt.UTC().Format(time.DateOnly)}
	}
	return out
}
