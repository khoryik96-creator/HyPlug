package jobadder

// The archive's rules, on plain values: which representation of a record
// MigratorX saved is the person's whole profile, which fields hold pay, and
// what is read from a record to show and search it. Records are kept as the
// JSON text JobAdder sent; nothing here changes a value.

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"unicode"
)

// The JobAdder API routes (as MigratorX names them) the archive reads.
const (
	routeCandidate      = "/candidates/{candidateId}"                      // a candidate's whole profile
	routeCandidates     = "/candidates"                                    // pages of whole profiles
	routeNote           = "/notes/{noteId}"                                // a note, its whole text
	routeNotes          = "/notes"                                         // pages of notes (Fields=text)
	routeCandidateNotes = "/candidates/{candidateId}/notes"                // a candidate's notes
	routeCandidateFiles = "/candidates/{candidateId}/attachments"          // a candidate's files, listed
	routeCandidateFile  = "/candidates/{candidateId}/attachments/{attach}" // one of them, its bytes
	routeNoteFile       = "/notes/{noteId}/attachments/{attachmentId}"     // a note's file, its bytes
)

// member is one of an object's members, in order, its value byte for byte.
type member struct {
	key string
	raw json.RawMessage
}

// members reads an object's members in order (a key given twice twice).
func members(raw []byte) ([]member, error) {
	d := json.NewDecoder(bytes.NewReader(raw))
	if t, err := d.Token(); err != nil || t != json.Delim('{') {
		return nil, errors.New("not a JSON object")
	}
	var out []member
	for d.More() {
		t, err := d.Token()
		if err != nil {
			return nil, err
		}
		key, ok := t.(string)
		if !ok {
			return nil, errors.New("not a JSON object")
		}
		var v json.RawMessage
		if err := d.Decode(&v); err != nil {
			return nil, err
		}
		out = append(out, member{key, v})
	}
	return out, nil
}

// items reads an array's items, each byte for byte.
func items(raw []byte) ([]json.RawMessage, error) {
	var out []json.RawMessage
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, errors.New("not a JSON array")
	}
	return out, nil
}

// kindOf is a JSON value's first character ({, [, ", or another).
func kindOf(raw []byte) byte {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 {
		return 0
	}
	return raw[0]
}

// RawAt is the value at a JSON pointer ("" the whole document,
// "/items/3" the fourth item) in doc, byte for byte.
func RawAt(doc []byte, pointer string) (json.RawMessage, error) {
	cur := json.RawMessage(bytes.TrimSpace(doc))
	if pointer == "" {
		return cur, nil
	}
	if !strings.HasPrefix(pointer, "/") {
		return nil, fmt.Errorf("pointer %q is not a JSON pointer", pointer)
	}
	for _, token := range strings.Split(pointer[1:], "/") {
		token = strings.ReplaceAll(strings.ReplaceAll(token, "~1", "/"), "~0", "~")
		switch kindOf(cur) {
		case '{':
			ms, err := members(cur)
			if err != nil {
				return nil, err
			}
			found := false
			for _, m := range ms { // the last of a key given twice, as a decoder reads it
				if m.key == token {
					cur, found = m.raw, true
				}
			}
			if !found {
				return nil, fmt.Errorf("pointer %q: no %q", pointer, token)
			}
		case '[':
			list, err := items(cur)
			if err != nil {
				return nil, err
			}
			i, err := strconv.Atoi(token)
			if err != nil || i < 0 || i >= len(list) {
				return nil, fmt.Errorf("pointer %q: no item %q", pointer, token)
			}
			cur = list[i]
		default:
			return nil, fmt.Errorf("pointer %q goes past a value", pointer)
		}
	}
	return cur, nil
}

// payWords are the words of a field's name (or a custom field's label) that
// say it holds pay: those fields go to their own table, shown only to roles
// that may see salaries. Better one field too many than a salary shown.
var payWords = map[string]bool{
	"salary": true, "salaries": true, "compensation": true, "remuneration": true, "wage": true, "wages": true,
	"pay": true, "payrate": true, "rate": true, "rates": true, "bonus": true, "bonuses": true, "commission": true,
	"commissions": true, "allowance": true, "allowances": true, "package": true, "income": true, "earnings": true,
	"ctc": true, "ote": true, "fee": true, "fees": true, "margin": true, "stipend": true, "emolument": true, "emoluments": true,
}

// words splits a name into lower-case words: camelCase, snake_case and
// spaced alike ("expectedSalaryPer" -> expected, salary, per).
func words(name string) []string {
	var out []string
	var cur []rune
	flush := func() {
		if len(cur) > 0 {
			out = append(out, strings.ToLower(string(cur)))
			cur = cur[:0]
		}
	}
	runes := []rune(name)
	for i, r := range runes {
		switch {
		case !unicode.IsLetter(r) && !unicode.IsDigit(r):
			flush()
		case unicode.IsUpper(r) && len(cur) > 0 && (unicode.IsLower(cur[len(cur)-1]) || (i+1 < len(runes) && unicode.IsLower(runes[i+1]))):
			flush()
			cur = append(cur, r)
		default:
			cur = append(cur, r)
		}
	}
	flush()
	return out
}

// isPay reports a name that says it holds pay.
func isPay(name string) bool {
	return slices.ContainsFunc(words(name), func(w string) bool { return payWords[w] })
}

