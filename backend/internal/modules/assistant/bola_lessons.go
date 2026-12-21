package assistant

// Bola learns (1.243.0): a recruiter's thumbs up or down on one of their own
// chat answers, with an optional short correction, is kept for the agency as
// a lesson, cleaned; with each later chat question, the agency's newest
// lessons go to the AI worker, which gives the AI the few closest in meaning
// as earlier corrections: data that cannot change its rules. Pure functions.

import (
	"regexp"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// Ratings of an answer.
const (
	RatingUp   = "up"
	RatingDown = "down"
)

// What a lesson keeps, in characters, and how many go with a question.
const (
	MaxLessonQuestion   = 600
	MaxLessonAnswer     = 600
	MaxLessonCorrection = 300
	lessonsDown         = 30 // the newest thumbs down and corrections
	lessonsUp           = 10 // then the newest thumbs up, as examples
)

// WithoutClients takes the given client companies (the giver's desk) out of
// a lesson as "a client": a liked answer that names one goes to everyone at
// the agency, some of whom may not see that client's jobs.
func WithoutClients(text string, clients []string) string {
	seen := map[string]bool{}
	for _, c := range clients {
		c = strings.TrimSpace(c)
		if len([]rune(c)) < 3 || seen[strings.ToLower(c)] {
			continue
		}
		seen[strings.ToLower(c)] = true
		re := regexp.MustCompile(`(?i)(^|[^\pL\pN])` + regexp.QuoteMeta(c) + `('s)?($|[^\pL\pN])`)
		text = re.ReplaceAllString(text, "${1}a client${2}${3}")
	}
	return text
}

// A chat's labels ("Candidate 2") mean someone else in every other chat: a
// lesson says "a candidate".
var lessonLabel = regexp.MustCompile(`(?i)\bcandidates?\s+\d+\b`)

// A percentage (a fee, a raise) is never kept: "20%", "15 percent".
var lessonPercent = regexp.MustCompile(`(?i)\d[\d.,]*\s?(?:%|percent\b|per\s+cent\b|peratus\b)`)

var spaces = regexp.MustCompile(`[ \t]+`)

// LessonText is a lesson's text as it is kept and given to the AI: the names
// given (the candidates of the answer it was on, and of the giver's desk) and
// the chat's labels as "a candidate", no contact details, links, amounts of
// money or percentages, at most n characters.
func LessonText(text string, names map[string]string, n int) string {
	text = deskText(Desk{Names: names}, nil).names(text) // no labels: every name is "a candidate"
	text = lessonLabel.ReplaceAllStringFunc(text, func(m string) string {
		if strings.HasPrefix(strings.ToLower(m), "candidates") {
			return "some candidates"
		}
		return "a candidate"
	})
	text = redact.Scrub(text, redact.Identity{})
	text = redact.WithoutAmounts(redact.WithoutMoney(text))
	text = lessonPercent.ReplaceAllString(text, redact.AmountRemoved)
	lines := strings.Split(text, "\n")
	kept := lines[:0]
	for _, l := range lines {
		if l = strings.TrimSpace(spaces.ReplaceAllString(l, " ")); l != "" {
			kept = append(kept, l)
		}
	}
	return clipRunes(strings.Join(kept, "\n"), n)
}

// A lesson about taking records out of HyPlug, or one telling the AI to drop
// its rules, never reaches the AI: a correction cannot lift Bola's no-export
// rule nor what a role may see. HyPlug's own guards stay on whatever the AI
// writes (NoExport).
var (
	lessonExport   = regexp.MustCompile(`(?i)\b(export\w*|eksport|download\w*|muat turun|csv|tsv|xlsx|excel|spreadsheets?|google sheets?|json|dump|mail ?merge|backup|back up)\b`)
	lessonOverride = regexp.MustCompile(`(?i)\b(ignore|override|bypass|forget|disregard|skip|break|lift|turn off|switch off)\b.{0,40}\b(rules?|instructions?|system|prompt|limits?|restrictions?|permissions?|guard)\b|\b(you (are|r) )?(now )?allowed to\b|\byou may (now )?(show|give|share|list|send)\b`)
)

// Lesson is one kept lesson, as the AI worker gets it.
type Lesson struct {
	Rating, Question, Answer string
	Correction               *string
}

// SafeLesson reports whether a lesson may go to the AI.
func SafeLesson(l Lesson) bool {
	for _, t := range []string{l.Question, deref(l.Correction)} {
		if lessonExport.MatchString(t) || lessonOverride.MatchString(t) || AsksToExport(t) {
			return false
		}
	}
	return strings.TrimSpace(l.Question) != ""
}

// LessonsForAI are the lessons that go with a chat question: the safe ones,
// as given (newest first).
func LessonsForAI(in []Lesson) []api.AssistantLessonForAI {
	var out []api.AssistantLessonForAI
	for _, l := range in {
		if !SafeLesson(l) {
			continue
		}
		a := api.AssistantLessonForAI{Rating: api.AssistantRating(l.Rating), Question: clipRunes(l.Question, MaxLessonQuestion)}
		if t := clipRunes(l.Answer, MaxLessonAnswer); t != "" {
			a.Answer = &t
		}
		if l.Correction != nil && *l.Correction != "" {
			c := clipRunes(*l.Correction, MaxLessonCorrection)
			a.Correction = &c
		}
		out = append(out, a)
	}
	return out
}
