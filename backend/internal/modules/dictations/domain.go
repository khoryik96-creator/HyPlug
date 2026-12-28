package dictations

import (
	"bytes"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	// MaxBytes is the largest recording read: about 40 minutes of speech as
	// a browser records it (Opus), far more than MaxSeconds.
	MaxBytes = 10 << 20
	// MaxSeconds is the longest recording read at once.
	MaxSeconds = 600
	// MinWaitSeconds and MaxWaitSeconds bound how long a sender may say it
	// waits for the words (waitSeconds).
	MinWaitSeconds = 30
	MaxWaitSeconds = 3600
	// DefaultWait is how long a sender waits for the words when it does not
	// say (the mic's: it gives up after three minutes).
	DefaultWait = 3 * time.Minute
	// MaxNames and MaxNameLetters bound the names sent with a recording.
	MaxNames       = 60
	MaxNameLetters = 80
	// maxText is the most text kept from one recording.
	maxText = 20000
)

// Hints are words the speech model should expect in a recruiter's notes, so
// it spells them as recruiters write them (never names or figures).
const Hints = "Recruitment notes: candidate, client, hiring manager, notice period, current salary, " +
	"expected salary, RM, per month, bonus, AWS, allowance, reason for leaving, reference check, " +
	"interview, offer, KPI, headcount, SAP FICO, DevSecOps, Kubernetes, MFRS, ACCA, CPA, " +
	"Kuala Lumpur, Petaling Jaya, Penang, Johor Bahru, Singapore."

// AudioKind is the kind of recording data holds, by its first bytes (what
// browsers and phones record: WebM or Ogg with Opus, MP4/M4A, WAV, MP3,
// FLAC), or "" when it is none of them.
func AudioKind(data []byte) string {
	switch {
	case bytes.HasPrefix(data, []byte{0x1A, 0x45, 0xDF, 0xA3}):
		return "audio/webm"
	case bytes.HasPrefix(data, []byte("OggS")):
		return "audio/ogg"
	case len(data) > 12 && bytes.Equal(data[4:8], []byte("ftyp")):
		return "audio/mp4"
	case len(data) > 12 && bytes.Equal(data[:4], []byte("RIFF")) && bytes.Equal(data[8:12], []byte("WAVE")):
		return "audio/wav"
	case bytes.HasPrefix(data, []byte("fLaC")):
		return "audio/flac"
	case bytes.HasPrefix(data, []byte("ID3")),
		len(data) > 2 && data[0] == 0xFF && data[1]&0xE0 == 0xE0: // an MP3 frame
		return "audio/mpeg"
	}
	return ""
}

// Language is the language a recording is read in (en, ms or zh): English
// unless one of the others was chosen.
func Language(s string) (string, bool) {
	switch l := strings.ToLower(strings.TrimSpace(s)); l {
	case "":
		return "en", true
	case "en", "ms", "zh":
		return l, true
	}
	return "", false
}

// Names are those that may be said in a recording, as its sender's page
// knows them: tidied, each once. wrong says what is wrong with them.
func Names(sent []string) (names []string, wrong string) {
	if len(sent) > MaxNames {
		return nil, fmt.Sprintf("must be at most %d names", MaxNames)
	}
	for _, name := range sent {
		name = strings.Join(strings.Fields(name), " ")
		if utf8.RuneCountInString(name) > MaxNameLetters {
			return nil, fmt.Sprintf("must each be at most %d characters", MaxNameLetters)
		}
		if name != "" && !slices.Contains(names, name) {
			names = append(names, name)
		}
	}
	return names, ""
}

// Tidy is the text kept from a reading: trimmed, at most maxText characters
// (cut at a word), nil when nothing was said.
func Tidy(text *string) *string {
	if text == nil {
		return nil
	}
	t := strings.TrimSpace(*text)
	if t == "" {
		return nil
	}
	if r := []rune(t); len(r) > maxText {
		t = string(r[:maxText])
		if i := strings.LastIndexAny(t, " \n"); i > maxText/2 {
			t = t[:i]
		}
	}
	return &t
}

// DeadForGood is whether a reading given up (its job dead, with lastError,
// the last attempt's "Kind: message") can never succeed: the recording too
// large to read, or gone from the server. Anything else (the speech reader
// failing on every attempt, its link expired) may read on another try.
func DeadForGood(lastError string) bool {
	return strings.HasPrefix(lastError, "FileTooLargeError") || strings.HasPrefix(lastError, "FileMissingError")
}