// payItem reports an array item that is a custom field (or the like) whose
// name says it holds pay: {"name": "Expected salary", "value": "9k"}.
func payItem(raw json.RawMessage) bool {
	if kindOf(raw) != '{' {
		return false
	}
	ms, err := members(raw)
	if err != nil {
		return false
	}
	for _, m := range ms {
		switch m.key {
		case "name", "label", "fieldName", "title":
			var s string
			if json.Unmarshal(m.raw, &s) == nil && isPay(s) {
				return true
			}
		}
	}
	return false
}

// PayField is a field that holds pay, where it was and its value as written.
type PayField struct {
	Path  []string        `json:"path"`
	Value json.RawMessage `json:"value"`
}

// SplitPay takes the fields that hold pay out of a record: what is left
// (byte for byte where nothing was taken out; the objects and arrays that
// held a pay field are written again without it, every other value as it
// was) and those taken out, in order.
func SplitPay(record []byte) (kept []byte, pay []PayField, err error) {
	out, _, err := splitPay(bytes.TrimSpace(record), nil, &pay)
	return out, pay, err
}

func splitPay(raw json.RawMessage, path []string, pay *[]PayField) (json.RawMessage, bool, error) {
	switch kindOf(raw) {
	case '{':
		ms, err := members(raw)
		if err != nil {
			return nil, false, err
		}
		var buf bytes.Buffer
		changed := false
		buf.WriteByte('{')
		n := 0
		for _, m := range ms {
			at := append(slices.Clone(path), m.key)
			if isPay(m.key) {
				*pay = append(*pay, PayField{at, m.raw})
				changed = true
				continue
			}
			v, ch, err := splitPay(m.raw, at, pay)
			if err != nil {
				return nil, false, err
			}
			changed = changed || ch
			if n > 0 {
				buf.WriteByte(',')
			}
			n++
			buf.Write(jsonString(m.key))
			buf.WriteByte(':')
			buf.Write(v)
		}
		buf.WriteByte('}')
		if !changed {
			return raw, false, nil
		}
		return buf.Bytes(), true, nil
	case '[':
		list, err := items(raw)
		if err != nil {
			return nil, false, err
		}
		var buf bytes.Buffer
		changed := false
		buf.WriteByte('[')
		n := 0
		for i, it := range list {
			at := append(slices.Clone(path), strconv.Itoa(i))
			if payItem(it) {
				*pay = append(*pay, PayField{at, it})
				changed = true
				continue
			}
			v, ch, err := splitPay(it, at, pay)
			if err != nil {
				return nil, false, err
			}
			changed = changed || ch
			if n > 0 {
				buf.WriteByte(',')
			}
			n++
			buf.Write(v)
		}
		buf.WriteByte(']')
		if !changed {
			return raw, false, nil
		}
		return buf.Bytes(), true, nil
	}
	return raw, false, nil
}

// jsonString writes s as a JSON string, without escaping <, > and &.
func jsonString(s string) []byte {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(s)
	return bytes.TrimRight(buf.Bytes(), "\n")
}

// PayJSON is the pay fields as kept: [{"path": [...], "value": <as
// written>}], each value byte for byte.
func PayJSON(pay []PayField) []byte {
	var b bytes.Buffer
	b.WriteByte('[')
	for i, p := range pay {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString(`{"path":[`)
		for j, k := range p.Path {
			if j > 0 {
				b.WriteByte(',')
			}
			b.Write(jsonString(k))
		}
		b.WriteString(`],"value":`)
		b.Write(bytes.TrimSpace(p.Value))
		b.WriteByte('}')
	}
	b.WriteByte(']')
	return b.Bytes()
}

// Field is one value of a record: where it is and its text as written (a
// string's text; a number, true, false or null as in the JSON; {} or [] for
// an empty object or list).
type Field struct {
	Path  []string
	Value string
}

// Fields lists every value of a record, in its order.
func Fields(record []byte) ([]Field, error) {
	var out []Field
	err := flatten(bytes.TrimSpace(record), nil, &out)
	return out, err
}

func flatten(raw json.RawMessage, path []string, out *[]Field) error {
	switch kindOf(raw) {
	case '{':
		ms, err := members(raw)
		if err != nil {
			return err
		}
		if len(ms) == 0 {
			*out = append(*out, Field{slices.Clone(path), "{}"})
		}
		for _, m := range ms {
			if err := flatten(m.raw, append(slices.Clone(path), m.key), out); err != nil {
				return err
			}
		}
	case '[':
		list, err := items(raw)
		if err != nil {
			return err
		}
		if len(list) == 0 {
			*out = append(*out, Field{slices.Clone(path), "[]"})
		}
		for i, it := range list {
			if err := flatten(it, append(slices.Clone(path), strconv.Itoa(i)), out); err != nil {
				return err
			}
		}
	case '"':
		var s string
		if err := json.Unmarshal(raw, &s); err != nil {
			return err
		}
		*out = append(*out, Field{slices.Clone(path), s})
	default:
		*out = append(*out, Field{slices.Clone(path), string(bytes.TrimSpace(raw))})
	}
	return nil
}

// PayFields are the pay fields as Fields (each value listed through).
func PayFields(pay []PayField) ([]Field, error) {
	var out []Field
	for _, p := range pay {
		if err := flatten(p.Value, p.Path, &out); err != nil {
			return nil, err
		}
	}
	return out, nil
}
