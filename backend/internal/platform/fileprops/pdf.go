package fileprops

// What is needed of a PDF's structure, by looking through its objects in
// order rather than by its index (which many CVs have damaged): the words in
// them (not on the pages), and its properties, blanked where they stand, so
// every offset in the file stays true.

import (
	"bytes"
	"compress/zlib"
	"encoding/hex"
	"io"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf16"
)

const maxStrings = 4 << 20 // the most words taken from a PDF's objects

// pdfObject is one object: where its value is and, when it has one, its stream.
type pdfObject struct {
	num    int
	value  [2]int
	stream [2]int // [0, 0] none
}

type pdfFile struct {
	data    []byte
	objects []pdfObject
	info    map[int]bool // the objects that hold its properties (one for each time it was saved)
	locked  bool         // encrypted: its words are not readable here
	whole   bool         // read to its end
}

var (
	objectRe  = regexp.MustCompile(`(\d{1,9})[\s\x00]+\d{1,5}[\s\x00]+obj`)
	infoRefRe = regexp.MustCompile(`/Info[\s\x00]+(\d{1,9})[\s\x00]+\d{1,5}[\s\x00]+R`)
	lockedRe  = regexp.MustCompile(`/Encrypt[\s\x00]*(?:\d|<<)`)
	lengthRe  = regexp.MustCompile(`/Length[\s\x00]+(\d{1,10})(?:[\s\x00]+\d{1,5}[\s\x00]+(R))?`)
	packedRe  = regexp.MustCompile(`/Type[\s\x00]*/ObjStm\b`)
	xmpRe     = regexp.MustCompile(`/Type[\s\x00]*/Metadata\b`)
	filterRe  = regexp.MustCompile(`/Filter\b`)
	flateRe   = regexp.MustCompile(`/Filter[\s\x00]*(?:\[[\s\x00]*)?/Fl(?:ateDecode)?[\s\x00]*(?:\]|/|>>|$)`)
	predictRe = regexp.MustCompile(`/Predictor[\s\x00]+(?:[2-9]|1\d)`)
	firstRe   = regexp.MustCompile(`/First[\s\x00]+(\d{1,9})`)
	propRe    = regexp.MustCompile(`/(?:Title|Author|Subject|Keywords|Creator|Producer|CreationDate|ModDate)\b`)
	typeRe    = regexp.MustCompile(`/Type\b`)
)

func readPDF(data []byte) pdfFile {
	p := pdfFile{data: data, info: map[int]bool{}, whole: true}
	note := func(b []byte) { // a trailer, or an object that is one
		for _, m := range infoRefRe.FindAllSubmatch(b, -1) {
			if n, err := strconv.Atoi(string(m[1])); err == nil {
				p.info[n] = true
			}
		}
		p.locked = p.locked || lockedRe.Match(b)
	}
	for at := 0; ; {
		m := objectRe.FindSubmatchIndex(data[at:])
		if m == nil {
			note(data[at:])
			return p
		}
		note(data[at : at+m[0]])
		o := pdfObject{}
		o.num, _ = strconv.Atoi(string(data[at+m[2] : at+m[3]]))
		o.value[0] = at + m[1]
		end, stream, ok := valueEnd(data, o.value[0])
		o.value[1] = end
		value := data[o.value[0]:end]
		note(value)
		at = end
		if stream {
			o.stream = streamAt(data, value, end+len("stream"))
			at = o.stream[1]
		}
		p.objects = append(p.objects, o)
		if !ok {
			p.whole = false
			return p
		}
	}
}

// valueEnd reads an object's value from i to the keyword after it, over its
// strings and comments (which may hold anything); stream says which keyword.
// ok is false when the file ends first.
func valueEnd(data []byte, i int) (end int, stream, ok bool) {
	for i < len(data) {
		switch data[i] {
		case '(':
			i = stringEnd(data, i)
		case '%':
			for i < len(data) && data[i] != '\n' && data[i] != '\r' {
				i++
			}
		case 's':
			if bytes.HasPrefix(data[i:], []byte("stream")) {
				return i, true, true
			}
			i++
		case 'e':
			if bytes.HasPrefix(data[i:], []byte("endobj")) {
				return i, false, true
			}
			i++
		case '/': // a name, which may have those letters in it
			for i++; i < len(data) && !strings.ContainsRune("\x00\t\n\f\r ()<>[]{}/%", rune(data[i])); i++ {
			}
		default:
			i++
		}
	}
	return len(data), false, false
}

