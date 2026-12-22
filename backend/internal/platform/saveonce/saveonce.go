// Package saveonce is what a save kept once shares (1.253.18): a call's form
// names each call it saves (its save key), so one sent again, because its
// answer never came or the page was reloaded meanwhile, is answered with what
// was kept the first time. The module keeping it looks the key up in its own
// table, in the save's transaction.
package saveonce

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"regexp"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// The contract's SaveKey, for a body no schema checks (a file's form).
var key = regexp.MustCompile(`^[0-9a-zA-Z-]{16,64}$`)

// CheckKey refuses a key the contract would ("" is none).
func CheckKey(k string) apperr.FieldErrors {
	var errs apperr.FieldErrors
	if k != "" && !key.MatchString(k) {
		errs.Add("saveKey", "must be 16 to 64 letters, digits or hyphens")
	}
	return errs
}

// Print is a digest of what was sent, to tell later whether it is sent again
// as it was. Never salary figures: a digest of so little could be guessed.
func Print(sent ...any) string {
	b, err := json.Marshal(sent)
	if err != nil { // plain values only, which always marshal: never the same as another's
		return ""
	}
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// Changed is the answer to a call kept already and sent again with something
// changed since: not kept twice, nor its changes dropped without a word.
func Changed() error {
	return apperr.New(api.ErrorCodeCALLSAVEDALREADY,
		"This call is saved already, as it was when Save was first pressed. What you changed since is not in it: open its note under Activity and edit it there.")
}
