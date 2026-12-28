package dictations

import (
	"context"
	"fmt"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/dictations/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/alerts"
)

const (
	// lateFrom is how many recordings an hour it takes to judge by its usual one (the middle).
	lateFrom = 5
	// lateSeconds: the usual words came later than this. They come within 1 to
	// 5 seconds, also with twenty calls at once; later means that Whisper reads
	// where the fast readers should.
	lateSeconds = 15
	// slowFrom is how many it takes to judge by its slowest (5 in 100).
	slowFrom = 10
	// slowSeconds: the slowest words of the hour came later than this.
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
		Behind: row.Waiting > 0 || (row.Pieces >= lateFrom && row.WordsAfter > lateSeconds) || (row.Pieces >= slowFrom && row.Slowest > slowSeconds),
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
	text := "Recorded calls are read too slowly: "
	usual, _ := s.WordsAfterSeconds.Get()
	slowest, _ := s.SlowestSeconds.Get()
	switch {
	case s.Waiting > 0:
		text += fmt.Sprintf("%d recording(s) of speech have waited over 90 seconds for their words. ", s.Waiting)
	case usual > lateSeconds:
		text += fmt.Sprintf("in the last hour words usually came %.0f seconds after the speech was sent, not within a few. ", usual)
	default:
		text += fmt.Sprintf("the slowest words of the last hour came %.0f seconds after the speech was sent. ", slowest)
	}
	return []alerts.Problem{{Key: "speech-behind", Text: text + "Whoever records a call waits for its words after it ends. See Settings > System (Speech reading)."}}
}
