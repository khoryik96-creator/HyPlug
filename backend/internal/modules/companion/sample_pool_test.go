package companion

import (
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func pooled(id, kind, by, version string, kept time.Duration, nodes int) poolSample {
	return poolSample{Sample: Sample{Kind: kind, Nodes: make([]SampleNode, nodes)}, ID: id, Version: version, By: by, KeptAt: healNow.Add(-kept)}
}

func ids(list []poolSample) []string {
	out := make([]string, len(list))
	for i, p := range list {
		out[i] = p.ID
	}
	return out
}

func TestAFixIsMadeFromDifferentPeoplesPagesAndOnesTheReadWorkedOn(t *testing.T) {
	pool := []poolSample{
		pooled("f1", SampleFailed, "dana", "1.26.0", 1*time.Hour, 100),
		pooled("f2", SampleFailed, "dana", "1.26.0", 2*time.Hour, 100),
		pooled("f3", SampleFailed, "lim", "1.26.0", 3*time.Hour, 100),
		pooled("f4", SampleFailed, "lim", "1.25.2", 4*time.Hour, 100),
		pooled("old", SampleFailed, "someone", "1.25.2", 9*24*time.Hour, 100),
		pooled("r1", SampleRescued, "ali", "1.26.0", 5*time.Hour, 100),
		pooled("w1", SampleWorked, "dana", "1.26.0", 6*24*time.Hour, 100),
		pooled("w2", SampleWorked, "lim", "1.26.0", 7*24*time.Hour, 100),
		pooled("w3", SampleWorked, "ali", "1.26.0", 8*24*time.Hour, 100),
	}
	got := Sent(nil, pool, "1.25.2")
	assert.Equal(t, "f4", got[0].ID, "the page of the version it is asked for comes first")
	assert.Equal(t, []string{"f4", "w1", "w2", "f1", "r1", "f2", "f3", "w3"}, ids(got), "other people's pages first; not one of another week's change")
	primary := pool[1]
	assert.Equal(t, "f2", Sent(&primary, pool, "1.26.0")[0].ID, "an owner's: the page they looked at")
	assert.Empty(t, Sent(nil, pool[6:], "1.26.0"), "pages it worked on alone show nothing to fix")

	big := []poolSample{}
	for i := range 12 {
		big = append(big, pooled(fmt.Sprint("b", i), SampleFailed, fmt.Sprint(i), "1.26.0", time.Hour, 1500))
	}
	nodes := 0
	for _, p := range Sent(nil, big, "1.26.0") {
		nodes += len(p.Nodes)
	}
	assert.LessOrEqual(t, nodes, mostNodesSent)
	require.LessOrEqual(t, len(Sent(nil, big, "1.26.0")), mostFailedSent)
}

func TestWhoReportedAPageIsKeptAsANumberOnly(t *testing.T) {
	got := sentPages([]poolSample{pooled("a", SampleFailed, "usr_dana", "1.26.0", 0, 1), pooled("b", SampleFailed, "usr_lim", "1.26.0", 0, 1),
		pooled("c", SampleWorked, "usr_dana", "1.26.0", 0, 1)})
	assert.Equal(t, []int{1, 2, 1}, []int{got[0].By, got[1].By, got[2].By})
	assert.Equal(t, "2026-12-22", got[0].Day)
}
