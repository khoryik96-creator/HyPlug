package app

// Bola answers what is saved of a client (1.299.0): which client a question
// means and whether their terms of business and benefits are saved
// (companies module), in the caller's transaction, for someone with
// companies:read. The page open names the client too: a job's (jobs module)
// or a contact's company (contacts module), as the user may see them. A
// client's rates never pass here: the web app reads them itself.

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

type assistantClientele struct{ m *Modules }

const (
	clientsBegunIn  = 200 // companies a question may name, looked at
	clientsSpeltAsk = 20  // and those spelt like the name in it
)

func (assistantClientele) MayRead(p authz.Principal) bool { return p.Can(api.PermissionCompaniesRead) }

func namedClient(a companies.Asked) assistant.NamedClient {
	return assistant.NamedClient{ID: a.ID, Name: a.Name, Core: a.Core}
}

func namedClients(in []companies.Asked) []assistant.NamedClient {
	out := make([]assistant.NamedClient, len(in))
	for i, a := range in {
		out[i] = namedClient(a)
	}
	return out
}

func (a assistantClientele) BegunIn(ctx context.Context, tx pgx.Tx, text string) ([]assistant.NamedClient, error) {
	found, err := a.m.Companies.BegunIn(ctx, tx, text, clientsBegunIn)
	return namedClients(found), err
}

func (a assistantClientele) SpeltLike(ctx context.Context, tx pgx.Tx, name string) ([]assistant.NamedClient, error) {
	found, err := a.m.Companies.SpeltLike(ctx, tx, name, clientsSpeltAsk)
	return namedClients(found), err
}

func (a assistantClientele) On(ctx context.Context, tx pgx.Tx, p authz.Principal, page assistant.Screen) (assistant.NamedClient, bool, error) {
	id := page.ID
	switch page.Type {
	case assistant.ScreenJob:
		if !p.Can(api.PermissionJobsRead) {
			return assistant.NamedClient{}, false, nil
		}
		jobs, err := a.m.Jobs.Briefs(ctx, tx, []string{id})
		if err != nil {
			return assistant.NamedClient{}, false, err
		}
		id = jobs[page.ID].CompanyID
	case assistant.ScreenContact:
		if !p.Can(api.PermissionContactsRead) {
			return assistant.NamedClient{}, false, nil
		}
		contacts, err := a.m.Contacts.Briefs(ctx, tx, []string{id})
		if err != nil {
			return assistant.NamedClient{}, false, err
		}
		id = contacts[page.ID].CompanyID
	}
	if id == "" { // removed, or one the user may not see
		return assistant.NamedClient{}, false, nil
	}
	c, ok, err := a.m.Companies.AskedByID(ctx, tx, id)
	return namedClient(c), ok, err
}

func (a assistantClientele) WithSaved(ctx context.Context, tx pgx.Tx, of []assistant.NamedClient) ([]assistant.NamedClient, error) {
	ids := make([]string, len(of))
	for i, c := range of {
		ids[i] = c.ID
	}
	saved, err := a.m.Companies.SavedOf(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	out := make([]assistant.NamedClient, len(of))
	for i, c := range of {
		c.HasTerms, c.HasBenefits = saved[c.ID].Terms, saved[c.ID].Benefits
		out[i] = c
	}
	return out, nil
}

func (a assistantClientele) Benefits(ctx context.Context, tx pgx.Tx, companyID string) (assistant.ClientSaved, error) {
	b, err := a.m.Companies.Benefits(ctx, tx, companyID)
	if err != nil {
		return assistant.ClientSaved{}, err
	}
	var out assistant.ClientSaved
	add := func(to *[]assistant.SavedOfClient, key, label string, says ...*string) {
		var text []string
		for _, s := range says {
			if s != nil && *s != "" {
				text = append(text, *s)
			}
		}
		if len(text) > 0 {
			*to = append(*to, assistant.SavedOfClient{Key: key, Label: label, Text: strings.Join(text, "\n")})
		}
	}
	for _, r := range b.Benefits {
		says := []*string{r.Value}
		for _, g := range r.ByGrade {
			of := g.Grade + ": " + g.Value
			says = append(says, &of)
		}
		add(&out.Benefits, r.Key, r.Label, append(says, r.Remarks)...)
	}
	for _, s := range b.PreOffer {
		var applies *string
		if s.Applies != nil {
			said := map[bool]string{true: "Applies", false: "Does not apply"}[*s.Applies]
			applies = &said
		}
		add(&out.Steps, s.Key, s.Label, applies, s.Remarks)
	}
	return out, nil
}
