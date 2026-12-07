package notifications

import (
	"fmt"
	"slices"
	"strings"
	"time"
)

// KindSecurity is something the company's owners should know about, read
// from the audit log (for who may read it): someone keeps failing to sign in
// as a person, a person's role or what a role may do changed, a new API key,
// two-step sign-in turned off or reset for someone, or a big export.
const KindSecurity = "security"

// SecurityDays is how far back security notices show.
const SecurityDays = 7

// FailedSignInsAlert is how many failed sign-ins for one person in a day
// make a notice (fewer are people mistyping).
const FailedSignInsAlert = 5

// BigExport is how many records exported at once make a notice.
const BigExport = 500

// SignInFailures are the failed sign-ins the security notices read. They are
// read apart from SecurityActions: anyone can fail to sign in, so a flood of
// them must not push the other entries out of what is read.
var SignInFailures = []string{"user.sign_in_failed", "user.two_step_failed"}

// SecurityActions are the other audit entries the security notices read.
var SecurityActions = []string{
	"user.updated", "user.two_step_disabled", "user.two_step_reset",
	"role.access_changed", "role.access_reset", "role.named_created", "role.named_changed", "role.named_deleted",
	"api_key.created",
	"candidate.exported", "contact.exported", "company.exported", "job.exported", "placement.exported",
}

// SecurityEntry is one audit entry the security notices read, named.
type SecurityEntry struct {
	ID, Action string
	At         time.Time
	Actor      string // who did it ("System" for the app)
	SubjectID  string // the person a user.* entry is about
	Subject    string // their name
	Changes    map[string]any
}

// securityItems makes the security notices: one a day per person who failed
// to sign in FailedSignInsAlert times or more that day (in loc), and one for
// each other entry that matters.
func securityItems(entries []SecurityEntry, loc *time.Location) []Item {
	var out []Item
	type key struct{ subject, day string }
	failed := map[key][]SecurityEntry{}
	var order []key
	for _, e := range entries {
		switch e.Action {
		case "user.sign_in_failed", "user.two_step_failed":
			k := key{e.SubjectID, e.At.In(loc).Format(time.DateOnly)}
			if _, ok := failed[k]; !ok {
				order = append(order, k)
			}
			failed[k] = append(failed[k], e)
		default:
			if it, ok := securityItem(e); ok {
				out = append(out, it)
			}
		}
	}
	for _, k := range order {
		tries := failed[k]
		if len(tries) < FailedSignInsAlert {
			continue
		}
		last := tries[0]
		for _, e := range tries {
			if e.At.After(last.At) {
				last = e
			}
		}
		it := Item{ID: fmt.Sprintf("%s:sign_ins:%s:%s", KindSecurity, k.subject, k.day), Kind: KindSecurity, At: last.At,
			Title:  fmt.Sprintf("%d failed sign-ins as %s", len(tries), someone(last.Subject)),
			Detail: "A wrong password or two-step code",
			Href:   "#/settings/audit-log?what=sign-ins&from=" + k.day + "&to=" + k.day}
		if from, _ := last.Changes["from"].(string); from != "" {
			it.Detail += ", the last from " + from
		}
		out = append(out, it)
	}
	return out
}

// securityItem is the notice for one entry (false: it is not one).
func securityItem(e SecurityEntry) (Item, bool) {
	it := Item{ID: KindSecurity + ":" + e.ID, Kind: KindSecurity, At: e.At, Detail: "By " + someone(e.Actor), Href: "#/settings/audit-log"}
	switch {
	case e.Action == "user.updated": // linked to the whole log: "Roles and access" is role.* alone
		role, isRole := e.Changes["role"].(map[string]any)
		_, isNamed := e.Changes["namedRoleId"].(map[string]any)
		switch {
		case isRole:
			to, _ := role["to"].(string)
			it.Title = fmt.Sprintf("%s is now %s", someone(e.Subject), aRole(to))
			if from, _ := role["from"].(string); from != "" {
				it.Detail += ", was " + aRole(from)
			}
		case isNamed: // a named role of the same base role given or taken
			it.Title = fmt.Sprintf("What %s may do changed", someone(e.Subject))
			it.Detail += ", given another role"
		default:
			return Item{}, false
		}
	case e.Action == "user.two_step_disabled":
		it.Title = "Two-step sign-in turned off for " + someone(e.Subject)
	case e.Action == "user.two_step_reset":
		it.Title = "Two-step sign-in reset for " + someone(e.Subject)
	case strings.HasPrefix(e.Action, "role."):
		it.Title = "What a role may do changed"
		it.Href = "#/settings/audit-log?what=roles"
	case e.Action == "api_key.created":
		it.Title = "New API key"
	case strings.HasSuffix(e.Action, ".exported") && slices.Contains(SecurityActions, e.Action):
		n, _ := e.Changes["count"].(float64) // JSON numbers
		if int(n) < BigExport {
			return Item{}, false
		}
		kind := strings.TrimSuffix(e.Action, ".exported")
		it.Title = fmt.Sprintf("%s exported %s %s", someone(e.Actor), thousands(int(n)), records(kind))
		it.Detail = "A download of many records at once"
	default:
		return Item{}, false
	}
	return it, true
}

func someone(s string) string {
	if s == "" {
		return "someone"
	}
	return s
}

func aRole(role string) string {
	switch {
	case role == "":
		return "without a role"
	case strings.ContainsAny(role[:1], "aeiou"):
		return "an " + role
	}
	return "a " + role
}

func records(kind string) string {
	if strings.HasSuffix(kind, "y") {
		return strings.TrimSuffix(kind, "y") + "ies"
	}
	return kind + "s"
}

// thousands writes n with commas: 1,234.
func thousands(n int) string {
	s := fmt.Sprint(n)
	for i := len(s) - 3; i > 0; i -= 3 {
		s = s[:i] + "," + s[i:]
	}
	return s
}
