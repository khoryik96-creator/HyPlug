package emails

// How a search of the mail is read, what is asked of Outlook for it, and how
// well an email answers it: pure rules (outlook_search.go asks Outlook,
// outlook_mail.go lists). Outlook finds every email with the words typed
// anywhere in it, newest first, so what someone looks for (those words
// together, in the subject) can stand under a hundred newer emails that
// merely have them somewhere. HyPlug asks for it several ways and lists the
// best answers first.
//
// What is typed is read as words, its signs left out: a subject copied whole
// ("RE: Head of Finance + AI (5+2)") finds its emails. To Microsoft a plus, a
// minus and AND, OR and NOT in capitals are orders; here they are not.

import (
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

const (
	// mailSearchLength is the longest search read, in letters (the contract's).
	mailSearchLength = 254
	// mailSearchWords is how many words Outlook is asked to find in a subject
	// or in names: a longer text is asked for as it is (the phrase).
	mailSearchWords = 8
	// mailSearchNames is the most words that may be someone's name.
	mailSearchNames = 6
	// mailSearchBegins is how much of a word must be typed for it to be found
	// by its beginning ("strat"): "it" is not the beginning of "items".
	mailSearchBegins = 3
)

// mailFit is how well an email answers a search, best first; 0 is not known.
type mailFit int

const (
	fitExact mailFit = iota + 1 // the words together, in order, in the subject, a name or an address
	fitWords                    // every word in the subject, the names or the addresses
	fitText                     // the words together in the email's text or its attachments, as Outlook found them
	fitApart                    // the words somewhere in it
)

// better is the better of two; 0 (not known) is never better.
func (f mailFit) better(other mailFit) mailFit {
	if f == 0 || (other != 0 && other < f) {
		return other
	}
	return f
}

// match is the group an email stands in, in a search's list; nil when it is
// not ranked.
func (f mailFit) match() *api.OutlookMessageMatch {
	var group api.OutlookMessageMatch
	switch f {
	case fitExact, fitWords:
		group = api.OutlookMessageMatchBest
	case fitText:
		group = api.OutlookMessageMatchText
	case fitApart:
		group = api.OutlookMessageMatchApart
	default:
		return nil
	}
	return &group
}

// mailSearch is a search as typed into the mail's search box.
type mailSearch struct {
	typed string
	// parts are its words in order. None when it is only signs.
	parts []mailPart
	// asTyped: it uses Outlook's own search words (from:nadia), or is only
	// signs. Outlook is asked for it as typed, and it is listed newest first.
	asTyped bool
	// quoted: some of it is in double quotes, so those words belong together.
	quoted bool
}

// mailPart is a word of a search, or several that belong together: typed in
// double quotes, an address, a website.
type mailPart struct {
	pieces []string // as Outlook is asked for them, in lower case
	words  []string // as they are compared (mailWords)
	quoted bool
}

var (
	// replyMarks begin the subject of an answer: the search is for the email
	// and every answer to it.
	replyMarks = regexp.MustCompile(`(?i)^\s*(?:(?:re|fw|fwd)\s*:\s*|subject:\s+)+`)
	// outlookWords are Outlook's own search words, typed as Outlook takes them
	// (with no space after the sign).
	outlookWords = regexp.MustCompile(`(?i)(?:^|[\s(-])(?:from|to|cc|bcc|subject|body|participants|recipients|attachment|hasattachments?|received|sent|kind|importance|size)(?::|[<>]=?|=)[^\s:<>=]`)
	// joinedText is an address, a website or a file's name, whole or part of
	// one: its words belong together, and Outlook is asked for it as it is.
	joinedText = regexp.MustCompile(`^[\p{L}\p{N}'’_-]*(?:[@._][\p{L}\p{N}'’_-]+)*[@._]?[\p{L}\p{N}'’_-]*$`)
	// smallWords are in most emails, and no part of a name.
	smallWords = map[string]bool{"a": true, "an": true, "and": true, "at": true, "by": true, "for": true, "from": true,
		"in": true, "of": true, "on": true, "or": true, "the": true, "to": true, "with": true}
)

// readMailSearch reads what someone typed.
func readMailSearch(typed string) mailSearch {
	s := mailSearch{typed: strings.TrimSpace(strings.Map(func(r rune) rune {
		if r == '\\' || unicode.IsControl(r) {
			return ' ' // a backslash would escape the quotes Outlook is asked in
		}
		return r
	}, clip(strings.TrimSpace(typed), mailSearchLength)))}
	if outlookWords.MatchString(s.typed) {
		s.asTyped = true
		return s
	}
	if rest := strings.TrimSpace(replyMarks.ReplaceAllString(s.typed, "")); rest != "" {
		s.typed = rest
	}
	text := strings.NewReplacer("“", `"`, "”", `"`, "„", `"`).Replace(s.typed)
	between := strings.Split(text, `"`)
	for i, piece := range between {
		if i%2 == 1 && i < len(between)-1 { // between two quotes; one alone is only a sign
			if words := mailWords(piece); len(words) > 0 {
				s.quoted = true
				s.parts = append(s.parts, mailPart{pieces: typedWords(piece), words: words, quoted: true})
			}
			continue
		}
		for _, chunk := range strings.Fields(piece) {
			s.parts = append(s.parts, chunkParts(chunk)...)
		}
	}
	s.asTyped = len(s.parts) == 0
	return s
}

// chunkParts are the words of a piece typed without a space in it: an address
// or a website stays whole, "HR/Admin" is two words.
func chunkParts(chunk string) []mailPart {
	chunk = strings.TrimFunc(chunk, func(r rune) bool { return !isWordRune(r) })
	if strings.ContainsAny(chunk, "@._") && joinedText.MatchString(chunk) {
		if words := mailWords(chunk); len(words) > 1 {
			return []mailPart{{pieces: []string{strings.ToLower(chunk)}, words: words}}
		}
	}
	var out []mailPart
	for _, piece := range typedWords(chunk) {
		if words := mailWords(piece); len(words) > 0 {
			out = append(out, mailPart{pieces: []string{piece}, words: words})
		}
	}
	return out
}

func isWordRune(r rune) bool { return unicode.IsLetter(r) || unicode.IsNumber(r) }

// typedWords are a text's words as typed, in lower case (so no word is an
// order to Microsoft), an apostrophe inside one kept.
func typedWords(text string) []string {
	fields := strings.FieldsFunc(strings.ToLower(text), func(r rune) bool {
		return !isWordRune(r) && !unicode.Is(unicode.Mn, r) && r != '\'' && r != '’'
	})
	out := fields[:0]
	for _, word := range fields {
		if word = strings.Trim(word, "'’"); word != "" {
			out = append(out, word)
		}
	}
	return out
}

// mailWords are a text's words as they are compared: lower case, without
// accents, apostrophes or signs, one or many ("CV", "CVs") the same. Chinese
// and Japanese have no spaces: each character is a word.
func mailWords(text string) []string {
	var b strings.Builder
	for _, r := range norm.NFKD.String(text) {
		switch {
		case unicode.Is(unicode.Mn, r), r == '\'', r == '’':
		case unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana):
			b.WriteByte(' ')
			b.WriteRune(r)
			b.WriteByte(' ')
		case isWordRune(r):
			b.WriteRune(unicode.ToLower(r))
		default:
			b.WriteByte(' ')
		}
	}
	words := strings.Fields(b.String())
	for i, word := range words {
		words[i] = oneOfMany(word)
	}
	return words
}

