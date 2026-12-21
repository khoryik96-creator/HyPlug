package jobadder

// Send to HyPlug's rules (1.250.0), as pure functions: what a code looks
// like, how big a piece of a file is, where a file is kept, and what a run
// shows of its progress.

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

// TransferCodePrefix starts every Send to HyPlug code, so a request's
// token is told apart from a sign-in or an API key (hpk_).
const TransferCodePrefix = "hpjx_"

// TransferCodeLife is how long a code works.
const TransferCodeLife = 30 * 24 * time.Hour

// IsTransferCode reports whether a request's token is a Send to HyPlug code.
func IsTransferCode(token string) bool { return strings.HasPrefix(token, TransferCodePrefix) }

// HashTransferCode is what is stored of a code: its SHA-256, in hex.
func HashTransferCode(code string) string {
	sum := sha256.Sum256([]byte(code))
	return hex.EncodeToString(sum[:])
}

// transferCodePrefix is the start of a code shown beside it later, to
// recognise it by (the prefix and 4 characters).
func transferCodePrefix(code string) string {
	return code[:min(len(code), len(TransferCodePrefix)+4)]
}

// maxChunk is the largest piece a file is sent in: big enough that a
// whole account goes in a few thousand requests, small enough for the
// HTTPS front (nginx's 12 MB) and a request's two minutes on a slow line.
const maxChunk = 8 << 20

// multipartRoom is what a piece's form fields and framing take beside it.
const multipartRoom = 64 << 10

// ChunkBytes is the largest piece of a file one upload carries: at most
// maxChunk, and within HP_MAX_UPLOAD_BYTES with room for the form around it.
func ChunkBytes(maxUpload int64) int64 {
	return max(1, min(maxChunk, maxUpload-multipartRoom))
}

var transferDigest = regexp.MustCompile(`^[0-9a-f]{64}$`)

// transferFileName is where a file MigratorX sent is kept (a part or a
// manifest, by its digest), in the company's own folder; ".partial" until
// it is whole and checked.
func transferFileName(dir, tenant, kind, digest string, whole bool) string {
	name := kind + "-" + digest + ".zip"
	if !whole {
		name += ".partial"
	}
	return filepath.Join(dir, tenant, name)
}

// PieceIn is one piece of a file as MigratorX sends it.
type PieceIn struct {
	Kind, Digest       string
	Size, Offset       int64
	First, Last, Files int64 // a part's (0 for a manifest)
	Chunk              []byte
}

// pieceProblems are what is wrong with a piece on its own (field: why),
// before anything HyPlug holds is looked at.
func pieceProblems(in PieceIn, chunk int64) map[string]string {
	bad := map[string]string{}
	if in.Kind != "part" && in.Kind != "manifest" {
		bad["kind"] = "must be part or manifest"
	}
	if !transferDigest.MatchString(in.Digest) {
		bad["digest"] = "must be 64 lowercase hex characters"
	}
	if in.Size < 1 {
		bad["size"] = "must be at least 1"
	}
	if in.Offset < 0 || in.Offset >= max(in.Size, 1) {
		bad["offset"] = "must be within the file"
	}
	switch n := int64(len(in.Chunk)); {
	case n == 0:
		bad["chunk"] = "is required and must not be empty"
	case n > chunk:
		bad["chunk"] = fmt.Sprintf("must be at most %d bytes (the session's chunkBytes)", chunk)
	case in.Size > 0 && in.Offset >= 0 && in.Offset+n > in.Size:
		bad["chunk"] = "goes past the file's size"
	}
	if in.Kind == "part" {
		if in.First < 1 || in.Last < in.First {
			bad["last"] = "a part needs first and last ordinals, first <= last"
		}
		if in.Files < 1 || (in.Last >= in.First && in.First >= 1 && in.Files > in.Last-in.First+1) {
			bad["files"] = "a part needs files, at most last - first + 1"
		}
	}
	return bad
}

// maxProgress is the longest progress line a run keeps (the column's).
const maxProgress = 500

// progressLine is the last line of what a run said, trimmed to fit.
func progressLine(said string) string {
	lines := strings.Split(strings.TrimRight(said, "\n"), "\n")
	line := strings.TrimSpace(lines[len(lines)-1])
	for len(line) > maxProgress {
		_, size := utf8.DecodeLastRuneInString(line)
		line = line[:len(line)-size]
	}
	return line
}

// maxRunError is the longest reason a failed run keeps.
const maxRunError = 2000

// runError is why a run failed, as kept and shown: its first maxRunError bytes.
func runError(err error) string {
	msg := err.Error()
	for len(msg) > maxRunError {
		_, size := utf8.DecodeLastRuneInString(msg)
		msg = msg[:len(msg)-size]
	}
	return msg
}
