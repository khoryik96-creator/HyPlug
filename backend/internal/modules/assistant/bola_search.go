package assistant

// Bola searches and shortlists (1.250.0): "find data engineers with
// Snowflake" gets a search of the recruiter's candidates written by the AI
// (the advanced search's boolean and place) as an offer, and "add Arif Rahman
// to that folder too" an offer to put one candidate of the answer in a
// folder. Nothing runs here: HyPlug runs the search as the recruiter (the
// Candidates page's own search, their permissions) and only their press puts
// anyone in a folder (the folders module's own endpoints and audit). A
// question asking to export gets no search: Bola never exports. Pure
// functions.

import (
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

const (
	maxSearchBoolean = 1000 // the advanced search's limit
	maxSearchPlace   = 100
	maxFolderName    = 100 // a folder's name, as the folders module takes it
	maxSearchRole    = 100 // a job title
)

// searchAction is a search offer as kept: its boolean and place cleaned,
// the role it is for (those found are ranked for it, 1.254.3; none given: the
// search reads it from the boolean), a name for a new folder of them, and a
// folder the recruiter named. None without a boolean or a place to search by.
func searchAction(p api.AssistantProposal) (api.AssistantAction, bool) {
	if p.Search == nil {
		return api.AssistantAction{}, false
	}
	boolean := clipRunes(oneLine(deref(p.Search.Boolean)), maxSearchBoolean)
	place := clipRunes(oneLine(deref(p.Search.Location)), maxSearchPlace)
	if boolean == "" && place == "" {
		return api.AssistantAction{}, false
	}
	s := api.AssistantSearch{}
	if boolean != "" {
		s.Boolean = &boolean
	}
	if place != "" {
		s.Location = &place
	}
	if role := clipRunes(oneLine(deref(p.Search.Role)), maxSearchRole); role != "" {
		s.Role = &role
	}
	name := clipRunes(oneLine(p.Text), maxFolderName)
	if name == "" {
		name = clipRunes(strings.Trim(strings.NewReplacer("(", "", ")", "", `"`, "").Replace(withDefault(boolean, place)), " "), maxFolderName)
	}
	a := api.AssistantAction{Kind: api.AssistantActionKindSearch, Text: name, Search: &s}
	if f := clipRunes(oneLine(deref(p.Folder)), maxFolderName); f != "" {
		a.Folder = &f
	}
	return a, true
}

// folderNamed is the folder a folder offer names (nil: the one the chat saved to last).
func folderNamed(p api.AssistantProposal) *string {
	if f := clipRunes(oneLine(deref(p.Folder)), maxFolderName); f != "" {
		return &f
	}
	return nil
}

// withoutSearches drops search offers: for a question asking to export,
// which searches for nobody (Bola never exports).
func withoutSearches(acts []api.AssistantAction) []api.AssistantAction {
	out := acts[:0]
	for _, a := range acts {
		if a.Kind != api.AssistantActionKindSearch {
			out = append(out, a)
		}
	}
	return out
}

// savesToFolder reports an offer whose done may say which folder it saved to.
func savesToFolder(kind api.AssistantActionKind) bool {
	return kind == api.AssistantActionKindSearch || kind == api.AssistantActionKindFolder
}

// doneNotes are what the recruiter did with an earlier answer's search and
// folder offers ("Saved 10 to Data engineers – Snowflake"), for the AI to
// follow "that folder" in a later question; "" for none.
func doneNotes(raw []byte) string {
	var said []string
	for _, a := range actionsToAPI(raw) {
		if savesToFolder(a.Kind) && a.Done != nil && strings.TrimSpace(*a.Done) != "" {
			said = append(said, strings.TrimSpace(*a.Done))
		}
	}
	if len(said) == 0 {
		return ""
	}
	return "(Done from this answer: " + strings.Join(said, "; ") + ")"
}
