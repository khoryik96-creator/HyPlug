package jobadder

// What is read from a JobAdder record to show and search it, and to bring
// the person into HyPlug: taken from the fields as written, never cleaned.

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"mime"
	"strings"
	"time"
	"unicode/utf8"
)

// object is a record's top-level members by name (the last of a key given
// twice); nil for anything that is not an object.
func object(raw []byte) map[string]json.RawMessage {
	ms, err := members(raw)
	if err != nil {
		return nil
	}
	out := make(map[string]json.RawMessage, len(ms))
	for _, m := range ms {
		out[m.key] = m.raw
	}
	return out
}

// text is a string member as written; nil when missing, not a string or
// empty. A NUL character (\u0000 in the JSON) is left out of it: the
// database cannot hold one in a text, and one would stop every run at that
// record (the record itself keeps it, as the escape it was written as).
func text(o map[string]json.RawMessage, key string) *string {
	raw, ok := o[key]
	if !ok {
		return nil
	}
	var s string
	if json.Unmarshal(raw, &s) != nil {
		return nil
	}
	if s = strings.ReplaceAll(s, "\x00", ""); strings.TrimSpace(s) == "" {
		return nil
	}
	return &s
}

// scalar is a string or number member's text (an id); "" otherwise.
func scalar(o map[string]json.RawMessage, key string) string {
	raw, ok := o[key]
	if !ok {
		return ""
	}
	if s := text(o, key); s != nil {
		return *s
	}
	if k := kindOf(raw); k == '-' || (k >= '0' && k <= '9') {
		return string(bytes.TrimSpace(raw))
	}
	return ""
}

// timeLayouts are the ways JobAdder writes a moment (no zone: UTC).
var timeLayouts = []string{time.RFC3339Nano, "2006-01-02T15:04:05.999999999", "2006-01-02T15:04:05", "2006-01-02"}

// moment is the first of keys that reads as a moment.
func moment(o map[string]json.RawMessage, keys ...string) *time.Time {
	for _, k := range keys {
		s := text(o, k)
		if s == nil {
			continue
		}
		for _, layout := range timeLayouts {
			if t, err := time.Parse(layout, strings.TrimSpace(*s)); err == nil {
				t = t.UTC()
				return &t
			}
		}
	}
	return nil
}

// Person is what is read from a person's record.
type Person struct {
	FirstName, LastName                 string
	Email, Phone, Mobile                *string
	Title, Employer, LinkedinURL, Place *string
	LastActive                          *time.Time // the record's last change in JobAdder, else when it was made
}

// ReadPerson reads a candidate record (JobAdder's CandidateRepresentation).
func ReadPerson(record []byte) Person {
	o := object(record)
	p := Person{Email: text(o, "email"), Phone: text(o, "phone"), Mobile: text(o, "mobile"),
		LastActive: moment(o, "updatedAt", "dateUpdated", "lastUpdated", "createdAt", "dateCreated")}
	if s := text(o, "firstName"); s != nil {
		p.FirstName = *s
	}
	if s := text(o, "lastName"); s != nil {
		p.LastName = *s
	}
	if current := object(object(o["employment"])["current"]); current != nil {
		p.Title, p.Employer = text(current, "position"), text(current, "employer")
	}
	p.LinkedinURL = text(object(o["social"]), "linkedin")
	if addr := object(o["address"]); addr != nil {
		var parts []string
		for _, k := range []string{"city", "state"} {
			if s := text(addr, k); s != nil {
				parts = append(parts, strings.TrimSpace(*s))
			}
		}
		if len(parts) > 0 {
			place := strings.Join(parts, ", ")
			p.Place = &place
		}
	}
	return p
}

// FullName is the person's name as shown ("JobAdder 7" when it has none).
func (p Person) FullName(jobadderID string) string {
	if name := strings.Join(strings.Fields(p.FirstName+" "+p.LastName), " "); name != "" {
		return name
	}
	return "JobAdder " + jobadderID
}

// Note is what is read from a note's record (JobAdder's NoteRepresentation).
type Note struct {
	Kind, Subject, Body, Author *string
	At                          *time.Time
}

