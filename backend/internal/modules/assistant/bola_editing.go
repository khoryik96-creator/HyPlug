package assistant

// Bola beside the CV editor (1.268.0): asked from the panel next to a
// formatted CV being edited, that CV is what the chat is about. It goes to
// the AI as it was when last saved, with the candidate's records and original
// CV, cleaned as they are: no name, contact details or money. The AI worker
// (bola_editing.py) then writes text ready to paste into it.

import (
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// EditedCV is the formatted CV open in the editor beside the chat.
type EditedCV struct {
	CandidateID string
	Text        string // as last saved ("": not read yet)
}

// EditingTitle heads the CV open in the editor. The AI worker knows a
// question from the editor by it (TITLE in bola_editing.py).
const EditingTitle = "The CV the recruiter is editing"

// editingMax is the most of the CV being edited sent, in characters.
const editingMax = 12000

// editingSections is the CV open in the editor as the AI sees it (none: nothing).
func editingSections(r *Read, labels Labels) []Section {
	if r.Editing == nil {
		return nil
	}
	for _, p := range r.People {
		if p.Candidate.ID != r.Editing.CandidateID {
			continue
		}
		c, label := p.Candidate, labels.of(p.Candidate.ID)
		text := "(Its text could not be read: go by their original CV and what the recruiter pastes.)"
		if t := strings.TrimSpace(r.Editing.Text); t != "" {
			id := redact.IdentityOf(c.Name, c.Email, c.Phone).With(c.AltEmail, c.AltPhone)
			text = redact.WithoutMoney(clip(redact.WithoutSalary(redact.ScrubWith(t, id, label)), editingMax))
		}
		return []Section{{Title: EditingTitle, Text: label + "'s formatted CV, open in HyPlug's CV editor beside this chat, as it was when last saved (changes since then are not in it):\n" + text}}
	}
	return nil
}
