package attachments

// The attachments rules, as plain functions on plain values: no database, no HTTP.

import (
	"strings"
	"time"
)

// maxBytes is the largest file kept (its size is a 32-bit number).
const maxBytes = 1 << 30

// Attachment is a file kept with a record.
type Attachment struct {
	ID, FileName, ContentType string
	SizeBytes                 int
	ImportedFrom              *string // jobadder; nil: added here
	SourceType                *string // what it was there (Terms, Reference)
	CreatedAt                 time.Time
	CreatedByName             *string
}

// FileName is a file's name as kept: without the folders a browser or an
// export may send, and at most 255 characters, its ending kept.
func FileName(name string) string {
	if i := strings.LastIndexAny(name, `/\`); i >= 0 {
		name = name[i+1:]
	}
	name = strings.TrimSpace(name)
	if name == "" || name == "." {
		return "file"
	}
	r := []rune(name)
	if len(r) <= 255 {
		return name
	}
	ending := ""
	if i := strings.LastIndex(name, "."); i >= 0 && len([]rune(name[i:])) <= 10 {
		ending = name[i:]
	}
	return string(r[:255-len([]rune(ending))]) + ending
}
