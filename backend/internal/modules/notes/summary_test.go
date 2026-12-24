package notes

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

type anAI struct{}

func (anAI) Access(context.Context, pgx.Tx) (*api.AiAccess, bool, error) { return nil, true, nil }

func (anAI) RecordAI(context.Context, pgx.Tx, string, string, string, string, *string, int64, int64) error {
	return nil
}

// Twenty calls saved in the same moment shared the processors, so all of them
// were answered with the last one (1.266.0: they take turns).
func TestCallsTakeTurnsToBeMadeIntoText(t *testing.T) {
	s, made := &Service{ai: anAI{}}, make(chan string, 1)
	for range cap(textsAtOnce) { // every processor is at another call's
		textsAtOnce <- struct{}{}
	}
	go func() { made <- s.callForSummary("Dana Lim wants to lead a team.") }()
	select {
	case <-made:
		t.Fatal("made beside the others instead of after one of them")
	case <-time.After(100 * time.Millisecond):
	}
	for range cap(textsAtOnce) {
		<-textsAtOnce
	}
	select {
	case got := <-made:
		assert.Equal(t, "Dana Lim wants to lead a team.", got)
	case <-time.After(10 * time.Second):
		t.Fatal("never made though the others were done")
	}
	assert.Empty(t, textsAtOnce, "its turn is given back")
}