// stringEnd is after the string that opens at i: "(a (b) \) c)".
func stringEnd(data []byte, i int) int {
	depth := 0
	for ; i < len(data); i++ {
		switch data[i] {
		case '\\':
			i++
		case '(':
			depth++
		case ')':
			if depth--; depth == 0 {
				return i + 1
			}
		}
	}
	return len(data)
}

// streamAt is where the bytes of a stream are, from after its keyword: as
// long as it says, when it ends there, else up to "endstream".
func streamAt(data, value []byte, i int) [2]int {
	if i < len(data) && data[i] == '\r' {
		i++
	}
	if i < len(data) && data[i] == '\n' {
		i++
	}
	if m := lengthRe.FindSubmatch(value); m != nil && len(m[2]) == 0 {
		if n, err := strconv.Atoi(string(m[1])); err == nil && i+n <= len(data) && bytes.HasPrefix(bytes.TrimLeft(data[i+n:min(i+n+16, len(data))], "\r\n "), []byte("endstream")) {
			return [2]int{i, i + n}
		}
	}
	n := bytes.Index(data[min(i, len(data)):], []byte("endstream"))
	if n < 0 {
		return [2]int{min(i, len(data)), len(data)}
	}
	return [2]int{i, i + len(bytes.TrimSuffix(bytes.TrimSuffix(data[i:i+n], []byte("\n")), []byte("\r")))}
}

// packed is a stream that holds several objects.
type packed struct {
	data []byte
	at   map[int][2]int // each object's value, by its number
}

// unpack reads an object stream; false when it is packed some other way.
func (p pdfFile) unpack(o pdfObject) (packed, bool) {
	value := p.data[o.value[0]:o.value[1]]
	raw, first := p.data[o.stream[0]:o.stream[1]], firstRe.FindSubmatch(value)
	if first == nil || predictRe.Match(value) || (filterRe.Match(value) && !flateRe.Match(value)) {
		return packed{}, false
	}
	out := packed{data: bytes.Clone(raw), at: map[int][2]int{}}
	if filterRe.Match(value) {
		z, err := zlib.NewReader(bytes.NewReader(raw))
		if err != nil {
			return packed{}, false
		}
		if out.data, err = io.ReadAll(io.LimitReader(z, maxPart+1)); err != nil || len(out.data) > maxPart {
			return packed{}, false
		}
	}
	start, _ := strconv.Atoi(string(first[1]))
	if start > len(out.data) {
		return packed{}, false
	}
	head := strings.Fields(string(out.data[:start])) // "7 0 12 85 ...": numbers and where each is
	for i := 0; i+1 < len(head); i += 2 {
		num, err := strconv.Atoi(head[i])
		from, err2 := strconv.Atoi(head[i+1])
		to := len(out.data) - start
		if i+3 < len(head) {
			if to, _ = strconv.Atoi(head[i+3]); to < from {
				to = len(out.data) - start
			}
		}
		if err != nil || err2 != nil || from < 0 || start+to > len(out.data) || from > to {
			return packed{}, false
		}
		out.at[num] = [2]int{start + from, start + to}
	}
	return out, true
}

// pdfStrings is the words in a PDF's objects, a line each, without those of
// its properties: links' addresses, form fields as filled in, comments,
// bookmarks, pictures' descriptions.
func pdfStrings(data []byte) (string, bool) {
	p := readPDF(data)
	if p.locked {
		return "", false
	}
	var b strings.Builder
	whole := p.whole
	take := func(num int, value []byte) {
		if !p.info[num] && b.Len() < maxStrings {
			stringsIn(&b, value)
		}
	}
	for _, o := range p.objects {
		value := data[o.value[0]:o.value[1]]
		if o.stream == [2]int{} || !packedRe.Match(value) {
			take(o.num, value)
			continue
		}
		in, ok := p.unpack(o)
		whole = whole && ok
		for num, at := range in.at {
			take(num, in.data[at[0]:at[1]])
		}
	}
	return b.String(), whole && b.Len() < maxStrings
}

