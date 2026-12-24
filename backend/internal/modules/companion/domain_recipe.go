package companion

// Find recipes (1.264.0): a place on LinkedIn's page as a few steps from
// where to start, checked by exactly the companion's rules (findrecipe.js
// valid; testdata/recipecases.json holds both to the same answers, and the AI
// worker's companion_fix_recipe.py too). A recipe is data that can only find
// elements: no step clicks, types, scrolls, changes or fetches anything, and
// nothing in it is ever run as code.

import (
	"bytes"
	"encoding/json"
	"math"
	"regexp"
	"slices"
	"strings"
	"unicode/utf16"
)

// Recipe is a find recipe as JSON: {"v", "from", "steps", "value"?}.
type Recipe map[string]any

// The companion's own limits (findrecipe.js MAX).
const (
	maxRecipes     = 4
	maxRecipeSteps = 8
	maxRecipeValue = 6
	maxRecipeBytes = 2048
	maxPhrases     = 8
	// recipeSkip is a newer recipe an older companion leaves out, only it.
	recipeSkip = "skip"
)

var (
	recipeOps = []string{"find", "up", "part", "next", "prev", "is", "not", "inside", "outside", "has", "keep", "text", "textStarts", "label",
		"named", "links", "outer", "nth"}
	selectorOps  = []string{"find", "up", "next", "prev", "is", "not", "inside", "outside", "has"}
	recipeKeys   = []string{"v", "from", "steps", "value"}
	recipeFrom   = []string{"document", "main", "scope"}
	recipeLinks  = []string{"in", "company", "jobs"}
	recipePhrase = regexp.MustCompile(`^[a-z0-9+'-]+(?: [a-z0-9+'-]+){0,3}$`)
	hiddenAttr   = regexp.MustCompile(`(?i)\[\s*hidden`)
	badEdges     = regexp.MustCompile(`^\s*[,>+~]|[,>+~]\s*$`)
)

// healSelector reports whether a fix may hold the selector: the page
// locations' own rules, never about hidden (a page sample marks what is not
// drawn so), and one that can be read as CSS (its brackets and quotes
// closed; the AI worker, and the companion in a page, read it whole).
func healSelector(s string) bool {
	return checkSelector(s) == nil && !hiddenAttr.MatchString(s) && !badEdges.MatchString(s) && closed(s)
}

// closed reports whether every bracket and quote of a selector is closed.
func closed(s string) bool {
	var open []rune
	quote := rune(0)
	for _, r := range s {
		switch {
		case quote != 0:
			if r == quote {
				quote = 0
			}
		case r == '"' || r == '\'':
			quote = r
		case r == '[' || r == '(':
			open = append(open, r)
		case r == ']' || r == ')':
			want := map[rune]rune{']': '[', ')': '('}[r]
			if len(open) == 0 || open[len(open)-1] != want {
				return false
			}
			open = open[:len(open)-1]
		}
	}
	return quote == 0 && len(open) == 0
}

// whole is a JSON number that is a whole one.
func whole(v any) (int, bool) {
	n, ok := v.(float64)
	if !ok || n != math.Trunc(n) || math.Abs(n) > 1e9 {
		return 0, false
	}
	return int(n), true
}

func between(v any, lo, hi int) bool {
	n, ok := whole(v)
	return ok && n >= lo && n <= hi
}

// stepProblem is why a step breaks the rules, or "".
func stepProblem(v any) string {
	step, ok := v.(map[string]any)
	if !ok {
		return "a step is not an object"
	}
	var ops []string
	for k := range step {
		if slices.Contains(recipeOps, k) {
			ops = append(ops, k)
		}
	}
	if len(ops) == 0 {
		return "a step has no known operation"
	}
	if len(ops) > 1 {
		return "a step has two operations"
	}
	op, value := ops[0], step[ops[0]]
	for k := range step {
		if k != op && (op != "up" || k != "max") {
			return "a step has an extra key"
		}
	}
	if slices.Contains(selectorOps, op) {
		if s, ok := value.(string); !ok || !healSelector(s) {
			return op + ": not a selector the companion takes"
		}
		if most, ok := step["max"]; ok && !between(most, 1, 12) {
			return "up: max is not 1 to 12"
		}
		return ""
	}
	return otherStep(op, value)
}

// otherStep is stepProblem for a step without a selector.
func otherStep(op string, value any) string {
	word, _ := value.(string)
	switch op {
	case "part":
		if !between(value, 1, 4) {
			return "part is not 1 to 4"
		}
	case "nth":
		if !between(value, -1, 9) {
			return "nth is not -1 to 9"
		}
	case "keep":
		if word != "visible" {
			return `keep is not "visible"`
		}
	case "named", "outer":
		if value != true {
			return op + " is not true"
		}
	case "links":
		if !slices.Contains(recipeLinks, word) {
			return "links is not in, company or jobs"
		}
	default: // text, textStarts, label: LinkedIn's own words only, never someone's
		list, ok := value.([]any)
		if !ok || len(list) == 0 || len(list) > maxPhrases {
			return op + ": not 1 to 8 phrases"
		}
		for _, p := range list {
			if s, ok := p.(string); !ok || !linkedInPhrase(s) {
				return op + ": a phrase not of LinkedIn's words"
			}
		}
	}
	return ""
}

// linkedInPhrase reports whether a phrase is one to four of LinkedIn's words.
func linkedInPhrase(s string) bool {
	if !recipePhrase.MatchString(s) {
		return false
	}
	for _, w := range strings.Fields(s) {
		if !sampleWords.words[w] && !sampleWords.words2[w] {
			return false
		}
	}
	return true
}

// CheckRecipe reports why a recipe breaks the rules, "" when it follows them
// or "skip" for a newer one this version cannot read. pairs: it is for a
// place of labels and values.
func CheckRecipe(v any, pairs bool) string {
	recipe, ok := v.(map[string]any)
	if !ok {
		return "a recipe is not an object"
	}
	if n, ok := whole(recipe["v"]); ok && n > 1 {
		return recipeSkip
	} else if !ok || n != 1 {
		return "v is not 1"
	}
	if jsonBytes(recipe) > maxRecipeBytes {
		return "over 2 KB"
	}
	for k := range recipe {
		if !slices.Contains(recipeKeys, k) {
			return "an extra key"
		}
	}
	if from, ok := recipe["from"].(string); !ok || !slices.Contains(recipeFrom, from) {
		return "from is not document, main or scope"
	}
	if why := stepsProblem(recipe["steps"], maxRecipeSteps, "steps"); why != "" {
		return why
	}
	value, has := recipe["value"]
	switch {
	case pairs && !has:
		return "a pairs place needs a value"
	case !pairs && has:
		return "only a pairs place has a value"
	case pairs:
		return stepsProblem(value, maxRecipeValue, "value")
	}
	return ""
}

func stepsProblem(v any, most int, what string) string {
	list, ok := v.([]any)
	if !ok || len(list) == 0 || len(list) > most {
		return what + ": not 1 to " + map[int]string{maxRecipeSteps: "8", maxRecipeValue: "6"}[most] + " steps"
	}
	for _, step := range list {
		if why := stepProblem(step); why != "" {
			return why
		}
	}
	return ""
}

// jsonBytes is the size of a value as JSON (as the companion measures it).
func jsonBytes(v any) int {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if enc.Encode(v) != nil {
		return maxRecipeBytes + 1
	}
	return b.Len() - 1 // the line break Encode adds
}

// units is a text's length as the companion counts it (UTF-16 units).
func units(s string) int { return len(utf16.Encode([]rune(s))) }
