package country

import (
	"regexp"
	"slices"
	"strings"
)

// Reading a place out of a text: its names (places.go), and the state it ends in.

var (
	pieces    = regexp.MustCompile(`[;/|\n•]|\sor\s`) // several places
	partsOf   = regexp.MustCompile(`[,()]|\s[-–—]\s`) // one place's parts: "Olaya, Riyadh (Saudi Arabia)"
	workMode  = regexp.MustCompile(`(?i)^(?:remote|hybrid|on-?\s?site)$`)
	closing   = regexp.MustCompile(`^([A-Z]{2,3})(?:\s+(?:\d{4,5}(?:-\d{4})?|[A-Z]\d[A-Z]\s?\d[A-Z]\d))?$`) // "TX 75024", "ON M5V 2T6"
	hasNumber = regexp.MustCompile(`\d`)
)

// besides are words written beside a place's name that change nothing: "Kuwait City", "Makkah Region".
var besides = strings.Fields("city region province state governorate emirate greater metropolitan area")

// longest is how many words the longest name looked for has.
const longest = 6

// spot is a name found in a piece, in the parts first to last of it.
type spot struct {
	place
	first, last int
}

// sight is a piece of text, read: its parts, whether each is nothing but
// names (and a postcode or a word of besides), the names, and the country of
// the state it ends in.
type sight struct {
	parts []string
	whole []bool
	spots []spot
	state string
}

// look reads a piece of a place, or of a title.
func look(piece string, title bool) sight {
	var s sight
	var words []string
	var in []int
	for _, part := range partsOf.Split(piece, -1) {
		part = strings.TrimSpace(part)
		folded := foldedWords(part)
		if len(folded) == 0 || workMode.MatchString(part) {
			continue
		}
		for _, w := range folded {
			words, in = append(words, w), append(in, len(s.parts))
		}
		s.parts, s.whole = append(s.parts, part), append(s.whole, true)
	}
	us := strings.Contains(piece, "US") || strings.Contains(piece, "U.S") // not "Join us"
	for i := 0; i < len(words); {
		var p place
		n := min(longest, len(words)-i)
		for ; n > 0; n-- {
			if found, ok := byPlace()[strings.Join(words[i:i+n], " ")]; ok && (us || n > 1 || words[i] != "us") {
				p = found
				break
			}
		}
		if p.country != "" || len(p.in) > 0 {
			s.spots = append(s.spots, spot{p, in[i], in[i+n-1]})
		} else if n > 0 || !slices.Contains(besides, words[i]) && !hasNumber.MatchString(words[i]) {
			s.whole[in[i]] = false
		}
		i += max(n, 1)
	}
	if s.state = s.stateAtEnd(title); s.state != "" {
		s.whole[len(s.whole)-1] = true
	}
	return s
}

// strictly is a piece with only the names that are the whole of their parts:
// "Holland Village" and "Kent Ridge" are not in Holland or Kent.
func (s sight) strictly() sight {
	s.spots = slices.DeleteFunc(slices.Clone(s.spots), func(x spot) bool { return slices.Contains(s.whole[x.first:x.last+1], false) })
	return s
}

// stateAtEnd is the country of the state or province a piece ends in, written in
// full ("Perth, Ontario") or short ("Dublin, OH", "Chennai, TN"): the one a
// city before it is in ("Perth, WA": Australia), else the United States or
// Canada ("Plano, TX"). "" when it ends in none. In a title, a short one
// counts only after a place: "Finance Manager, CA" is not in California.
func (s sight) stateAtEnd(title bool) string {
	last := len(s.parts) - 1
	if last < 1 {
		return ""
	}
	if code := byState()[fold(s.parts[last])]; code != "" {
		return code
	}
	m := closing.FindStringSubmatch(s.parts[last])
	if m == nil {
		return ""
	}
	before := slices.DeleteFunc(slices.Clone(s.spots), func(x spot) bool { return x.last == last })
	for _, x := range before {
		for _, c := range append([]string{x.country}, x.in...) {
			if c != "" && (c == m[1] || slices.Contains(stateCodes[c], m[1])) {
				return c
			}
		}
	}
	if title && !slices.ContainsFunc(before, func(x spot) bool { return x.country == "" }) {
		return ""
	}
	switch {
	case slices.Contains(stateCodes["US"], m[1]):
		return "US"
	case slices.Contains(stateCodes["CA"], m[1]) && names[m[1]] == "": // "Zoetermeer, NL" is in the Netherlands
		return "CA"
	}
	return ""
}

