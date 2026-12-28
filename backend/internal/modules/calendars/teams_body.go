package calendars

// A Teams meeting's join details stand in its message: Outlook writes them
// under the text, between two lines of underscores, and a message sent back
// without them turns the online meeting off. So a text changed in HyPlug takes
// the place of the message's own text, and the join details go back as Outlook
// wrote them. In a text, they are left out: HyPlug shows the join link itself.

import (
	htmlpkg "html"
	"net/url"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/html"
)

// htmlElement is an element of a message: where its start tag begins and its
// end tag ends (0 while it is open), in bytes.
type htmlElement struct {
	name, tag  string
	start, end int
	marked     bool // Outlook marks it as part of the join details
	link       bool // it leads to the online meeting
}

// htmlPiece is a piece of a message's text (never a blank one) with the
// elements around it, outermost first.
type htmlPiece struct {
	text         string
	start, end   int
	around       []*htmlElement
	marked, link bool
}

// joinLines is how far before the join link its title or line is looked for,
// in pieces of text, when Outlook's marks are lost.
const joinLines = 8

var voidElements = map[string]bool{"area": true, "base": true, "br": true, "col": true, "embed": true, "hr": true, "img": true,
	"input": true, "link": true, "meta": true, "source": true, "track": true, "wbr": true}

// piecesOf reads a message's text and where its body begins and ends. join is
// the meeting's own join link.
func piecesOf(message, join string) (pieces []htmlPiece, from, to int) {
	to = len(message)
	var open []*htmlElement
	z := html.NewTokenizer(strings.NewReader(message))
	for at := 0; ; {
		kind := z.Next()
		start := at
		at += len(z.Raw())
		switch kind {
		case html.ErrorToken: // its end
			return pieces, from, to
		case html.StartTagToken:
			e := elementOf(z, message[start:at], start, join)
			switch {
			case e.name == "body":
				pieces, open, from = nil, nil, at // what stands before it is no text of the message
			case !voidElements[e.name]:
				open = append(open, e)
			}
		case html.EndTagToken:
			raw, _ := z.TagName()
			name := string(raw)
			if name == "body" {
				to = start
				return pieces, from, to
			}
			for i := len(open) - 1; i >= 0; i-- {
				if open[i].name == name { // those inside it that were never closed end with it
					for _, e := range open[i:] {
						e.end = at
					}
					open = open[:i]
					break
				}
			}
		case html.TextToken:
			text := visible(string(z.Text()))
			if text == "" || len(open) > 0 && (open[len(open)-1].name == "style" || open[len(open)-1].name == "script" || open[len(open)-1].name == "title") {
				continue
			}
			p := htmlPiece{text: text, start: start, end: at, around: append([]*htmlElement(nil), open...), link: namesJoinLink(text, join)}
			for _, e := range open {
				p.marked, p.link = p.marked || e.marked, p.link || e.link
			}
			pieces = append(pieces, p)
		case html.SelfClosingTagToken, html.CommentToken, html.DoctypeToken: // no text
		}
	}
}

func elementOf(z *html.Tokenizer, tag string, start int, join string) *htmlElement {
	name, more := z.TagName()
	e := &htmlElement{name: string(name), tag: tag, start: start}
	for more {
		var key, value []byte
		key, value, more = z.TagAttr()
		switch string(key) {
		case "class":
			e.marked = e.marked || strings.HasPrefix(string(value), "me-email-")
		case "id":
			e.marked = e.marked || strings.HasPrefix(string(value), "meet_invite_block")
		case "href":
			e.link = namesJoinLink(string(value), join)
		}
	}
	return e
}

// namesJoinLink is whether an address or a line of text holds a link to an
// online meeting: this one's (join), or any of Teams'.
func namesJoinLink(s, join string) bool {
	if join != "" && strings.Contains(s, join) {
		return true
	}
	s = strings.ToLower(s)
	if plain, err := url.QueryUnescape(s); err == nil { // wrapped by Outlook's Safe Links
		s = plain
	}
	return strings.Contains(s, "/l/meetup-join/") || strings.Contains(s, "teams.microsoft.com/meet/") || strings.Contains(s, "teams.live.com/meet/")
}

// visible is a text without the blanks around it, also those that do not show.
func visible(s string) string {
	return strings.TrimSpace(strings.Map(func(r rune) rune {
		if r == '\u00ad' || r >= '\u200b' && r <= '\u200d' || r == '\ufeff' {
			return -1
		}
		return r
	}, s))
}

// joinRule is whether a text is the line Outlook writes before and after the join details.
func joinRule(s string) bool {
	s = visible(s)
	return len(s) >= 10 && strings.Trim(s, "_") == ""
}

// joinTitle is whether a text is the title of the join details ("Microsoft Teams meeting").
func joinTitle(s string) bool {
	return utf8.RuneCountInString(s) <= 40 && strings.Contains(strings.ToLower(s), "microsoft teams")
}

