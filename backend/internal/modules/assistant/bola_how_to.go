package assistant

// How-to (1.242.0): "how do I add my email signature?" or "what is the Bola
// icon beside the name?" in HyPlug's own chat (Bola, and Owl with or without a
// page) comes with the Help topics that match it, each part with the
// permissions it needs. HyPlug, not the web app, decides from the asker's role
// (the company's own Roles and access) which parts the AI may give steps for:
// for a part their role may not use, the steps are left out and the AI is told
// so. Bola answers from these only, never from what other apps call things.

import (
	"fmt"
	"regexp"
	"strings"
	"sync"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// HowToTitle is the section's title, as the AI worker's prompt names it (bola_help.py HOW_TO_TITLE).
const HowToTitle = "HyPlug's Help (how to use HyPlug, in its own words)"

// RolesPlace is where what each role may do is changed (routes.tsx's Settings menu).
const RolesPlace = "Settings › Roles and access"

const (
	maxHowToTopics = 3
	maxHowToParts  = 4
	maxHowToPoints = 8
	maxHowToPoint  = 600  // runes
	maxHowToText   = 6000 // runes, the whole section
)

// HowToPart is one part of a Help topic: its heading, the permissions it
// needs (any one; none: everyone) and its points.
type HowToPart struct {
	Heading string
	Needs   []api.Permission
	Points  []string
}

// HowToTopic is one Help topic sent with a how-to question.
type HowToTopic struct {
	ID, Title string
	Needs     []api.Permission
	Parts     []HowToPart
}

// Role is what the section needs of the asker: whether they may use a
// permission, how a permission is said in words, and whether they choose
// what each role may do themselves.
type Role struct {
	Can          func(api.Permission) bool
	Says         func(api.Permission) string
	ManagesRoles bool
}

// HowToSections is the AI's section of the Help sent with a how-to question:
// each topic and part tagged with whether this recruiter's role may use it,
// with no steps for what it may not; none when nothing was sent.
func HowToSections(topics []HowToTopic, r Role) []Section {
	if len(topics) == 0 {
		return nil
	}
	head := []string{"Each part says whether this recruiter's role may use it; that wins over any role default written in the text."}
	if r.ManagesRoles {
		head = append(head, "They may change what each role may do themselves, in "+RolesPlace+".")
	} else {
		head = append(head, "The agency's owner can change what each role may do, in "+RolesPlace+".")
	}
	type line struct {
		text   string
		points []string
		keep   bool // topic 1's first part: always kept
	}
	var lines []line
	for ti, t := range topics[:min(len(topics), maxHowToTopics)] {
		title := clipRunes(oneLine(t.Title), 80)
		may, mayNot := split(t.Needs, r)
		if len(t.Needs) > 0 && len(may) == 0 {
			lines = append(lines, line{text: fmt.Sprintf("## %s: their role may not use this (%s). No steps given.", title, strings.Join(mayNot, "; ")), keep: ti == 0})
			continue
		}
		lines = append(lines, line{text: "## " + title, keep: ti == 0})
		for pi, p := range t.Parts[:min(len(t.Parts), maxHowToParts)] {
			l := line{text: "- " + clipRunes(oneLine(p.Heading), 80), keep: ti == 0 && pi == 0}
			may, mayNot := split(p.Needs, r)
			switch {
			case len(p.Needs) > 0 && len(may) == 0:
				l.text += fmt.Sprintf(" (their role may not use this: %s; no steps given)", strings.Join(mayNot, "; "))
				lines = append(lines, l)
				continue
			case len(mayNot) > 0:
				l.text += fmt.Sprintf(" (their role may: %s; may not: %s)", strings.Join(may, "; "), strings.Join(mayNot, "; "))
			case len(p.Needs) > 0:
				l.text += " (their role may use this)"
			}
			for _, pt := range p.Points[:min(len(p.Points), maxHowToPoints)] {
				if pt = clipRunes(redact.WithoutSalary(oneLine(pt)), maxHowToPoint); pt != "" {
					l.points = append(l.points, pt)
				}
			}
			lines = append(lines, l)
		}
	}
	text := func() string {
		out := append([]string{}, head...)
		for _, l := range lines {
			if len(l.points) == 0 {
				out = append(out, l.text)
			} else {
				out = append(out, l.text+": "+strings.Join(l.points, " "))
			}
		}
		return strings.Join(out, "\n")
	}
	// Too long: whole points go from the end, then whole parts; topic 1's first part stays.
	for i := len(lines) - 1; i >= 0 && runeLen(text()) > maxHowToText; i-- {
		for len(lines[i].points) > 1 && runeLen(text()) > maxHowToText {
			lines[i].points = lines[i].points[:len(lines[i].points)-1]
		}
		if runeLen(text()) > maxHowToText && !lines[i].keep {
			lines = append(lines[:i], lines[i+1:]...)
		}
	}
	return []Section{{Title: HowToTitle, Text: clipRunes(text(), maxHowToText)}}
}

// split is a part's needs as said in words: those the role may use and those it may not.
func split(needs []api.Permission, r Role) (may, mayNot []string) {
	for _, n := range needs {
		if r.Can != nil && r.Can(n) {
			may = append(may, r.says(n))
		} else {
			mayNot = append(mayNot, r.says(n))
		}
	}
	return may, mayNot
}

func (r Role) says(p api.Permission) string {
	if r.Says != nil {
		if s := r.Says(p); s != "" {
			return s
		}
	}
	return "a permission of its own"
}

var (
	permissionCode = regexp.MustCompile(`[\w.]+:\w+`)
	saysCut        = regexp.MustCompile(`\s\(|;|\.(\s|$)`)
)

// PermissionSays is a permission's description in a few words, with no
// permission codes: "Export candidates (what a search finds)…" is "Export
// candidates".
func PermissionSays(description string) string {
	s := description
	if loc := saysCut.FindStringIndex(s); loc != nil {
		s = s[:loc[0]]
	}
	s = strings.Join(strings.Fields(permissionCode.ReplaceAllString(s, "")), " ")
	s = strings.Trim(s, " ,:")
	if s == "" {
		return "a permission of its own"
	}
	return s
}

// permissionWords are the catalog's permissions in words, read once.
var permissionWords = sync.OnceValue(func() map[api.Permission]string {
	out := map[api.Permission]string{}
	for _, d := range authz.Catalog() {
		out[d.Permission] = PermissionSays(d.Description)
	}
	return out
})

// roleOf is the asker's Role, from their permissions as the company set them.
func roleOf(p authz.Principal) Role {
	return Role{Can: p.Can, Says: func(perm api.Permission) string { return permissionWords()[perm] },
		ManagesRoles: p.Can(api.PermissionIdentityRolesManage)}
}

// howToFrom is the contract's howTo as the module's own.
func howToFrom(b *[]api.AssistantHowToTopic) []HowToTopic {
	if b == nil {
		return nil
	}
	var out []HowToTopic
	for _, t := range *b {
		topic := HowToTopic{ID: t.Id, Title: t.Title, Needs: derefSlice(t.Needs)}
		for _, p := range t.Parts {
			topic.Parts = append(topic.Parts, HowToPart{Heading: p.Heading, Needs: derefSlice(p.Needs), Points: p.Points})
		}
		out = append(out, topic)
	}
	return out
}

// HowToIDs are the ids of the topics sent (for the audit: never their text).
func HowToIDs(topics []HowToTopic) []string {
	out := make([]string, len(topics))
	for i, t := range topics {
		out[i] = t.ID
	}
	return out
}

func derefSlice[T any](s *[]T) []T {
	if s == nil {
		return nil
	}
	return *s
}

func oneLine(s string) string { return strings.Join(strings.Fields(s), " ") }

func runeLen(s string) int { return len([]rune(s)) }

// withHowTo adds the ids of the Help topics sent to an audit entry's changes, when any were.
func withHowTo(changes map[string]any, topics []HowToTopic) map[string]any {
	if len(topics) > 0 {
		changes["howTo"] = HowToIDs(topics)
	}
	return changes
}