// oneOfMany is a word without the s of its plural: managers, cvs; not
// business, status, analysis, this, was.
func oneOfMany(word string) string {
	one, plural := strings.CutSuffix(word, "s")
	switch {
	case !plural || len(one) < 2:
		return word
	case len(one) == 2:
		if strings.ContainsAny(one, "aeiou") {
			return word
		}
	case strings.HasSuffix(one, "s"), strings.HasSuffix(one, "u"), strings.HasSuffix(one, "i"):
		return word
	}
	return one
}

// words are all the words typed, as they are compared.
func (s mailSearch) words() []string {
	var out []string
	for _, part := range s.parts {
		out = append(out, part.words...)
	}
	return out
}

// fit is how well an email with this subject, sent by and to these names and
// addresses, answers the search: fitExact or fitWords, else 0 (its text may).
func (s mailSearch) fit(subject string, names, addresses []string) mailFit {
	if s.asTyped {
		return 0
	}
	fields := make([][]string, 0, 1+len(names)+len(addresses))
	for _, texts := range [][]string{{subject}, names, addresses} {
		for _, text := range texts {
			fields = append(fields, mailWords(text))
		}
	}
	all := s.words()
	for _, field := range fields {
		if together(field, all, false) {
			return fitExact
		}
	}
	for _, part := range s.parts {
		if !part.in(fields, addresses) {
			return 0
		}
	}
	return fitWords
}

// in is whether a part of a search is in one of the texts, or in an address
// (whose words are often written together: danalim@…).
func (p mailPart) in(fields [][]string, addresses []string) bool {
	if slices.ContainsFunc(fields, func(field []string) bool { return together(field, p.words, !p.quoted) }) {
		return true
	}
	if p.quoted || utf8.RuneCountInString(p.pieces[0]) < mailSearchBegins {
		return false
	}
	return slices.ContainsFunc(addresses, func(address string) bool {
		return strings.Contains(strings.ToLower(address), p.pieces[0])
	})
}

