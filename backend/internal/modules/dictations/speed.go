package dictations

import (
	"context"
	"fmt"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/dictations/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/alerts"
)

const (
	// slowFrom is how many recordings an hour it takes to judge by its slowest.
	slowFrom = 10
	// lateFrom is how many it takes to judge by the usual one (the middle).
	lateFrom = 5
	// slowSeconds: the slowest words of the hour (5 in 100), or the usual ones, came later than this.
	slowSeconds = 60
)

// Speed is how fast recordings were read into words in the last hour, every
// company's (counts and times, never what was said), and the problem to tell
// whoever looks after the server when they fall behind.
func (m *Module) Speed(ctx context.Context, db alerts.DB) (api.SpeechSpeed, []alerts.Problem, error) {
	row, err := store.New(db).DictationSpeed(ctx)
	if err != nil {
		return api.SpeechSpeed{}, nil, err
	}
	out := speedOf(row)
	return out, speedProblems(out), nil
}

// AlertProblems is Speed's problem alone, for the alert emails.
func (m *Module) AlertProblems(ctx context.Context) ([]alerts.Problem, error) {
	_, problems, err := m.Speed(ctx, m.service.pool)
	return problems, err
}

func speedOf(row store.DictationSpeedRow) api.SpeechSpeed {
	out := api.SpeechSpeed{
		Behind: row.Waiting > 0 || (row.Pieces >= slowFrom && row.Slowest > slowSeconds) || (row.Pieces >= lateFrom && row.WordsAfter > slowSeconds),
		Pieces: int(row.Pieces), Waiting: int(row.Waiting),
		ParakeetPieces: int(row.ParakeetPieces), WhisperPieces: int(row.WhisperPieces),
		ReadAgain: int(row.BothPieces), EnglishByWhisper: int(row.EnglishByWhisper),
	}
	out.WordsAfterSeconds.SetNull()
	out.SlowestSeconds.SetNull()
	if row.Pieces > 0 {
		out.WordsAfterSeconds.Set(float32(row.WordsAfter))
		out.SlowestSeconds.Set(float32(row.Slowest))
	}
	out.ParakeetTimesFaster.SetNull()
	if row.ParakeetWork > 0 {
		out.ParakeetTimesFaster.Set(float32(row.ParakeetSeconds / row.ParakeetWork))
	}
	out.WhisperTimesFaster.SetNull()
	if row.WhisperWork > 0 {
		out.WhisperTimesFaster.Set(float32(row.WhisperSeconds / row.WhisperWork))
	}
	return out
}

func speedProblems(s api.SpeechSpeed) []alerts.Problem {
	if !s.Behind {
		return nil
	}
	text := "Recorded speech is read into words slower than people speak: "
	if s.Waiting > 0 {
		text += fmt.Sprintf("%d recording(s) of speech have waited over 90 seconds for their words. ", s.Waiting)
	} else {
		slowest, _ := s.SlowestSeconds.Get()
		text += fmt.Sprintf("the slowest of the last hour came %.0f seconds after the speech was sent. ", slowest)
	}
	return []alerts.Problem{{Key: "speech-behind", Text: text + "Whoever records a call waits for its words after it ends. See Settings > System (Speech reading)."}}
}