// stringsIn adds a value's strings, written "(so)" or "<736F>".
func stringsIn(b *strings.Builder, value []byte) {
	for i := 0; i < len(value); {
		switch {
		case value[i] == '(':
			end := stringEnd(value, i)
			b.WriteString(decoded(unescaped(value[i+1:max(end-1, i+1)])) + "\n")
			i = end
		case value[i] == '<' && i+1 < len(value) && value[i+1] == '<':
			i += 2
		case value[i] == '<':
			end := bytes.IndexByte(value[i:], '>')
			if end < 0 {
				return
			}
			digits := bytes.Join(bytes.Fields(value[i+1:i+end]), nil)
			if len(digits)%2 == 1 {
				digits = append(digits, '0')
			}
			if raw, err := hex.DecodeString(string(digits)); err == nil {
				b.WriteString(decoded(raw) + "\n")
			}
			i += end + 1
		default:
			i++
		}
	}
}

// unescaped undoes a string's escapes: \n, \), \351, a line that goes on.
func unescaped(s []byte) []byte {
	out := make([]byte, 0, len(s))
	for i := 0; i < len(s); i++ {
		if s[i] != '\\' || i+1 == len(s) {
			out = append(out, s[i])
			continue
		}
		i++
		switch c := s[i]; {
		case c >= '0' && c <= '7':
			n := 0
			for j := 0; j < 3 && i < len(s) && s[i] >= '0' && s[i] <= '7'; j++ {
				n = n*8 + int(s[i]-'0')
				i++
			}
			i--
			out = append(out, byte(n)) //nolint:gosec // as readers take it: the low byte
		case c == 'n' || c == 'r' || c == 't':
			out = append(out, ' ')
		case c == '\n' || c == '\r':
		default:
			out = append(out, c)
		}
	}
	return out
}

// decoded is a string's bytes as text: UTF-16 or UTF-8 with its mark, else
// one byte a letter.
func decoded(s []byte) string {
	if len(s) >= 2 && s[0] == 0xFE && s[1] == 0xFF {
		units := make([]uint16, 0, len(s)/2)
		for i := 2; i+1 < len(s); i += 2 {
			units = append(units, uint16(s[i])<<8|uint16(s[i+1]))
		}
		return string(utf16.Decode(units))
	}
	if rest, ok := bytes.CutPrefix(s, []byte("\xEF\xBB\xBF")); ok {
		return strings.ToValidUTF8(string(rest), "")
	}
	letters := make([]rune, len(s))
	for i, c := range s {
		letters[i] = rune(c)
	}
	return string(letters)
}

// clearPDF blanks a PDF's properties: the dictionary with its title and
// author, wherever it is kept, and the XML copies of it.
func clearPDF(data []byte) ([]byte, bool) {
	p := readPDF(data)
	out, ok := bytes.Clone(data), p.whole
	for _, o := range p.objects {
		value, stream := data[o.value[0]:o.value[1]], out[o.stream[0]:o.stream[1]]
		switch {
		case o.stream == [2]int{}:
			if p.info[o.num] {
				blankProps(out[o.value[0]:o.value[1]])
			}
		case xmpRe.Match(value):
			if empty := deflated(nil); !filterRe.Match(value) || len(empty) > len(stream) {
				fill(stream, ' ')
			} else {
				fill(stream[copy(stream, empty):], 0)
			}
		case packedRe.Match(value):
			in, read := p.unpack(o)
			if !read {
				ok = false
				continue
			}
			changed := false
			for num, at := range in.at {
				changed = (p.info[num] && blankProps(in.data[at[0]:at[1]])) || changed
			}
			if !changed {
				continue
			}
			if filterRe.Match(value) {
				in.data = deflated(in.data)
			}
			if len(in.data) > len(stream) { // spaces pack smaller than words did: not seen to happen
				ok = false
				continue
			}
			fill(stream[copy(stream, in.data):], 0) // readers stop at the packed data's own end
		}
	}
	return out, ok
}

// blankProps empties the dictionary in value when it is one of properties
// (its number may have been used again for something else).
func blankProps(value []byte) bool {
	from, to := bytes.Index(value, []byte("<<")), bytes.LastIndex(value, []byte(">>"))
	if from < 0 || to < from+2 || !propRe.Match(value) || typeRe.Match(value) {
		return false
	}
	fill(value[from+2:to], ' ')
	return true
}

func fill(b []byte, with byte) {
	for i := range b {
		b[i] = with
	}
}

func deflated(b []byte) []byte {
	var out bytes.Buffer
	z, _ := zlib.NewWriterLevel(&out, zlib.BestCompression)
	_, _ = z.Write(b)
	_ = z.Close()
	return out.Bytes()
}
