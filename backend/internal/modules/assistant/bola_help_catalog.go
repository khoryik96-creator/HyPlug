package assistant

// HyPlug's own copy of the Help (1.242.0): the browser sends only which Help
// topics and parts match a how-to question (their ids and part numbers);
// their words and what each part needs come from this copy, written by
// `task gen` from the web app's topics (web/src/help/helpCatalog.ts, whose
// test fails when the two differ). So a request cannot put its own text in
// the prompt, nor say a part needs less than it does.

import (
	_ "embed"
	"encoding/json"
	"regexp"
	"sync"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

//go:embed help_catalog.json
var helpCatalogJSON []byte

type catalogPart struct {
	Heading string           `json:"heading"`
	Needs   []api.Permission `json:"needs"`
	Points  []string         `json:"points"`
}

type catalogTopic struct {
	ID    string           `json:"id"`
	Title string           `json:"title"`
	Needs []api.Permission `json:"needs"`
	Parts []catalogPart    `json:"parts"`
}

// helpCatalog is the Help by topic id, read once. The file is built in, so a
// bad one is caught by the module's tests, never met on a server.
var helpCatalog = sync.OnceValue(func() map[string]catalogTopic {
	var topics []catalogTopic
	if err := json.Unmarshal(helpCatalogJSON, &topics); err != nil {
		panic("assistant: help_catalog.json: " + err.Error())
	}
	out := make(map[string]catalogTopic, len(topics))
	for _, t := range topics {
		out[t.ID] = t
	}
	return out
})

// howToFrom is the Help a question names (topic ids and part numbers), from
// HyPlug's own copy: unknown or repeated topics and parts are left out, and
// a topic with no part left goes too.
func howToFrom(b *[]api.AssistantHowToTopic) []HowToTopic {
	if b == nil {
		return nil
	}
	var out []HowToTopic
	seen := map[string]bool{}
	for _, t := range *b {
		topic, ok := helpCatalog()[t.Id]
		if !ok || seen[t.Id] || len(out) == maxHowToTopics {
			continue
		}
		seen[t.Id] = true
		got := HowToTopic{ID: topic.ID, Title: topic.Title, Needs: topic.Needs}
		used := map[int]bool{}
		for _, i := range t.Parts {
			if i < 0 || i >= len(topic.Parts) || used[i] || len(got.Parts) == maxHowToParts {
				continue
			}
			used[i] = true
			p := topic.Parts[i]
			got.Parts = append(got.Parts, HowToPart{Heading: p.Heading, Needs: p.Needs, Points: p.Points})
		}
		if len(got.Parts) > 0 {
			out = append(out, got)
		}
	}
	return out
}

// explainsHow: "how do I find candidates for…" asks how to do it in HyPlug,
// so it is explained, not run as a search, whatever the browser sent.
var explainsHow = regexp.MustCompile(`(?i)^\s*(?:(?:hey|hi|ok(?:ay)?)\s+bola\b[\s,!.:-]*|bola\s*[,:!-]\s*|please\s+)*(?:how\s+(?:do|can)\s+(?:i|we)|how\s+to|where\s+(?:do|can)\s+i)\b`)

// ExplainsHow reports whether a question asks how to do something in HyPlug
// (or where), not for records: Bola does not search for it.
func ExplainsHow(question string) bool { return explainsHow.MatchString(question) }
