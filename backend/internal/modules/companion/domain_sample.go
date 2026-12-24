package companion

// A failed page's private sample (1.207.0): what the companion's
// pagesample.js sends, checked again here before it is kept, so a companion
// that sent a word of what a person wrote (a name, a title, a message), a
// link to someone or any other attribute never gets it stored. Only
// LinkedIn's own words (samplewords.json, equal to pagesample.js's), the
// values HyPlug asked the read for ({{company}}, {{country}}, {{keywords}}),
// shapes ("Aa·3"), years and small numbers pass.

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strings"
	"unicode"
)

//go:embed samplewords.json
var sampleWordsFile []byte

// SampleNode is one element of a page sample, in page order.
type SampleNode struct {
	Tag   string            `json:"tag"`
	Depth int               `json:"depth"`
	Attrs map[string]string `json:"attrs,omitempty"`
	Text  string            `json:"text,omitempty"`
}

// Sample is a failed page's private sample: its elements, the page locations
// the read looked for, and whether the page had more.
//
// Kind (1.264.0): failed, rescued (read by the companion's own fallback) or
// worked; Found: the elements each place found, by their number.
type Sample struct {
	Read  string
	Nodes []SampleNode
	Keys  []string
	Cut   bool
	Kind  string
	Found map[string][]int
}

// The kinds of a page sample.
const (
	SampleFailed  = "failed"
	SampleRescued = "rescued"
	SampleWorked  = "worked"
)

// The most a sample holds (pagesample.js MAX, with room for JSON escapes).
const (
	maxSampleNodes = 1500
	maxSampleBytes = 160 * 1024
	maxSampleDepth = 60
	maxSampleText  = 300
	maxSampleAttrs = 40
	maxSampleKeys  = 60
	maxSampleFound = 40 // elements kept of what a place found
)

var sampleWords = func() struct{ words, words2, months, nameLike map[string]bool } {
	var f struct {
		Words    []string `json:"words"`
		Words2   []string `json:"words2"` // the About page's labels (companion 1.26.0)
		Months   []string `json:"months"`
		NameLike []string `json:"nameLike"`
	}
	if err := json.Unmarshal(sampleWordsFile, &f); err != nil {
		panic(fmt.Errorf("samplewords.json: %w", err))
	}
	set := func(list []string) map[string]bool {
		out := make(map[string]bool, len(list))
		for _, w := range list {
			out[w] = true
		}
		return out
	}
	return struct{ words, words2, months, nameLike map[string]bool }{set(f.Words), set(f.Words2), set(f.Months), set(f.NameLike)}
}()

var (
	sampleTag    = regexp.MustCompile(`^[a-z][a-z0-9-]{0,30}$`)
	sampleAttr   = regexp.MustCompile(`^[a-z][a-z0-9-]{0,40}$`)
	sampleClass  = regexp.MustCompile(`^[A-Za-z_-][A-Za-z0-9_-]{0,63}$`)
	sampleID     = regexp.MustCompile(`^[A-Za-z_-][A-Za-z0-9_:.-]{0,79}$`)
	sampleRole   = regexp.MustCompile(`^[a-z]{1,30}(?: [a-z]{1,30}){0,2}$`)
	sampleHref   = regexp.MustCompile(`^(?:(?:https://www\.linkedin\.com)?(?:/in/\*|/company/(?:\*|[a-z0-9-]{1,100}/)|/search/results/[a-z-]{1,30}/|/dms/\*|/[a-z-]{1,30}/\*|/\*|/)|external|#)$`)
	sampleKey    = regexp.MustCompile(`^[A-Za-z0-9_:.,()~/-]{1,200}$`)
	sampleName   = regexp.MustCompile(`^[A-Za-z_-][A-Za-z0-9_-]{0,40}$`)
	sampleState  = regexp.MustCompile(`^[a-z0-9-]{0,30}$`)
	sampleShape  = regexp.MustCompile(`^[Aa0L#]{1,4}·\d{1,3}$`)
	sampleAsked  = regexp.MustCompile(`^\{\{(?:company|country|keywords)\}\}$`)
	sampleYear   = regexp.MustCompile(`^(?:19[5-9]\d|20[0-4]\d)$`)
	sampleSmall  = regexp.MustCompile(`^\d{1,2}$`)
	longNumber   = regexp.MustCompile(`\d{4,}`)
	codedPart    = regexp.MustCompile(`[A-Za-z0-9]{6,}`)
	memberID     = regexp.MustCompile(`ACoA[A-Za-z0-9_-]{4,}`)
	hasDigit     = regexp.MustCompile(`\d`)
	hasLetter    = regexp.MustCompile(`[A-Za-z]`)
	tabIndex     = regexp.MustCompile(`^-?\d{1,2}$`)
	sampleLabels = map[string]bool{"aria-label": true, "aria-description": true, "aria-roledescription": true, "aria-placeholder": true,
		"aria-valuetext": true, "placeholder": true, "title": true, "alt": true}
	sampleIDRefs = map[string]bool{"aria-controls": true, "aria-labelledby": true, "aria-describedby": true, "aria-owns": true,
		"aria-activedescendant": true, "aria-details": true, "aria-errormessage": true, "aria-flowto": true}
	samplePresence = map[string]bool{"popover": true, "download": true, "disabled": true, "hidden": true, "readonly": true,
		"required": true, "multiple": true}
)