// joinPieces is where the join details stand in a message: their first and
// last piece of text. There may be more than one link to a meeting in it (one
// typed in the text too), so the one looked for is this meeting's in the part
// Outlook marks, then this meeting's, then any; the last of them, as Outlook
// writes the join details under the text. A link a person typed, without their
// title or line before it, is no join details.
func joinPieces(pieces []htmlPiece, join string) (first, last int, ok bool) {
	at, best := -1, 0
	for i, p := range pieces {
		if !p.link {
			continue
		}
		rank := 1
		if linksTo(p, join) {
			rank += 2
		}
		if p.marked {
			rank += 4
		}
		if rank >= best {
			at, best = i, rank
		}
	}
	if at < 0 {
		return 0, 0, false
	}
	first, last = at, at
	if pieces[at].marked {
		for first > 0 && pieces[first-1].marked {
			first--
		}
		for last+1 < len(pieces) && pieces[last+1].marked {
			last++
		}
		if first > 0 && !joinRule(pieces[first].text) && joinRule(pieces[first-1].text) {
			first--
		}
		if last+1 < len(pieces) && !joinRule(pieces[last].text) && joinRule(pieces[last+1].text) {
			last++
		}
		return first, last, true
	}
	// Outlook's marks are lost (the message was written again on a computer):
	// from the title or line shortly before the link, to the closing line.
	texts := make([]string, len(pieces))
	for i, p := range pieces {
		texts[i] = p.text
	}
	if first, last, ok = joinLinesOf(texts, at); !ok && linksTo(pieces[at], join) {
		return at, at, true // this meeting's link, on its own
	}
	return first, last, ok
}

// joinLinesOf is where the join details around the link in lines[at] begin and
// end: at Outlook's line or their title shortly before it, and at the closing
// line (or the end).
func joinLinesOf(lines []string, at int) (first, last int, ok bool) {
	before := func(i int) int { // the line before i that is not blank
		for i--; i >= 0 && visible(lines[i]) == ""; i-- {
		}
		return i
	}
	first = -1
	for i, seen := before(at), 0; i >= 0 && seen < joinLines && first < 0; i, seen = before(i), seen+1 {
		if joinRule(lines[i]) || joinTitle(visible(lines[i])) {
			first = i
		}
	}
	if first < 0 {
		return 0, 0, false
	}
	if i := before(first); i >= 0 && !joinRule(lines[first]) && joinRule(lines[i]) {
		first = i
	}
	for i := at + 1; i < len(lines); i++ {
		if joinRule(lines[i]) {
			return first, i, true
		}
	}
	return first, len(lines) - 1, true
}

// linksTo is whether a piece holds, or is, a link to the meeting join opens.
func linksTo(p htmlPiece, join string) bool {
	if join == "" {
		return false
	}
	if strings.Contains(p.text, join) {
		return true
	}
	for _, e := range p.around {
		if e.link && strings.Contains(htmlpkg.UnescapeString(e.tag), join) {
			return true
		}
	}
	return false
}

// joinSpan is where the join details stand in a message (see spanOf).
func joinSpan(message, join string) (start, end int, atStart, atEnd []*htmlElement, ok bool) {
	pieces, from, to := piecesOf(message, join)
	first, last, ok := joinPieces(pieces, join)
	if !ok {
		return 0, 0, nil, nil, false
	}
	start, end, atStart, atEnd = spanOf(pieces, first, last, from, to)
	return start, end, atStart, atEnd, true
}

// spanOf is where the pieces first to last stand in a message whose body is
// from to to, in bytes: from the start of the outermost element that holds none
// of the text before them to the end of the outermost that holds none of the
// text after them. atStart and atEnd are the elements still open there.
func spanOf(pieces []htmlPiece, first, last, from, to int) (start, end int, atStart, atEnd []*htmlElement) {
	before, after := from, to
	if first > 0 {
		before = pieces[first-1].end
	}
	if last+1 < len(pieces) {
		after = pieces[last+1].start
	}
	start, end = pieces[first].start, pieces[last].end
	for _, e := range pieces[first].around {
		if e.start >= before {
			start = e.start
			break
		}
		atStart = append(atStart, e)
	}
	for _, e := range pieces[last].around {
		if e.end > 0 && e.end <= after {
			end = e.end
			break
		}
		atEnd = append(atEnd, e)
	}
	return start, end, atStart, atEnd
}

func startTags(open []*htmlElement) string {
	out := ""
	for _, e := range open {
		out += e.tag
	}
	return out
}

func endTags(open []*htmlElement) string {
	out := ""
	for _, e := range open {
		out = "</" + e.name + ">" + out
	}
	return out
}

// aboveJoinDetails is the message Outlook has of an online meeting (HTML) with
// text (HTML too) in place of its own, above its join details, which stay byte
// for byte. A message without any gets the join link under the text.
func aboveJoinDetails(message, join, text string) string {
	if text != "" {
		text += "<br>"
	}
	start, end, atStart, atEnd, ok := joinSpan(message, join)
	if !ok {
		if join == "" {
			return text
		}
		link := htmlpkg.EscapeString(join)
		return text + `<p>Microsoft Teams meeting<br><a href="` + link + `">Join the meeting</a></p>`
	}
	_, from, to := piecesOf(message, join)
	return message[:from] + text + startTags(atStart) + message[start:end] + endTags(atEnd) + message[to:]
}

// withoutJoinBlock is a formatted text of HyPlug's without a copy of the join
// details taken over from Outlook earlier: Outlook writes its own under it.
func withoutJoinBlock(message, join string) string {
	start, end, atStart, atEnd, ok := joinSpan(message, join)
	if !ok {
		return message
	}
	return message[:start] + endTags(atStart) + startTags(atEnd) + message[end:]
}

// withoutJoinDetails is a message's text without the join details Outlook
// wrote into it.
func withoutJoinDetails(text, join string) string {
	lines := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	at := -1
	for i, line := range lines {
		if namesJoinLink(line, join) {
			at = i
		}
	}
	if at < 0 {
		return strings.TrimSpace(text)
	}
	first, last, ok := joinLinesOf(lines, at)
	if !ok {
		return strings.TrimSpace(text) // a link typed in the text
	}
	before := strings.TrimSpace(strings.Join(lines[:first], "\n"))
	after := strings.TrimSpace(strings.Join(lines[last+1:], "\n"))
	if before != "" && after != "" {
		before += "\n\n"
	}
	return before + after
}
