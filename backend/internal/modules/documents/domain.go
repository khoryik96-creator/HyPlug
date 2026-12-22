package documents

import (
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
)

// Supported file types (filekind has them all).
const (
	ContentTypePDF  = filekind.PDF
	ContentTypeDOCX = filekind.DOCX
	ContentTypeDOC  = filekind.DOC
)

// Document statuses (mirroring the contract's DocumentStatus enum).
const (
	StatusQueued    = "queued"
	StatusExtracted = "extracted"
	StatusNeedsOCR  = "needs_ocr"
	StatusFailed    = "failed"
)

// Document is a file attached to a candidate.
// CVReader is the AI worker's CV-reading version (PARSER in
// ai/src/hiringplug_ai/parsing/__init__.py, checked by a test): a CV read by
// another was read by older rules (or its text taken out by an older reader),
// and reviewing it reads it again first.
const CVReader = "rules@17"

// ReadByOlderRules reports whether a CV's reading (its parser, e.g.
// rules@16+ai-history+ai-contacts) was made by older CV-reading rules than
// CVReader. What the AI added (after "+") does not make a reading older: a CV
// the AI read is not read again each time its details are reviewed (1.183.0).
func ReadByOlderRules(parser *string) bool {
	if parser == nil {
		return true
	}
	rules, _, _ := strings.Cut(*parser, "+")
	return rules != CVReader
}

type Document struct {
	ID            string
	CandidateID   string
	Source        string
	FileName      string
	ContentType   string
	SizeBytes     int64
	SHA256        string
	Status        string
	PageCount     *int
	Extractor     *string
	ErrorMessage  *string
	Warnings      []string // e.g. pages OCR could not read
	ExtractedText *string  // only loaded for single-document reads
	ParseStatus   *string  // queued, parsed, failed; nil when never parsed
	ParseError    *string  // why the details could not be read (failed only)
	ReadOutdated  bool     // a candidate's CV read by older CV-reading rules than CVReader
	FreeReading   bool     // it came with an import: read by the free rules until a person asks (imported.go)
	ParsedProfile []byte   // JSON (api.ParsedProfile); only loaded for single-document reads
	ReadWrong     *bool    // flagged "This was read wrong"; only loaded for single-document reads
	PdfStatus     *string  // a Word CV's PDF copy: queued, ready, failed
	Main          bool     // the candidate's main CV (1.228.0)
	UploadedAs    string   // what it was when added: source, unless tagged otherwise since
	Salary        bool     // a formatted CV made with the salary (CVFile only)
	// ReadingJob is how far the job reading it is ("waiting", "running",
	// "held"), nil when none is left; worked out (ReadingKnown) only where
	// documents are shown being read.
	ReadingJob   *string
	ReadingKnown bool
	CreatedAt    time.Time
	UpdatedAt    time.Time
}

// DetectContentType identifies an uploaded file from its bytes (and, for a
// plain text file, its name): see filekind.
func DetectContentType(name string, data []byte) (string, bool) {
	return filekind.Detect(name, data)
}

// Readable reports a file of a type taken whose text can be read (a text,
// RTF or ODT file is read at once; the others by the AI worker).
func Readable(name string, data []byte) bool {
	ct, ok := DetectContentType(name, data)
	if ok && filekind.ReadHere(ct) {
		_, err := filekind.Text(ct, data)
		return err == nil
	}
	return ok
}

// CleanFileName keeps just the base name, without control characters or
// path separators, at most 255 characters.
func CleanFileName(name string) string {
	if i := strings.LastIndexAny(name, `/\`); i >= 0 {
		name = name[i+1:]
	}
	name = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, name)
	name = strings.TrimSpace(name)
	if runes := []rune(name); len(runes) > 255 {
		name = string(runes[:255])
	}
	if name == "" || name == "." || name == ".." {
		return "upload"
	}
	return name
}

// CleanExtractedText removes characters PostgreSQL cannot store in text.
func CleanExtractedText(s string) string {
	return strings.ReplaceAll(s, "\x00", "")
}

// These rules decide which parsed CV values are kept. They hold for any
// reader (rules today, an AI model later): a value is kept only if its quote
// is text from the CV (platform/quote) and the value can be read from that
// quote.

// squash keeps only letters and digits, lower-cased: "+60 12-345" -> "6012345".
// "]" and "!" count as "i": OCR often reads a final I that way ("BINT]"), and
// the parser reads it back as a letter.
func squash(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		switch {
		case unicode.IsLetter(r) || unicode.IsDigit(r):
			b.WriteRune(r)
		case r == ']' || r == '!':
			b.WriteRune('i')
		}
	}
	return b.String()
}

var (
	urlScheme    = regexp.MustCompile(`(?i)^https?://(www\.)?`)
	countryCode  = regexp.MustCompile(`^[A-Z]{2}$`)
	noticePeriod = regexp.MustCompile(`^\d{1,3} (day|week|month)$`)
)

// Field kinds with their own value rules.
const (
	FieldText         = ""
	FieldURL          = "url"
	FieldCountry      = "country"
	FieldNoticePeriod = "notice"
	// FieldInferred is a value worked out from the quote (an employer's
	// industry from its name): only the quote must be in the CV.
	FieldInferred = "inferred"
	// FieldName is a person's name: its words may be reordered from the
	// quote's ("Koh, Siew Yee" read as "Siew Yee Koh").
	FieldName = "name"
	// FieldPass is the pass a CV says its candidate holds (rp_t,
	// spouse_visa, permanent_resident): the quote names it.
	FieldPass = "pass"
)

// WorkPasses are the passes a CV reading may say its candidate holds.
var WorkPasses = []string{"rp_t", "spouse_visa", "permanent_resident"}

// words is s split into its words, each squashed: "Koh, Siew-Yee" ->
// [koh siew yee].
func words(s string) []string {
	var out []string
	for _, w := range strings.FieldsFunc(s, func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r) && r != ']' && r != '!'
	}) {
		if w = squash(w); w != "" {
			out = append(out, w)
		}
	}
	return out
}

// wordsFromQuote reports whether every word of value is a word of quote,
// each used once: the quote's words, perhaps reordered and some left out
// (an honorific, letters after the name).
func wordsFromQuote(value, quote string) bool {
	vw := words(value)
	if len(vw) == 0 {
		return false
	}
	left := map[string]int{}
	for _, w := range words(quote) {
		left[w]++
	}
	for _, w := range vw {
		if left[w] == 0 {
			return false
		}
		left[w]--
	}
	return true
}

// ValueFromQuote reports whether value can be read from quote: the same
// letters and digits in order (a tidied "Siti Aisyah" from "SITI AISYAH",
// "Excel" from "Excel (Advanced)"), or a fixed format for coded fields.
func ValueFromQuote(kind, value, quote string) bool {
	switch kind {
	case FieldCountry:
		return countryCode.MatchString(value)
	case FieldNoticePeriod:
		return noticePeriod.MatchString(value)
	case FieldInferred:
		n := utf8.RuneCountInString(strings.TrimSpace(value))
		return n > 0 && n <= 100
	case FieldPass:
		return slices.Contains(WorkPasses, value)
	case FieldURL:
		value = urlScheme.ReplaceAllString(value, "")
	case FieldName:
		if wordsFromQuote(value, quote) {
			return true
		}
	case FieldPlace:
		return placeFromQuote(value, quote)
	}
	v := squash(value)
	return v != "" && strings.Contains(squash(quote), v)
}