// CheckSample reports whether a page sample holds only what pagesample.js
// keeps. Its errors name the element and attribute, never a value.
func CheckSample(nodes []SampleNode) error {
	if len(nodes) == 0 || len(nodes) > maxSampleNodes {
		return fmt.Errorf("a sample has 1 to %d elements", maxSampleNodes)
	}
	if data, err := json.Marshal(nodes); err != nil || len(data) > maxSampleBytes {
		return errors.New("the sample is too big")
	}
	prev := -1
	for i, n := range nodes {
		if !sampleTag.MatchString(n.Tag) || n.Depth < 0 || n.Depth > maxSampleDepth || n.Depth > prev+1 {
			return fmt.Errorf("element %d: not a tag and depth a sample has", i)
		}
		prev = n.Depth
		if len(n.Attrs) > maxSampleAttrs {
			return fmt.Errorf("element %d: too many attributes", i)
		}
		for name, value := range n.Attrs {
			if !sampleAttrOK(n.Tag, name, value) {
				return fmt.Errorf("element %d: its %s is not as a sample keeps it", i, safeAttrName(name))
			}
		}
		if n.Text != "" && !ScrubbedText(n.Text) {
			return fmt.Errorf("element %d: its text has words a sample does not keep", i)
		}
	}
	return nil
}

// safeAttrName is an attribute's name for an error: as it is when it looks
// like one, else "an attribute".
func safeAttrName(name string) string {
	if sampleAttr.MatchString(name) {
		return name
	}
	return "an attribute"
}

func sampleAttrOK(tag, name, value string) bool {
	if !sampleAttr.MatchString(name) || len(value) > maxSampleText {
		return false
	}
	switch {
	case name == "class":
		parts := strings.Fields(value)
		if len(parts) == 0 || len(parts) > 16 {
			return false
		}
		for _, c := range parts {
			if !sampleClass.MatchString(c) || longNumber.MatchString(c) {
				return false
			}
		}
		return true
	case name == "id" || name == "for":
		return plainSampleID(value)
	case name == "role":
		return sampleRole.MatchString(value)
	case name == "href":
		return sampleHref.MatchString(value)
	case name == "src":
		return tag == "iframe" && sampleHref.MatchString(strings.TrimSuffix(value, "#captcha"))
	case sampleLabels[name]:
		return value == "" || ScrubbedText(value)
	case sampleIDRefs[name]:
		parts := strings.Fields(value)
		for _, id := range parts {
			if !plainSampleID(id) {
				return false
			}
		}
		return len(parts) >= 1 && len(parts) <= 4
	case strings.HasPrefix(name, "aria-"):
		return sampleState.MatchString(value) || ScrubbedText(value)
	case name == "componentkey" || name == "data-testid" || name == "data-view-name" || name == "data-urn" ||
		strings.HasPrefix(name, "data-test") || strings.HasPrefix(name, "data-live-test"):
		return value == "" || maskedKey(value) || ScrubbedText(value)
	case name == "type" || name == "itemprop" || name == "name":
		return sampleName.MatchString(value)
	case name == "tabindex":
		return tabIndex.MatchString(value)
	case samplePresence[name]:
		return value == ""
	}
	return false
}