// ReadNote reads a note record: its type, subject, text (exactly; the whole
// text, else the part a listing gave), who wrote it and when.
func ReadNote(record []byte) Note {
	o := object(record)
	n := Note{Subject: text(o, "subject"), Body: text(o, "text"), At: moment(o, "createdAt", "dateCreated", "updatedAt")}
	if n.Body == nil {
		n.Body = text(o, "textPartial")
	}
	if n.Kind = text(o, "type"); n.Kind == nil {
		n.Kind = text(object(o["type"]), "name")
	}
	if n.Kind == nil {
		n.Kind = text(o, "noteType")
	}
	if by := object(o["createdBy"]); by != nil {
		name := strings.Join(strings.Fields(ptr(text(by, "firstName"))+" "+ptr(text(by, "lastName"))), " ")
		switch {
		case name != "":
			n.Author = &name
		case text(by, "email") != nil:
			n.Author = text(by, "email")
		case scalar(by, "userId") != "":
			who := "JobAdder user " + scalar(by, "userId")
			n.Author = &who
		}
	}
	return n
}

func ptr(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// PathIDs reads the ids in a request's path by its route
// ("/candidates/{candidateId}/attachments/{attach}" and
// "/candidates/7/attachments/99" -> candidateId 7, attach 99).
func PathIDs(route, path string) (map[string]string, bool) {
	if i := strings.IndexByte(path, '?'); i >= 0 {
		path = path[:i]
	}
	want, got := strings.Split(route, "/"), strings.Split(path, "/")
	if len(want) != len(got) {
		return nil, false
	}
	ids := map[string]string{}
	for i, w := range want {
		switch {
		case strings.HasPrefix(w, "{") && strings.HasSuffix(w, "}"):
			if got[i] == "" {
				return nil, false
			}
			ids[w[1:len(w)-1]] = got[i]
		case w != got[i]:
			return nil, false
		}
	}
	return ids, true
}

// maxSourceKey is the longest source key kept (jobadder_file.source_key).
const maxSourceKey = 300

// SourceKey is where JobAdder served a file: its path without the query
// ("candidates/7/attachments/99"). One longer than a key holds keeps its
// start and the SHA-256 of the whole, so that it is still the same key on
// every run and no other path's.
func SourceKey(path string) string {
	if i := strings.IndexByte(path, '?'); i >= 0 {
		path = path[:i]
	}
	key := strings.TrimPrefix(path, "/")
	if utf8.RuneCountInString(key) <= maxSourceKey {
		return key
	}
	sum := sha256.Sum256([]byte(key))
	return cut(key, maxSourceKey-65) + "#" + hex.EncodeToString(sum[:])
}

// DownloadName is the file name a download's Content-Disposition gives.
func DownloadName(disposition string) string {
	_, params, err := mime.ParseMediaType(disposition)
	if err != nil {
		return ""
	}
	return params["filename"]
}

// Listed is a file's item in a listing (a candidate's attachments, a note's
// attachments) with this attachment id: its JSON as written, or nil.
func Listed(listing []byte, attachmentID string) json.RawMessage {
	var list []json.RawMessage
	switch kindOf(listing) {
	case '{':
		raw, ok := object(listing)["items"]
		if !ok || json.Unmarshal(raw, &list) != nil {
			return nil
		}
	case '[':
		if json.Unmarshal(listing, &list) != nil {
			return nil
		}
	}
	for _, it := range list {
		if scalar(object(it), "attachmentId") == attachmentID {
			return it
		}
	}
	return nil
}

// FileName is a file's name as kept: its listing's, else its download's,
// else its id; at most 255 characters, no folders or control characters.
func FileName(listed json.RawMessage, disposition, attachmentID string) string {
	name := ""
	if s := text(object(listed), "fileName"); s != nil {
		name = *s
	} else if s := text(object(listed), "name"); s != nil {
		name = *s
	}
	if strings.TrimSpace(name) == "" {
		name = DownloadName(disposition)
	}
	if i := strings.LastIndexAny(name, `/\`); i >= 0 {
		name = name[i+1:]
	}
	name = strings.TrimSpace(strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return -1
		}
		return r
	}, name))
	if name == "" {
		name = "jobadder-file-" + attachmentID
	}
	if r := []rune(name); len(r) > 255 {
		name = string(r[:255])
	}
	return name
}

// FileKind is a file's type in JobAdder (Resume, CoverLetter, ...), as written.
func FileKind(listed json.RawMessage) *string {
	o := object(listed)
	if s := text(o, "type"); s != nil {
		return s
	}
	return text(object(o["type"]), "name")
}

// maxLiveNote is the longest HyPlug note an archive note becomes; a longer
// one goes into several. It stays 10,000 though a note may hold 30,000 (for
// long calls), so that all of an archive is cut alike: people brought in
// from now on like those before them.
const maxLiveNote = 10000

// The most of a note's type, author and subject its HyPlug notes repeat at
// their head (the archive keeps them whole): what is left of a note is
// always room for its text.
const (
	maxNoteLabel   = 200
	maxNoteSubject = 1000
)

// LiveNotes are the HyPlug notes an archive note becomes when its person is
// brought in: a line saying where it came from (its type, subject, author
// and date in JobAdder), then its text exactly; a text too long for one note
// goes into several, each saying which part it is.
func LiveNotes(n Note, files int) []string {
	head := []string{"From JobAdder"}
	for _, s := range []*string{n.Kind, n.Author} {
		if s != nil {
			head = append(head, cutWords(strings.TrimSpace(*s), maxNoteLabel))
		}
	}
	if n.At != nil {
		head = append(head, n.At.Format("2 Jan 2006"))
	}
	header := strings.Join(head, " · ")
	if n.Subject != nil {
		header += "\n" + cutWords(strings.TrimSpace(*n.Subject), maxNoteSubject)
	}
	if files > 0 {
		header += fmt.Sprintf("\n(%d %s kept on the JobAdder record)", files, plural(files, "file", "files"))
	}
	body := ptr(n.Body)
	room := maxLiveNote - utf8.RuneCountInString(header) - 40 // the line naming the part
	if utf8.RuneCountInString(body) <= room {
		if strings.TrimSpace(body) == "" {
			return []string{header}
		}
		return []string{header + "\n\n" + body}
	}
	runes := []rune(body)
	var chunks []string
	for len(runes) > 0 {
		end := min(room, len(runes))
		chunks = append(chunks, string(runes[:end]))
		runes = runes[end:]
	}
	out := make([]string, len(chunks))
	for i, c := range chunks {
		out[i] = fmt.Sprintf("%s\n(part %d of %d)\n\n%s", header, i+1, len(chunks), c)
	}
	return out
}

// PartWritten is when the part-th HyPlug note an archive note becomes was
// written: when JobAdder says the note was (nil when it gave no date), a
// millisecond later for each further part, so its parts keep their order.
func PartWritten(at *time.Time, part int) *time.Time {
	if at == nil {
		return nil
	}
	t := at.Add(time.Duration(part) * time.Millisecond)
	return &t
}

func plural(n int, one, many string) string {
	if n == 1 {
		return one
	}
	return many
}

// cut is s at most n characters long.
func cut(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}

// cutWords is s at most n characters long, ending "…" when cut.
func cutWords(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return cut(s, n-1) + "…"
}

// SearchTerms are what a search looks for: a phone number's digits (its last
// nine, so that 012-345 6789 finds +60 12-345 6789), else its words, each
// ready for LIKE (its % and _ taken as written).
func SearchTerms(q string) (words []string, digits string) {
	q = strings.TrimSpace(q)
	var d strings.Builder
	phone := q != ""
	for _, r := range q {
		switch {
		case r >= '0' && r <= '9':
			d.WriteRune(r)
		case !strings.ContainsRune(" +-()./", r):
			phone = false
		}
	}
	if phone && d.Len() >= 7 {
		digits = d.String()
		if len(digits) > 9 {
			digits = digits[len(digits)-9:]
		}
		return nil, digits
	}
	escape := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	for _, w := range strings.Fields(q) {
		words = append(words, escape.Replace(w))
	}
	return words, ""
}

// TakenAsCV reports whether a file of this JobAdder type becomes one of a
// candidate's CVs when they are brought in: a résumé (Resume,
// FormattedResume, CV) or a file of no type; any other (a cover letter, a
// licence) stays on the archive page.
func TakenAsCV(kind *string) bool {
	if kind == nil || strings.TrimSpace(*kind) == "" {
		return true
	}
	for _, w := range words(*kind) {
		if w == "resume" || w == "cv" || w == "résumé" {
			return true
		}
	}
	return false
}
