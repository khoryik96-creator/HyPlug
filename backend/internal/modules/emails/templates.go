package emails

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Email templates (1.269.0): the company's, which everyone who writes emails
// sees and those with emails.templates:manage change (Settings, Email
// templates), and each person's own, which nobody else sees.

const templateNameIndex = "email_template_name_idx"

// Templates returns the company's templates and the person's own, adding the
// starters once, the first time anyone in the company opens them.
func (s *Service) Templates(ctx context.Context, p authz.Principal) ([]store.EmailTemplate, error) {
	var out []store.EmailTemplate
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		rows, err := q.ListTemplates(ctx)
		if err != nil || len(rows) > 0 {
			out = rows
			return err
		}
		// Seeing none is not having none: colleagues' own are hidden, and an admin may have deleted the starters.
		first, err := q.ClaimStarterTemplates(ctx)
		if err != nil {
			return err
		}
		if first > 0 {
			for _, t := range Starters {
				if err := q.SeedTemplate(ctx, store.SeedTemplateParams{Name: t.Name, Subject: t.Subject, Body: t.Body}); err != nil {
					return err
				}
			}
		}
		out, err = q.ListTemplates(ctx) // read again also when someone else has just added them
		return err
	})
	return out, err
}

// CreateTemplate adds a template: the person's own, or the company's (shared),
// for those who change the company's.
func (s *Service) CreateTemplate(ctx context.Context, p authz.Principal, t Template, shared bool) (store.EmailTemplate, error) {
	t, errs := NormalizeTemplate(t)
	if err := errs.Err(); err != nil {
		return store.EmailTemplate{}, err
	}
	if shared && !p.Can(api.PermissionEmailsTemplatesManage) {
		return store.EmailTemplate{}, refusedTemplate(api.PermissionEmailsTemplatesManage, "Your role may not add a template for the whole company. Save it for yourself instead.")
	}
	var out store.EmailTemplate
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, err := store.New(tx).InsertTemplate(ctx, store.InsertTemplateParams{Name: t.Name, Subject: t.Subject, Body: t.Body, BodyHtml: orNil(t.BodyHTML), Shared: shared})
		if database.IsUniqueViolation(err, templateNameIndex) {
			return nameTaken(shared)
		}
		if err != nil {
			return err
		}
		out = row
		return audit.Record(ctx, tx, audit.Entry{
			Action: "email_template.created", EntityType: "email_template", EntityID: row.ID,
			Changes: map[string]any{"name": t.Name, "shared": shared},
		})
	})
	return out, err
}

// UpdateTemplate changes a template, if nobody changed it since version.
// shared, when given, makes it the company's or one's own.
func (s *Service) UpdateTemplate(ctx context.Context, p authz.Principal, id string, version int, t Template, shared *bool) (store.EmailTemplate, error) {
	t, errs := NormalizeTemplate(t)
	if err := errs.Err(); err != nil {
		return store.EmailTemplate{}, err
	}
	var out store.EmailTemplate
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		old, err := changeable(ctx, q, p, id)
		if err != nil {
			return err
		}
		was := old.OwnedBy == nil
		becomes := was
		if shared != nil {
			becomes = *shared
		}
		if becomes && !p.Can(api.PermissionEmailsTemplatesManage) {
			return refusedTemplate(api.PermissionEmailsTemplatesManage, "Your role may not make a template the whole company's.")
		}
		row, err := q.UpdateTemplate(ctx, store.UpdateTemplateParams{
			ID: id, ExpectedVersion: int32(version), Name: t.Name, Subject: t.Subject, Body: t.Body, BodyHtml: orNil(t.BodyHTML), Shared: becomes, //nolint:gosec // versions are small
		})
		switch {
		case database.IsNoRows(err):
			return apperr.StaleVersion("email template")
		case database.IsUniqueViolation(err, templateNameIndex):
			return nameTaken(becomes)
		case err != nil:
			return err
		}
		out = row
		changes := map[string]any{}
		if old.Name != row.Name {
			changes["name"] = map[string]string{"from": old.Name, "to": row.Name}
		}
		if old.Subject != row.Subject || old.Body != row.Body {
			changes["text"] = map[string]any{"changed": true}
		}
		if was != becomes {
			changes["shared"] = map[string]bool{"from": was, "to": becomes}
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "email_template.updated", EntityType: "email_template", EntityID: id, Changes: changes})
	})
	return out, err
}

// DeleteTemplate removes a template.
func (s *Service) DeleteTemplate(ctx context.Context, p authz.Principal, id string) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		old, err := changeable(ctx, q, p, id)
		if err != nil {
			return err
		}
		if _, err := q.DeleteTemplate(ctx, id); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{
			Action: "email_template.deleted", EntityType: "email_template", EntityID: id,
			Changes: map[string]any{"name": old.Name, "shared": old.OwnedBy == nil},
		})
	})
}

// changeable returns a template the person may change: the company's with
// emails.templates:manage, their own with emails.templates:create. Someone
// else's own is not found.
func changeable(ctx context.Context, q *store.Queries, p authz.Principal, id string) (store.EmailTemplate, error) {
	t, err := q.GetTemplate(ctx, id)
	switch {
	case database.IsNoRows(err):
		return t, apperr.NotFound("email template")
	case err != nil:
		return t, err
	case t.OwnedBy == nil && !p.Can(api.PermissionEmailsTemplatesManage):
		return t, refusedTemplate(api.PermissionEmailsTemplatesManage, "This is one of the company's templates, which your role may not change. Save it as your own instead.")
	case t.OwnedBy != nil && !p.Can(api.PermissionEmailsTemplatesCreate):
		return t, refusedTemplate(api.PermissionEmailsTemplatesCreate, "Your role may not change email templates.")
	}
	return t, nil
}

func refusedTemplate(needs api.Permission, why string) error {
	return apperr.New(api.ErrorCodeFORBIDDEN, why).WithDetail("permission", string(needs))
}

func orNil(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func nameTaken(shared bool) error {
	var errs apperr.FieldErrors
	if shared {
		errs.Add("name", "another company template already has this name")
	} else {
		errs.Add("name", "another of your templates already has this name")
	}
	return errs.Err()
}