// plainSampleID reports whether an id is a plain name: no long number and
// nothing coded, such as the "SearchResultsACoAA…" LinkedIn names a result
// after the member it shows (1.23.3), any of which could stand for someone.
func plainSampleID(v string) bool {
	return sampleID.MatchString(v) && !longNumber.MatchString(v) && !memberID.MatchString(v) && !hasCodedPart(v)
}

// hasCodedPart reports whether a value holds a part of 6 or more letters and
// digits mixing both, as a coded id does.
func hasCodedPart(v string) bool {
	for _, part := range codedPart.FindAllString(v, -1) {
		if hasDigit.MatchString(part) && hasLetter.MatchString(part) {
			return true
		}
	}
	return false
}

// DropCodedIDs takes out of a sample the ids that are not plain names (an id,
// a for, and those an aria attribute points to), as pagesample.js leaves them
// out since 1.23.3, so a sample from an older companion is kept without them.
func DropCodedIDs(nodes []SampleNode) {
	for i := range nodes {
		for name, value := range nodes[i].Attrs {
			switch {
			case name == "id" || name == "for":
				if !plainSampleID(value) {
					delete(nodes[i].Attrs, name)
				}
			case sampleIDRefs[name]:
				var kept []string
				for _, id := range strings.Fields(value) {
					if plainSampleID(id) {
						kept = append(kept, id)
					}
				}
				if len(kept) == 0 {
					delete(nodes[i].Attrs, name)
				} else {
					nodes[i].Attrs[name] = strings.Join(kept, " ")
				}
			}
		}
	}
}

// companySlug is a company's own page name in a link ("/company/contoh/").
var companySlug = regexp.MustCompile(`^((?:https://www\.linkedin\.com)?/company/)[a-z0-9-]{1,100}/$`)

// MaskCompanySlugs masks the companies' own page names in a sample's links,
// as pagesample.js does since companion 1.26.0: a sample from an older one is
// kept without them (such a name is a client's).
func MaskCompanySlugs(nodes []SampleNode) {
	for i := range nodes {
		if m := companySlug.FindStringSubmatch(nodes[i].Attrs["href"]); m != nil {
			nodes[i].Attrs["href"] = m[1] + "*"
		}
	}
}

// FoundIn keeps of what a sample says its places found only the known places
// and elements the sample has, each once.
func FoundIn(found map[string][]int, nodes int, known func(string) bool) map[string][]int {
	out := map[string][]int{}
	for _, key := range slices.Sorted(maps.Keys(found)) {
		if !known(key) || len(out) >= maxSampleKeys {
			continue
		}
		var kept []int
		for _, i := range found[key] {
			if i >= 0 && i < nodes && !slices.Contains(kept, i) && len(kept) < maxSampleFound {
				kept = append(kept, i)
			}
		}
		if len(kept) > 0 {
			out[key] = kept
		}
	}
	return out
}

// maskedKey reports whether a key-like value is as pagesample.js masks it:
// long numbers as zeros, no part mixing letters and digits.
func maskedKey(v string) bool {
	if !sampleKey.MatchString(v) {
		return false
	}
	for _, n := range longNumber.FindAllString(v, -1) {
		if strings.Trim(n, "0") != "" {
			return false
		}
	}
	return !hasCodedPart(v)
}

// ScrubbedText reports whether a text holds only what a sample keeps:
// LinkedIn's words, the values asked for ({{company}}...), shapes, years,
// small numbers and punctuation.
func ScrubbedText(text string) bool {
	if len([]rune(text)) > maxSampleText {
		return false
	}
	for _, token := range strings.Fields(text) {
		if sampleAsked.MatchString(token) {
			continue
		}
		core := strings.TrimFunc(token, func(r rune) bool { return unicode.IsPunct(r) || unicode.IsSymbol(r) })
		if core == "" {
			if len([]rune(token)) > 3 {
				return false
			}
			continue
		}
		if !keptWord(core) {
			return false
		}
	}
	return true
}

// keptWord reports whether a word (its punctuation off) is one a sample
// keeps: a shape, one of LinkedIn's words, a year or a small number.
func keptWord(core string) bool {
	lower := strings.ToLower(core)
	return sampleShape.MatchString(core) || sampleWords.words[lower] || sampleWords.words2[lower] || sampleWords.months[lower] || sampleWords.nameLike[lower] ||
		sampleYear.MatchString(core) || sampleSmall.MatchString(core)
}
