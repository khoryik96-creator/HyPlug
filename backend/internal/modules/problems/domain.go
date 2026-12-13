package problems

// The problems rules, as plain functions on plain values: no database, no HTTP.

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"regexp"
	"strings"
	"time"
)

// Kinds of problem.
const (
	KindPageCrash = "page_crash"        // a page could not be shown (the error boundary)
	KindPageError = "page_error"        // an error nothing caught
	KindPromise   = "promise_rejection" // a promise nothing handled
	KindServer    = "server_error"      // the server failed (500)
	KindCompanion = "companion"         // a LinkedIn companion read failed
)

// What is kept, and for how long.
const (
	maxMessage = 300
	maxRoute   = 200
	maxDetail  = 1000
	maxLines   = 8 // of a stack

	// Keep is how long a problem not seen again is kept.
	Keep = 30 * 24 * time.Hour
	// PerMinute and PerDay are how many sightings one person may add.
	PerMinute = 10
	PerDay    = 300
	// NewPerPersonPerDay is how many new problems one person may add a day.
	NewPerPersonPerDay = 25
	// KeptPerCompany is how many problems a company keeps at most.
	KeptPerCompany = 500
)

// Sighting is one time someone hit a problem.
type Sighting struct {
	Kind    string
	Message string
	Route   string
	Version string
	Detail  string // where in the code, or the request's ID
}

// Companion is a LinkedIn companion read that failed: only which action, the
// companion's version and how it failed, never what the page said.
type Companion struct {
	Action, Version, Failure string
}

var companionFailures = map[string]string{
	"not_read":   "could not read the page",
	"not_loaded": "LinkedIn did not finish loading",
	"stopped":    "the companion stopped",
	"no_answer":  "the companion did not answer",
}

var (
	actionRe  = regexp.MustCompile(`^[A-Za-z][A-Za-z_.-]{0,59}$`)
	versionRe = regexp.MustCompile(`^[0-9A-Za-z.+-]{1,40}$`)
	plainRe   = regexp.MustCompile(`^[0-9]{1,4}(\.[0-9]{1,4}){0,3}$`)
)

// Clean returns s as it is kept: its texts cleaned (Redact), its page a
// route (Route), its detail at most maxLines lines. A companion read's
// message is made from c alone.
func Clean(s Sighting, c *Companion) Sighting {
	out := Sighting{Kind: s.Kind, Route: Route(s.Route), Version: s.Version}
	if !versionRe.MatchString(out.Version) {
		out.Version = "unknown"
	}
	if c != nil {
		action, version := c.Action, c.Version
		if !actionRe.MatchString(action) {
			action = "a read"
		}
		if !plainRe.MatchString(version) || version == "0" { // the app sends "0" when it does not know
			version = "(version unknown)"
		}
		what, ok := companionFailures[c.Failure]
		if !ok {
			what = "failed"
		}
		out.Message = fmt.Sprintf("LinkedIn companion %s: %s %s", version, action, what)
		return out
	}
	out.Message = Redact(s.Message, maxMessage, false)
	if out.Message == "" {
		out.Message = "(no message)"
	}
	if s.Kind == KindServer && serverDetailRe.MatchString(s.Detail) {
		out.Detail = s.Detail // made by the server (ServerSighting): its request's ID, to find in the logs
		return out
	}
	detail := strings.Split(strings.TrimSpace(s.Detail), "\n")
	if len(detail) > maxLines {
		detail = detail[:maxLines]
	}
	out.Detail = Redact(strings.Join(detail, "\n"), maxDetail, true)
	return out
}

var digitsRe = regexp.MustCompile(`\d+`)

// Keys are a cleaned sighting's signature (its kind, message without
// numbers, and page: the same problem on any version) and fingerprint (the
// signature and the version: one problem as kept).
func Keys(s Sighting) (signature, fingerprint string) {
	message := strings.Join(strings.Fields(digitsRe.ReplaceAllString(s.Message, "#")), " ")
	sig := sha256.Sum256([]byte(s.Kind + "\x00" + message + "\x00" + s.Route))
	signature = hex.EncodeToString(sig[:])
	fp := sha256.Sum256([]byte(signature + "\x00" + s.Version))
	return signature, hex.EncodeToString(fp[:])
}

var (
	requestIDRe    = regexp.MustCompile(`^req_[0-9a-hjkmnp-tv-z]{26}$`)
	serverDetailRe = regexp.MustCompile(`^Request req_[0-9a-hjkmnp-tv-z]{26}$`)
)

// ServerSighting is a server error (500) as a sighting: the route
// (GET /v1/candidates/{candidateId}, or the path when no route matched),
// the error's text, and the request's ID when it is one the server made.
func ServerSighting(method, route, path, requestID, message, version string) Sighting {
	if route == "" {
		route = path
	}
	s := Sighting{Kind: KindServer, Message: message, Route: strings.TrimSpace(method + " " + route), Version: version}
	if requestIDRe.MatchString(requestID) {
		s.Detail = "Request " + requestID
	}
	return s
}