// countries are those a piece names, and those its other places are in. A
// place two countries have is in the one another place says ("Hyderabad,
// Telangana": India), else in either; a place that ends in a state is in its
// country only.
func (s sight) countries() (named, placed []string) {
	if s.state != "" {
		return nil, []string{s.state}
	}
	var either [][]string
	for _, x := range s.spots {
		switch {
		case x.country != "":
			named = append(named, x.country)
		case len(x.in) == 1:
			placed = append(placed, x.in[0])
		case len(x.in) > 1:
			either = append(either, x.in)
		}
	}
	sure := slices.Clone(placed)
	for _, in := range either {
		if !slices.ContainsFunc(in, func(c string) bool { return slices.Contains(sure, c) }) {
			placed = append(placed, in...)
		}
	}
	// Georgia is a state after a city that is not in the country, or beside the United States
	// ("Atlanta, Georgia", "Athens, Georgia", "Georgia, USA"), not in "Tbilisi, Georgia".
	if n := len(named); n > 0 && slices.Contains(named, "GE") {
		if slices.Contains(named, "US") || slices.Contains(placed, "US") {
			named = slices.DeleteFunc(named, func(c string) bool { return c == "GE" })
		} else if named[n-1] == "GE" && len(placed) > 0 && !slices.Contains(placed, "GE") {
			return nil, []string{"US"}
		}
	}
	return named, placed
}

// Mentions reports whether a text (a job's title) names a country, or one of
// its main cities and no other country: "Jeddah" is in Saudi Arabia, and
// "London, Canada" not in the United Kingdom. Names count as whole words
// ("Romania" is not Oman).
func Mentions(text, code string) bool { return mentions(text, code, true) }

func mentions(text, code string, title bool) bool {
	return slices.ContainsFunc(pieces.Split(text, -1), func(piece string) bool {
		named, placed := look(piece, title).countries()
		return slices.Contains(named, code) || len(named) == 0 && slices.Contains(placed, code)
	})
}

// In reports whether a place is in a country: it Mentions it, or ends with
// its code and names no place known here ("Al Kharj, SA"). One that ends in
// a state is in that state's country only ("Dublin, OH", "Irvine, CA").
func In(place, code string) bool {
	if mentions(place, code, false) {
		return true
	}
	return slices.ContainsFunc(pieces.Split(place, -1), func(piece string) bool {
		s := look(piece, false)
		named, placed := s.countries()
		last := len(s.parts) - 1
		return last >= 0 && s.parts[last] == code && len(named)+len(placed) == 0
	})
}

// Of is the country a place is in ("Riyadh, Saudi Arabia", "Jeddah"): the
// last it names, else the only one its cities are in; "" when it does not
// say, or says two ("Jordan, Kowloon"). A name counts only as the whole of a
// part of the place, not as a word of a street's, a building's or an area's.
func Of(place string) string {
	for _, piece := range pieces.Split(place, -1) {
		s := look(piece, false).strictly()
		named, placed := s.countries()
		if len(named) > 0 {
			code := named[len(named)-1]
			after := s.spots[slices.IndexFunc(s.spots, func(x spot) bool { return x.country != "" }):]
			if slices.ContainsFunc(after, func(x spot) bool { return len(x.in) > 0 && !slices.Contains(x.in, code) }) {
				return ""
			}
			return code
		}
		if placed = slices.Compact(placed); len(placed) > 0 {
			if len(placed) == 1 {
				return placed[0]
			}
			return ""
		}
	}
	return ""
}

// Says reports whether a place says what country it is in, or which it may
// be ("Riyadh", "London"): not "Remote", nor "Level 5, Contoh Tower".
func Says(place string) bool {
	return slices.ContainsFunc(pieces.Split(place, -1), func(piece string) bool {
		named, placed := look(piece, false).strictly().countries()
		return len(named)+len(placed) > 0
	})
}

// IsPlace reports whether a text is nothing but places' names ("Doha,
// Qatar", "Petaling Jaya, Selangor"), not words with a place among them
// ("China Tax", "Oil and Gas, Kuwait").
func IsPlace(text string) bool {
	return !slices.ContainsFunc(pieces.Split(text, -1), func(piece string) bool {
		s := look(piece, true)
		return len(s.spots) == 0 || slices.Contains(s.whole, false)
	})
}

// State is the country of the state or province a place ends in ("Vienna,
// VA": the United States), when all the places written do; "" else.
func State(place string) string {
	out := ""
	for _, piece := range pieces.Split(place, -1) {
		if strings.TrimSpace(piece) == "" {
			continue
		}
		if out = look(piece, false).state; out == "" {
			return ""
		}
	}
	return out
}
