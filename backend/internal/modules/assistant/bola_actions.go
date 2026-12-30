package assistant

// What Bola offers to do for a candidate in a chat answer (1.232.0): add a
// note, a reminder (a note with a date: a task that day) or a move to a stage;
// and for the recruiter alone, a reminder about anything (remind_me, 1.234.0:
// a task of their own). Either reminder goes on their calendar too (1.253.13).
// The AI names candidates by their labels; only proposals for a candidate in
// the answer's people are kept, each with that candidate's id. Nothing is
// done here: the recruiter confirms each one in the app, which calls the
// notes or pipeline endpoints as them (their permissions, their audit).

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

const (
	maxActions    = 5
	maxActionText = 2000
	maxStage      = 80
	maxJob        = 200
	maxTaskTitle  = 200 // a remind_me becomes a task, whose title is at most this
)

// ActionsFor keeps the proposals that name a candidate of people ("Candidate
// n" is people[n-1]) and say what to do: a note's text, a reminder's day,
// a move's stage. At most maxActions, in the AI's order.
func ActionsFor(proposals []api.AssistantProposal, people []string) []api.AssistantAction {
	out := []api.AssistantAction{}
	searched := false
	for _, p := range proposals {
		if len(out) == maxActions {
			break
		}
		if p.Kind == api.AssistantActionKindRemindMe {
			if a, ok := remindMe(p); ok {
				out = append(out, a)
			}
			continue
		}
		if p.Kind == api.AssistantActionKindSearch { // on no candidate: one search per answer (1.250.0)
			if a, ok := searchAction(p); ok && !searched {
				searched = true
				out = append(out, a)
			}
			continue
		}
		i := labelIndex(p.Label)
		if i < 0 || i >= len(people) || people[i] == "" || isKind(people[i], ScreenContact) {
			continue // not a candidate of this answer
		}
		a := api.AssistantAction{Kind: p.Kind, Label: Labels(people).at(i), CandidateId: people[i], Text: clipRunes(strings.TrimSpace(p.Text), maxActionText)}
		switch p.Kind {
		case api.AssistantActionKindNote:
			if a.Text == "" {
				continue
			}
		case api.AssistantActionKindRemind:
			if a.Text == "" || p.Due == nil {
				continue
			}
			a.Due, a.At = p.Due, timeOfDay(p)
		case api.AssistantActionKindMove:
			stage := clipRunes(strings.TrimSpace(deref(p.Stage)), maxStage)
			if stage == "" {
				continue
			}
			a.Stage = &stage
			if job := clipRunes(strings.TrimSpace(deref(p.Job)), maxJob); job != "" {
				a.Job = &job
			}
		case api.AssistantActionKindFolder: // put them in the folder named, else the chat's last (1.250.0)
			a.Text = ""
			a.Folder = folderNamed(p)
		default:
			continue
		}
		out = append(out, a)
	}
	return out
}

// remindMe is the recruiter's own reminder (1.234.0): about no candidate,
// with a day, words a task can take as its title, and a time when one was said.
func remindMe(p api.AssistantProposal) (api.AssistantAction, bool) {
	text := clipRunes(strings.TrimSpace(p.Text), maxTaskTitle)
	if text == "" || p.Due == nil {
		return api.AssistantAction{}, false
	}
	return api.AssistantAction{Kind: p.Kind, Text: text, Due: p.Due, At: timeOfDay(p)}, true
}

// timeOfDay is the reminder's time when one was said, as "15:04"; nil: the whole day.
func timeOfDay(p api.AssistantProposal) *string {
	at := deref(p.At)
	if _, err := time.Parse("15:04", at); err != nil || len(at) != 5 {
		return nil
	}
	return &at
}

// proposed is the answer's actions as saved (JSON): Bola's proposals for
// candidates of the answer's people; none for an answer already saved (or
// forgotten: gone), a failed one, or one without proposals. ActionsFor drops
// any kind but Bola's own: there is no export, download or file offer; and a
// question asking to export gets no search (1.250.0).
func proposed(r api.AssistantAnsweredJob, people []string, gone, exporting bool) ([]byte, error) {
	empty := []byte("[]")
	if gone || r.Actions == nil || len(*r.Actions) == 0 {
		return empty, nil
	}
	if v, err := r.Error.Get(); err == nil && v != "" {
		return empty, nil
	}
	acts := ActionsFor(*r.Actions, people)
	if exporting {
		acts = withoutSearches(acts)
	}
	return json.Marshal(acts)
}

// offersJSON is what HyPlug itself offers with a question, as saved ("[]": nothing).
func offersJSON(offers []api.AssistantAction) ([]byte, error) {
	if len(offers) == 0 {
		return []byte("[]"), nil
	}
	return json.Marshal(offers)
}

// labelIndex is n-1 for "Candidate n" (any case, spaces around), else -1.
func labelIndex(label string) int {
	rest, ok := strings.CutPrefix(strings.ToLower(strings.TrimSpace(label)), "candidate ")
	if !ok || rest == "" || len(rest) > 3 {
		return -1
	}
	n := 0
	for _, c := range rest {
		if c < '0' || c > '9' {
			return -1
		}
		n = n*10 + int(c-'0')
	}
	return n - 1
}

func clipRunes(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return strings.TrimSpace(string(r[:n]))
	}
	return s
}

// actionsToAPI reads an answer's stored actions (none when unreadable).
func actionsToAPI(raw []byte) []api.AssistantAction {
	out := []api.AssistantAction{}
	if len(raw) == 0 || json.Unmarshal(raw, &out) != nil {
		return []api.AssistantAction{}
	}
	return out
}
