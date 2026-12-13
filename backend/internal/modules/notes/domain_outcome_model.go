package notes

// The outcome model (1.195.0), as plain rules: learned from the calls saved
// with an outcome at every company on the server, it weighs a call note's
// meaning (the meaning model's 384 numbers, read by the AI worker) and
// suggests how the call ended. It only suggests, once it learned from
// enough calls and did better than always naming the most common outcome;
// a call is saved with an outcome only when its writer taps one.

import (
	"math"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// MinOutcomeExamples is the fewest calls with an outcome, across the
// server's companies, a model is learned from: below it, nothing is
// suggested.
const MinOutcomeExamples = 200

// MaxOutcomeExamples is the most calls one learning reads (the newest).
const MaxOutcomeExamples = 4000

// MinSuggestSure is how sure the model must be of an outcome to suggest it,
// and minLead how far ahead of the next most likely (a tie suggests nothing).
const (
	MinSuggestSure = 0.45
	minLead        = 0.15
)

// beatBy is how much better than always naming the most common outcome the
// model must do on the calls held out, for its suggestions to be shown.
const beatBy = 0.05

// Dimensions is the meaning model's numbers per text.
const Dimensions = 384

const (
	// maxMeaningText is the characters of a call's note the meaning model
	// reads, learning or suggesting alike (it reads about 200 words): a longer
	// note is read by its start and its end, where how a call ended is often
	// said ("… asked me to ring back on Friday").
	maxMeaningText = 1000
	minLearnWords  = 3
)

// OutcomeModel is the outcome model learned.
type OutcomeModel struct {
	Model    string      // the meaning model its calls were read with
	Labels   []string    // the outcomes it tells apart
	Weights  [][]float32 // per label, a weight for each of the meaning's numbers
	Bias     []float32
	Examples int // the calls with an outcome counted at the last gather
	Active   bool
}

// Usable reports whether the model suggests outcomes: learned from enough
// calls, beating the baseline (Active), and whole.
func (m OutcomeModel) Usable() bool {
	if !m.Active || m.Examples < MinOutcomeExamples || len(m.Labels) < 2 || len(m.Weights) != len(m.Labels) || len(m.Bias) != len(m.Labels) {
		return false
	}
	for _, w := range m.Weights {
		if len(w) != Dimensions {
			return false
		}
	}
	return true
}

// Suggest weighs a note's meaning (read by model): the outcome it points
// to and how sure it is, or "" when the meaning is of another model or it
// is not sure enough.
func (m OutcomeModel) Suggest(model string, meaning []float32) (string, float64) {
	if !m.Usable() || model != m.Model || len(meaning) != Dimensions {
		return "", 0
	}
	scores := make([]float64, len(m.Labels))
	top := math.Inf(-1)
	for i, w := range m.Weights {
		s := float64(m.Bias[i])
		for j, x := range meaning {
			s += float64(w[j]) * float64(x)
		}
		scores[i] = s
		top = max(top, s)
	}
	sum, best, next := 0.0, 0, -1
	for i, s := range scores {
		scores[i] = math.Exp(s - top)
		sum += scores[i]
		switch {
		case scores[i] > scores[best]:
			best, next = i, best
		case i != best && (next < 0 || scores[i] > scores[next]):
			next = i
		}
	}
	sure := scores[best] / sum
	if sure < MinSuggestSure || (next >= 0 && sure-scores[next]/sum < minLead) {
		return "", sure
	}
	return m.Labels[best], sure
}

// BeatsBaseline reports whether a model learned did enough better, on the
// calls held out, than always naming the most common outcome.
func BeatsBaseline(accuracy, baseline float64) bool { return accuracy >= baseline+beatBy }

// Flatten lays out a model's weights one label after the other (as kept).
func Flatten(weights [][]float32) []float32 {
	out := make([]float32, 0, len(weights)*Dimensions)
	for _, w := range weights {
		out = append(out, w...)
	}
	return out
}

// Unflatten is Flatten undone: n rows of Dimensions (nil when it does not divide).
func Unflatten(flat []float32, n int) [][]float32 {
	if n == 0 || len(flat) != n*Dimensions {
		return nil
	}
	out := make([][]float32, n)
	for i := range out {
		out[i] = flat[i*Dimensions : (i+1)*Dimensions]
	}
	return out
}

// outcomeWords are what a call's note says when only its outcome was tapped
// (the app writes the outcome's name when nothing else was).
var outcomeWords = map[string]string{
	"interested": "interested", "not_now": "not now", "not_interested": "not interested",
	"call_back": "call back", "no_answer": "no answer", "voicemail": "voicemail",
}

// MeaningText is a call's note as the meaning model reads it (to learn
// from, or to suggest from): without a "Call on … by …" header, salary,
// money and numbers taken out (redact), one line, a long one by its start
// and its end (maxMeaningText); "" when there is too little left to tell
// anything (a few words, or only the outcome's name).
func MeaningText(body string) string {
	text := heldLine.ReplaceAllString(strings.TrimSpace(body), "")
	text = redact.WithoutNumbers(redact.WithoutMoney(text))
	text = strings.Join(strings.Fields(text), " ")
	if runes := []rune(text); len(runes) > maxMeaningText {
		head := maxMeaningText * 2 / 5
		tail := maxMeaningText - head - 3
		text = strings.TrimSpace(string(runes[:head])) + " … " + strings.TrimSpace(string(runes[len(runes)-tail:]))
	}
	if len(strings.Fields(text)) < minLearnWords {
		return ""
	}
	for _, words := range outcomeWords {
		if strings.EqualFold(strings.Trim(text, " .!"), words) {
			return ""
		}
	}
	return text
}

// LearnText is a call's note as it is learned from (MeaningText).
func LearnText(body string) string { return MeaningText(body) }

// SuggestText is a call's note as a suggestion reads it: as learned from.
func SuggestText(body string) string { return MeaningText(body) }