// together is whether words follow each other in text; begins: the last may be
// only the beginning of a word ("head of fin").
func together(text, words []string, begins bool) bool {
	last := len(words) - 1
	if last < 0 {
		return false
	}
	begins = begins && utf8.RuneCountInString(words[last]) >= mailSearchBegins
	for at := 0; at+last < len(text); at++ {
		if slices.Equal(text[at:at+last], words[:last]) &&
			(text[at+last] == words[last] || begins && strings.HasPrefix(text[at+last], words[last])) {
			return true
		}
	}
	return false
}

// copyPatterns are what HyPlug's copy is searched for: every one of them must
// be in an email's subject, its sender's name or an address (LIKE patterns, of
// lower case). Part of a word is enough; fit then says how well it answers.
func (s mailSearch) copyPatterns() []string {
	var texts []string
	for _, part := range s.parts {
		for _, piece := range part.pieces {
			for _, text := range strings.FieldsFunc(piece, func(r rune) bool { return r == '\'' || r == '’' }) {
				texts = append(texts, oneOfMany(text))
			}
		}
	}
	if s.asTyped && s.typed != "" {
		texts = []string{strings.ToLower(s.typed)}
	}
	escape := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	for i, text := range texts {
		texts[i] = "%" + escape.Replace(text) + "%"
	}
	return texts
}

// outlookAsk is one way a search is asked of Outlook.
type outlookAsk struct {
	kind  string // for the logs, which never hold the words
	query string
	// fit is how well what it finds answers the search at least; 0: only the
	// email's own subject and names say whether it does.
	fit mailFit
}

// asks are the ways a search is asked of Outlook, those that find the best
// answers first. The last is the search as Outlook's own search box takes it:
// the words anywhere. The others put forward what that lists far down, or (the
// names of who an email went to) does not look at.
func (s mailSearch) asks() []outlookAsk {
	if s.asTyped {
		if s.typed == "" {
			return nil
		}
		return []outlookAsk{{kind: "as typed", query: outlookSearchQuery(s.typed)}}
	}
	var plain, subject, names []string
	person, address := len(s.parts) <= mailSearchNames, false
	for _, part := range s.parts {
		text := strings.Join(part.pieces, " ")
		if part.quoted {
			plain = append(plain, `"`+text+`"`)
		} else {
			plain = append(plain, text)
		}
		address = address || strings.Contains(text, "@")
		for _, piece := range part.pieces {
			names = append(names, "participants:"+piece)
			person = person && !smallWords[piece] && strings.ContainsFunc(piece, unicode.IsLetter)
			if !smallWords[piece] {
				subject = append(subject, "subject:"+piece)
			}
		}
	}
	each := fitWords
	if s.quoted {
		each = 0 // asked word by word, which does not say that they stand together
	}
	var out []outlookAsk
	if len(subject) > 0 && !address { // an address is looked for among the addresses
		out = append(out, outlookAsk{kind: "subject", query: outlookSearchQuery(allOf(subject)), fit: each})
	}
	if person && len(names) <= mailSearchNames {
		out = append(out, outlookAsk{kind: "names", query: outlookSearchQuery(allOf(names)), fit: each})
	}
	one := len(s.parts) == 1
	if !one && !s.quoted {
		// As typed, signs and all: in quotes they are no orders.
		out = append(out, outlookAsk{kind: "phrase", query: outlookSearchQuery(`"` + strings.ReplaceAll(s.typed, `"`, " ") + `"`), fit: fitText})
	}
	anywhere := outlookAsk{kind: "words", query: outlookSearchQuery(strings.Join(plain, " ")), fit: fitApart}
	if one {
		anywhere.fit = fitText
	}
	return append(out, anywhere)
}

// allOf asks Outlook for all of terms, the longest ones of too many.
func allOf(terms []string) string {
	var each []string
	for _, term := range terms {
		if !slices.Contains(each, term) {
			each = append(each, term)
		}
	}
	if len(each) > mailSearchWords {
		longest := slices.Clone(each)
		slices.SortStableFunc(longest, func(a, b string) int { return len(b) - len(a) })
		longest = longest[:mailSearchWords]
		each = slices.DeleteFunc(each, func(term string) bool { return !slices.Contains(longest, term) })
	}
	return strings.Join(each, " AND ")
}

// outlookSearchQuery is a search as Microsoft's $search takes it: in double
// quotes, those inside it escaped.
func outlookSearchQuery(text string) string {
	return `"` + strings.ReplaceAll(text, `"`, `\"`) + `"`
}
