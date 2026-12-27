package app

// Bola reads a candidate (1.220.0): the candidates a chat question names by
// label or whole name, those the chat remembers it points at ("her", "them",
// "the one I dropped", 1.241.0), and the one open on the recruiter's screen,
// as the user may see them now (candidates module), with their newest CV's
// text (documents module, with documents:read; the CV dropped on Bola
// instead, 1.225.0, checked again at each question) and the open job the
// question names (jobs module), in the caller's transaction.

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

type assistantReader struct{ m *Modules }

func (a assistantReader) Read(ctx context.Context, tx pgx.Tx, p authz.Principal, ask assistant.ReadAsk) (assistant.Read, error) {
	var r assistant.Read
	if !p.Can(api.PermissionCandidatesRead) {
		return r, nil
	}
	named, err := a.m.Candidates.IDsByNames(ctx, tx, ask.Names, assistant.ReadPeople)
	if err != nil {
		return r, err
	}
	called, err := a.called(ctx, tx, ask)
	if err != nil {
		return r, err
	}
	named = append(called, named...)
	// Who is asked about by label first, then by name, then who the chat
	// remembers it means ("notice period?" only when nobody is named), then
	// the one on screen.
	referred := ask.Referred
	if ask.ReferredUnlessNamed && (len(ask.Labelled) > 0 || len(named) > 0) {
		referred = nil
	}
	var ids []string
	order := slices.Concat(ask.Labelled, named, referred, []string{ask.OnPage})
	if ask.Editing != "" { // beside the CV editor: whose CV is open in it comes first, never left out for others named
		order = append([]string{ask.OnPage}, order...)
	}
	for _, id := range order {
		if id != "" && !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	r.NoCV = !p.Can(api.PermissionDocumentsRead)
	r.Names = map[string]string{}
	people := assistantCandidates{a.m.Candidates}
	for _, id := range ids {
		if len(r.People) == assistant.ReadPeople {
			break
		}
		c, err := people.ForAssistant(ctx, tx, p, id)
		if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeNOTFOUND {
			continue // removed, or one they may not see: as if never named
		}
		if err != nil {
			return r, err
		}
		person := assistant.ReadPerson{Candidate: c}
		if !r.NoCV {
			if person.CVText, err = a.cvText(ctx, tx, ask, id); err != nil {
				return r, err
			}
		}
		r.People = append(r.People, person)
		r.Names[id] = c.Name
		r.Named = r.Named || slices.Contains(ask.Labelled, id) || slices.Contains(named, id)
		if id == ask.OnPage {
			r.OnPage = id
		}
	}
	if len(called) == 1 && r.Names[called[0]] != "" {
		r.Called = called[0]
	}
	if err = a.editedCV(ctx, tx, ask, &r); err != nil {
		return r, err
	}
	if len(r.People) == 0 || !p.Can(api.PermissionJobsRead) {
		return r, nil
	}
	refs, err := openJobRefs(ctx, tx, a.m)
	if err != nil {
		return r, err
	}
	if id := assistant.JobAsked(ask.Question, refs); id != "" {
		j, err := assistantJobs{a.m.Jobs}.ForAssistant(ctx, tx, p, id)
		if err != nil {
			return r, err
		}
		r.Job = &j
	}
	return r, nil
}

// calledMost is how many candidates of one name are looked at.
const calledMost = 20

// called are the candidates the name a question calls its one candidate by
// may be (1.283.0): those of that whole name, else those it is a part of
// ("Dana"); of several, the one on screen or in the chat alone.
func (a assistantReader) called(ctx context.Context, tx pgx.Tx, ask assistant.ReadAsk) ([]string, error) {
	if len(ask.Called) == 0 {
		return nil, nil
	}
	ids, err := a.m.Candidates.IDsByNames(ctx, tx, ask.Called, calledMost)
	if err == nil && len(ids) == 0 {
		ids, err = a.m.Candidates.IDsCalled(ctx, tx, ask.Called[0], ask.Near, calledMost)
	}
	for _, id := range ask.Near {
		if slices.Contains(ids, id) {
			return []string{id}, err
		}
	}
	return ids[:min(len(ids), assistant.ReadPeople)], err
}

// cvText is the candidate's CV text: the CV dropped on Bola (1.225.0) when
// it is one of that candidate's own CVs (not a formatted one or a
// reference), else their newest. A dropped file of anyone else, or one the user may not
// see, reads no CV text at all: never another candidate's file.
func (a assistantReader) cvText(ctx context.Context, tx pgx.Tx, ask assistant.ReadAsk, candidateID string) (string, error) {
	if ask.Document == "" || candidateID != ask.DocumentOf {
		return a.m.Documents.LatestCVText(ctx, tx, candidateID)
	}
	owner, source, text, err := a.m.Documents.CVTextOf(ctx, tx, ask.Document)
	if database.IsNoRows(err) {
		return "", nil
	}
	if err != nil || owner != candidateID || source == "formatted" || source == "reference" {
		return "", err
	}
	return text, nil
}

// editedCV reads the formatted CV open in the editor beside the chat (1.268.0),
// as last saved: only one of the candidate open there, whom the user may see,
// and only for those who may read CVs.
func (a assistantReader) editedCV(ctx context.Context, tx pgx.Tx, ask assistant.ReadAsk, r *assistant.Read) error {
	if ask.Editing == "" || r.OnPage == "" || r.NoCV {
		return nil
	}
	owner, source, text, err := a.m.Documents.CVTextOf(ctx, tx, ask.Editing)
	if database.IsNoRows(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if owner == r.OnPage && source == "formatted" {
		r.Editing = &assistant.EditedCV{CandidateID: owner, Text: text}
	}
	return nil
}
